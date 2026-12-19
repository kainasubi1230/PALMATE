import React, { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { RgbFrameSample } from '../engine/rppgCore';
import type { HandLandmark } from '../types/palmate';
import { LCD } from '../theme/lcd';

export interface RppgCameraHandle {
  startScan: (durationMs?: number) => void;
  cancelScan: () => void;
}

interface RppgCameraSensorProps {
  facing: 'front' | 'back';
  onReady: () => void;
  onUnavailable: () => void;
  onTrackerState?: (trackerReady: boolean, handDetected: boolean) => void;
  onTick: (progress: number, liveWavePoint: number, handDetected: boolean) => void;
  onComplete: (
    samples: RgbFrameSample[],
    jpegBase64: string,
    landmarks: HandLandmark[] | null
  ) => void;
}

function buildSensorHtml(facing: 'front' | 'back'): string {
  const facingMode = facing === 'front' ? 'user' : 'environment';
  const mirror = facing === 'front';

  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:${LCD.screenBg};position:relative;}
  video{
    position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;
    ${mirror ? 'transform:scaleX(-1);' : ''}
  }
  canvas#ov{
    position:absolute;inset:0;width:100%;height:100%;pointer-events:none;
  }
</style>
</head>
<body>
<video id="v" autoplay playsinline muted></video>
<canvas id="ov"></canvas>
<script type="module">
(async function(){
  const video = document.getElementById('v');
  const ov = document.getElementById('ov');
  const oCtx = ov.getContext('2d');

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 96;
  sampleCanvas.height = 96;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  const capCanvas = document.createElement('canvas');
  capCanvas.width = 128;
  capCanvas.height = 128;
  const cCtx = capCanvas.getContext('2d');

  const MIRROR = ${mirror ? 'true' : 'false'};
  const CONNECTIONS = [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],
    [13,17],[17,18],[18,19],[19,20],[0,17]
  ];

  let handLandmarker = null;
  let trackerReady = false;
  let latestLm = null; // In displayed (mirrored if front) video normalized 0..1 coords
  let lastHandDetected = false;
  let lastDetectVideoTime = -1;

  let scanning = false;
  let samples = [];
  let lmAccum = null;
  let lmCount = 0;
  let startTime = 0;
  let duration = 6400;
  let lastTickSent = 0;
  let gRunningMean = null;
  let smoothRoi = null;

  function post(obj) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(obj)); } catch (e) {}
  }

  function resizeOverlay() {
    const w = window.innerWidth || 260;
    const h = window.innerHeight || 260;
    if (ov.width !== w || ov.height !== h) {
      ov.width = w;
      ov.height = h;
    }
  }

  // Convert normalized video coords to object-fit:cover screen coords
  function mapToScreen(nx, ny) {
    const vw = video.videoWidth || 320;
    const vh = video.videoHeight || 320;
    const sw = ov.width;
    const sh = ov.height;
    const scale = Math.max(sw / vw, sh / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const offX = (sw - dw) * 0.5;
    const offY = (sh - dh) * 0.5;
    return [offX + nx * dw, offY + ny * dh];
  }

  function drawSkeleton(lm) {
    resizeOverlay();
    oCtx.clearRect(0, 0, ov.width, ov.height);
    if (!lm) return;

    // Crisp monochrome LCD wireframe overlay
    oCtx.strokeStyle = '${LCD.screenInk}';
    oCtx.lineWidth = scanning ? 2.5 : 1.8;
    oCtx.beginPath();
    for (let i = 0; i < CONNECTIONS.length; i++) {
      const [a, b] = CONNECTIONS[i];
      const [ax, ay] = mapToScreen(lm[a].x, lm[a].y);
      const [bx, by] = mapToScreen(lm[b].x, lm[b].y);
      oCtx.moveTo(ax, ay);
      oCtx.lineTo(bx, by);
    }
    oCtx.stroke();

    // Square LCD dots at all 21 joints
    oCtx.fillStyle = '${LCD.screenInk}';
    for (let i = 0; i < lm.length; i++) {
      const [px, py] = mapToScreen(lm[i].x, lm[i].y);
      const sz = (i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20) ? 5 : 3;
      oCtx.fillRect(Math.round(px - sz * 0.5), Math.round(py - sz * 0.5), sz, sz);
    }

    // Highlight tracked palm rPPG core when scanning
    if (scanning) {
      const palmIds = [0, 5, 9, 13, 17];
      let cx = 0, cy = 0;
      for (const id of palmIds) { cx += lm[id].x; cy += lm[id].y; }
      cx /= palmIds.length; cy /= palmIds.length;
      const [sx, sy] = mapToScreen(cx, cy);
      oCtx.strokeStyle = '${LCD.screenInk}';
      oCtx.lineWidth = 2;
      oCtx.strokeRect(Math.round(sx - 12), Math.round(sy - 12), 24, 24);
    }
  }

  function detectFrame() {
    if (!handLandmarker || video.readyState < 2) return;
    if (video.currentTime === lastDetectVideoTime) return;
    lastDetectVideoTime = video.currentTime;
    try {
      const res = handLandmarker.detectForVideo(video, performance.now());
      if (res && res.landmarks && res.landmarks.length > 0) {
        const raw = res.landmarks[0];
        latestLm = raw.map(pt => ({
          x: MIRROR ? 1 - pt.x : pt.x,
          y: pt.y,
          z: pt.z || 0
        }));
      } else {
        latestLm = null;
      }
      const detected = Boolean(latestLm);
      if (detected !== lastHandDetected) {
        lastHandDetected = detected;
        post({ type: 'tracker', ready: trackerReady, detected });
      }
    } catch (e) {
      // Ignore transient inference errors
    }
  }

  function samplePalmRgb(lm) {
    const vw = video.videoWidth || 320;
    const vh = video.videoHeight || 320;

    // Compute normalized palm center & box size in displayed (mirrored) coords
    let targetCx = 0.5;
    let targetCy = 0.54;
    let targetBox = 0.24;
    if (lm) {
      const palmIds = [0, 5, 9, 13, 17];
      let cx = 0, cy = 0;
      for (const id of palmIds) { cx += lm[id].x; cy += lm[id].y; }
      targetCx = cx / palmIds.length;
      targetCy = cy / palmIds.length;
      const palmSpan = Math.hypot(lm[5].x - lm[17].x, lm[5].y - lm[17].y);
      targetBox = Math.max(0.14, Math.min(0.36, palmSpan * 0.68));
    }

    // Smooth ROI across frames to prevent landmark-jitter step noise in rPPG
    if (!smoothRoi) {
      smoothRoi = { cx: targetCx, cy: targetCy, box: targetBox };
    } else {
      const a = 0.14;
      smoothRoi.cx += (targetCx - smoothRoi.cx) * a;
      smoothRoi.cy += (targetCy - smoothRoi.cy) * a;
      smoothRoi.box += (targetBox - smoothRoi.box) * a;
    }

    // Map smoothed ROI directly to full-resolution raw video coordinates (96x96 = 9,216 px)
    const rawCx = MIRROR ? 1 - smoothRoi.cx : smoothRoi.cx;
    const rawCy = smoothRoi.cy;
    const side = Math.max(24, Math.min(Math.min(vw, vh), smoothRoi.box * Math.min(vw, vh)));
    const sx = Math.max(0, Math.min(vw - side, rawCx * vw - side * 0.5));
    const sy = Math.max(0, Math.min(vh - side, rawCy * vh - side * 0.5));

    sCtx.drawImage(video, sx, sy, side, side, 0, 0, 96, 96);
    const img = sCtx.getImageData(0, 0, 96, 96).data;

    // Skin-pixel gate: exclude dark palm-crease shadows & clipped specular glare
    let rSkin = 0, gSkin = 0, bSkin = 0, nSkin = 0;
    let rAll = 0, gAll = 0, bAll = 0;
    const total = 96 * 96;
    for (let i = 0; i < img.length; i += 4) {
      const r = img[i];
      const g = img[i + 1];
      const b = img[i + 2];
      rAll += r;
      gAll += g;
      bAll += b;
      if (r > 55 && g > 30 && r < 248 && g < 248 && b < 245 && r >= g * 0.92) {
        rSkin += r;
        gSkin += g;
        bSkin += b;
        nSkin++;
      }
    }

    if (nSkin >= 400) {
      return { r: rSkin / nSkin, g: gSkin / nSkin, b: bSkin / nSkin };
    }
    return { r: rAll / total, g: gAll / total, b: bAll / total };
  }

  function captureHandCrop(avgLm) {
    const vw = video.videoWidth || 320;
    const vh = video.videoHeight || 320;

    let sx, sy, side;
    if (avgLm) {
      // Exact bounding box around the 21 landmarks in displayed (mirrored) pixel coords
      let minX = 1, maxX = 0, minY = 1, maxY = 0;
      for (const pt of avgLm) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      const pxMinX = minX * vw, pxMaxX = maxX * vw;
      const pxMinY = minY * vh, pxMaxY = maxY * vh;
      const bw = pxMaxX - pxMinX;
      const bh = pxMaxY - pxMinY;
      side = Math.max(64, Math.min(Math.min(vw, vh), Math.max(bw, bh) * 1.28));
      const cx = (pxMinX + pxMaxX) * 0.5;
      const cy = (pxMinY + pxMaxY) * 0.5;
      sx = Math.max(0, Math.min(vw - side, cx - side * 0.5));
      sy = Math.max(0, Math.min(vh - side, cy - side * 0.5));
    } else {
      side = Math.floor(Math.min(vw, vh) * 0.78);
      sx = Math.floor((vw - side) * 0.5);
      sy = Math.floor((vh - side) * 0.5);
    }

    // Draw mirrored full frame into a temp canvas then crop exact square
    const tmp = document.createElement('canvas');
    tmp.width = vw; tmp.height = vh;
    const tCtx = tmp.getContext('2d');
    if (MIRROR) { tCtx.translate(vw, 0); tCtx.scale(-1, 1); }
    tCtx.drawImage(video, 0, 0, vw, vh);

    cCtx.clearRect(0, 0, 128, 128);
    cCtx.drawImage(tmp, sx, sy, side, side, 0, 0, 128, 128);
    const jpegBase64 = capCanvas.toDataURL('image/jpeg', 0.94);

    // Remap 21 landmarks into the exact 128x128 crop's 0..1 coordinates!
    let croppedLm = null;
    if (avgLm) {
      croppedLm = avgLm.map(pt => ({
        x: Math.max(0, Math.min(1, (pt.x * vw - sx) / side)),
        y: Math.max(0, Math.min(1, (pt.y * vh - sy) / side)),
        z: pt.z
      }));
    }
    return { jpegBase64, croppedLm };
  }

  function mainLoop(now) {
    detectFrame();
    drawSkeleton(latestLm);

    if (scanning) {
      const elapsed = now - startTime;
      const rgb = samplePalmRgb(latestLm);
      samples.push({ t: Math.round(elapsed), r: rgb.r, g: rgb.g, b: rgb.b });

      if (latestLm) {
        if (!lmAccum) {
          lmAccum = latestLm.map(p => ({ x: p.x, y: p.y, z: p.z }));
        } else {
          for (let i = 0; i < 21; i++) {
            lmAccum[i].x += latestLm[i].x;
            lmAccum[i].y += latestLm[i].y;
            lmAccum[i].z += latestLm[i].z;
          }
        }
        lmCount++;
      }

      if (gRunningMean === null) gRunningMean = rgb.g;
      gRunningMean = gRunningMean * 0.88 + rgb.g * 0.12;
      const delta = Math.max(-1, Math.min(1, (gRunningMean - rgb.g) * 0.55));

      if (elapsed - lastTickSent >= 90) {
        lastTickSent = elapsed;
        post({
          type: 'tick',
          progress: Math.min(1, elapsed / duration),
          v: delta,
          detected: Boolean(latestLm)
        });
      }

      if (elapsed >= duration) {
        scanning = false;
        let avgLm = latestLm;
        if (lmAccum && lmCount > 0) {
          avgLm = lmAccum.map(p => ({ x: p.x / lmCount, y: p.y / lmCount, z: p.z / lmCount }));
        }
        const { jpegBase64, croppedLm } = captureHandCrop(avgLm);
        post({ type: 'done', samples, jpegBase64, landmarks: croppedLm });
      }
    }

    requestAnimationFrame(mainLoop);
  }

  window.startRppgScan = function(ms) {
    duration = ms || 6400;
    samples = [];
    lmAccum = null;
    lmCount = 0;
    gRunningMean = null;
    smoothRoi = null;
    lastTickSent = 0;
    startTime = performance.now();
    scanning = true;
  };

  window.cancelRppgScan = function() {
    scanning = false;
  };

  async function loadMediaPipe() {
    try {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      const modelUrl = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
      try {
        handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45
        });
      } catch (gpuErr) {
        handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45
        });
      }
      trackerReady = true;
      post({ type: 'tracker', ready: true, detected: false });
    } catch (e) {
      // Offline or WASM blocked: graceful fallback to optical-only + CV segmentation
      trackerReady = false;
    }
  }

  // Start camera first so preview appears instantly, then load MediaPipe in parallel
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    post({ type: 'unavailable' });
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: '${facingMode}',
        width: { ideal: 480 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 }
      }
    });
    video.srcObject = stream;
    await video.play();
    post({ type: 'ready' });
    requestAnimationFrame(mainLoop);
    loadMediaPipe();
  } catch (e) {
    post({ type: 'unavailable' });
  }
})();
</script>
</body>
</html>`;
}

export const RppgCameraSensor = React.forwardRef<RppgCameraHandle, RppgCameraSensorProps>(
  ({ facing, onReady, onUnavailable, onTrackerState, onTick, onComplete }, ref) => {
    const webRef = useRef<WebView<{}> | null>(null);
    const readyRef = useRef(false);

    useEffect(() => {
      readyRef.current = false;
      const waitMs = Platform.OS === 'android' ? 6500 : 4000;
      const timer = setTimeout(() => {
        if (!readyRef.current) onUnavailable();
      }, waitMs);
      return () => clearTimeout(timer);
    }, [facing, onUnavailable]);

    useImperativeHandle(ref, () => ({
      startScan(durationMs = 6400) {
        webRef.current?.injectJavaScript(`window.startRppgScan(${durationMs}); true;`);
      },
      cancelScan() {
        webRef.current?.injectJavaScript(`window.cancelRppgScan(); true;`);
      },
    }));

    const html = useMemo(() => buildSensorHtml(facing), [facing]);

    const handleMessage = (e: WebViewMessageEvent) => {
      try {
        const msg = JSON.parse(e.nativeEvent.data);
        if (msg.type === 'ready') {
          readyRef.current = true;
          onReady();
        } else if (msg.type === 'unavailable') {
          onUnavailable();
        } else if (msg.type === 'tracker') {
          onTrackerState?.(Boolean(msg.ready), Boolean(msg.detected));
        } else if (msg.type === 'tick') {
          onTick(msg.progress ?? 0, msg.v ?? 0, Boolean(msg.detected));
        } else if (msg.type === 'done' && Array.isArray(msg.samples) && msg.jpegBase64) {
          const lm =
            Array.isArray(msg.landmarks) && msg.landmarks.length === 21
              ? (msg.landmarks as HandLandmark[])
              : null;
          onComplete(msg.samples, msg.jpegBase64, lm);
        }
      } catch {
        // Ignore malformed bridge packets
      }
    };

    return (
      <View style={StyleSheet.absoluteFill}>
        <WebView<{}>
          key={facing}
          ref={webRef}
          source={{ html, baseUrl: 'https://localhost' }}
          style={styles.web}
          scrollEnabled={false}
          bounces={false}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="always"
          androidLayerType="hardware"
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          onMessage={handleMessage}
          onError={() => onUnavailable()}
        />
      </View>
    );
  }
);

const styles = StyleSheet.create({
  web: {
    flex: 1,
    backgroundColor: LCD.screenBg,
  },
});
