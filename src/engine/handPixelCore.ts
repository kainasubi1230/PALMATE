import type { HandFeatures, HandLandmark, ScanQualityHint } from '../types/palmate';

export interface AnalyzeOptions {
  /** Threshold sensitivity micro-adjustment: -1 (stricter), 0 (auto), +1 (wider) */
  sensitivity?: -1 | 0 | 1;
  /** Optional 21 MediaPipe hand landmarks in cropped-image normalized coords (0..1) */
  landmarks?: HandLandmark[] | null;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(128);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

/**
 * Pure-JS base64 decoder (zero Node Buffer dependency; safe in Hermes & Expo Go).
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = Math.floor((clean.length * 3) / 4) - padding;
  const out = new Uint8Array(byteLength);

  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const b = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c = clean[i + 2] === '=' ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0);
    const d = clean[i + 3] === '=' ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0);

    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (outIdx < byteLength) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < byteLength) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < byteLength) out[outIdx++] = triple & 0xff;
  }
  return out;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function fnv1aHash(values: number[]): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < values.length; i++) {
    hash ^= values[i] & 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function trimmedStats(arr: number[]): { mean: number; std: number } {
  if (arr.length === 0) return { mean: 128, std: 15 };
  const sorted = [...arr].sort((a, b) => a - b);
  const lo = Math.floor(sorted.length * 0.2);
  const hi = Math.max(lo + 1, Math.floor(sorted.length * 0.8));
  let sum = 0;
  for (let i = lo; i < hi; i++) sum += sorted[i];
  const mean = sum / (hi - lo);
  let varSum = 0;
  for (let i = lo; i < hi; i++) {
    const d = sorted[i] - mean;
    varSum += d * d;
  }
  const std = Math.sqrt(varSum / Math.max(1, hi - lo));
  return { mean, std };
}

function morphErode(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (
        src[i] &&
        src[i - 1] &&
        src[i + 1] &&
        src[i - w] &&
        src[i + w]
      ) {
        dst[i] = 1;
      }
    }
  }
  return dst;
}

function morphDilate(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (
        src[i] ||
        src[i - 1] ||
        src[i + 1] ||
        src[i - w] ||
        src[i + w]
      ) {
        dst[i] = 1;
      }
    }
  }
  return dst;
}

/**
 * Keeps only the single connected foreground component reachable from (seedX, seedY),
 * and fills any interior holes using border-seeded background flood fill.
 */
function extractSingleHandComponent(
  mask: Uint8Array,
  w: number,
  h: number,
  seedX: number,
  seedY: number
): Uint8Array {
  const count = w * h;
  const out = new Uint8Array(count);
  const seedIdx = seedY * w + seedX;
  if (!mask[seedIdx]) return out;

  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  out[seedIdx] = 1;
  queue[tail++] = seedIdx;

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) {
      const n = idx - 1;
      if (mask[n] && !out[n]) {
        out[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x < w - 1) {
      const n = idx + 1;
      if (mask[n] && !out[n]) {
        out[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - w;
      if (mask[n] && !out[n]) {
        out[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y < h - 1) {
      const n = idx + w;
      if (mask[n] && !out[n]) {
        out[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Fill interior holes via border-seeded background BFS
  const bgReach = new Uint8Array(count);
  head = 0;
  tail = 0;

  for (let x = 0; x < w; x++) {
    if (!out[x]) {
      bgReach[x] = 1;
      queue[tail++] = x;
    }
    const b = (h - 1) * w + x;
    if (!out[b]) {
      bgReach[b] = 1;
      queue[tail++] = b;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const l = y * w;
    if (!out[l]) {
      bgReach[l] = 1;
      queue[tail++] = l;
    }
    const r = y * w + (w - 1);
    if (!out[r]) {
      bgReach[r] = 1;
      queue[tail++] = r;
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !out[idx - 1] && !bgReach[idx - 1]) {
      bgReach[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (x < w - 1 && !out[idx + 1] && !bgReach[idx + 1]) {
      bgReach[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && !out[idx - w] && !bgReach[idx - w]) {
      bgReach[idx - w] = 1;
      queue[tail++] = idx - w;
    }
    if (y < h - 1 && !out[idx + w] && !bgReach[idx + w]) {
      bgReach[idx + w] = 1;
      queue[tail++] = idx + w;
    }
  }

  for (let i = 0; i < count; i++) {
    if (!bgReach[i]) out[i] = 1;
  }

  return out;
}

/**
 * 2-pass Chamfer Euclidean Distance Transform on a binary mask.
 */
function computeDistanceTransform(mask: Uint8Array, w: number, h: number): Float32Array {
  const dist = new Float32Array(w * h);
  const INF = 1e6;
  for (let i = 0; i < w * h; i++) {
    dist[i] = mask[i] ? INF : 0;
  }

  // Forward pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) d = Math.min(d, dist[i - w] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - w - 1] + 1.414);
      if (x < w - 1 && y > 0) d = Math.min(d, dist[i - w + 1] + 1.414);
      dist[i] = d;
    }
  }

  // Backward pass
  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const i = row + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      if (x < w - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < h - 1) d = Math.min(d, dist[i + w] + 1);
      if (x < w - 1 && y < h - 1) d = Math.min(d, dist[i + w + 1] + 1.414);
      if (x > 0 && y < h - 1) d = Math.min(d, dist[i + w - 1] + 1.414);
      dist[i] = d;
    }
  }

  return dist;
}

/**
 * Separable Gaussian blur on a float image (clamped borders).
 */
function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(radius * 2 + 1);
  let ksum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = v;
    ksum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= ksum;

  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        acc += src[row + xx] * kernel[k + radius];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        acc += tmp[yy * w + x] * kernel[k + radius];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
}

/**
 * Zhang-Suen thinning (CACM 1984) restricted to a bounding box. Returns a 1px skeleton.
 */
function zhangSuenThin(
  src: Uint8Array,
  w: number,
  h: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number
): Uint8Array {
  const img = new Uint8Array(src);
  const x0 = Math.max(1, bx0);
  const y0 = Math.max(1, by0);
  const x1 = Math.min(w - 2, bx1);
  const y1 = Math.min(h - 2, by1);
  const toDelete: number[] = [];

  for (let iter = 0; iter < 40; iter++) {
    let changed = false;
    for (let pass = 0; pass < 2; pass++) {
      toDelete.length = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * w + x;
          if (!img[i]) continue;
          const p2 = img[i - w];
          const p3 = img[i - w + 1];
          const p4 = img[i + 1];
          const p5 = img[i + w + 1];
          const p6 = img[i + w];
          const p7 = img[i + w - 1];
          const p8 = img[i - 1];
          const p9 = img[i - w - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A =
            (p2 === 0 && p3 === 1 ? 1 : 0) +
            (p3 === 0 && p4 === 1 ? 1 : 0) +
            (p4 === 0 && p5 === 1 ? 1 : 0) +
            (p5 === 0 && p6 === 1 ? 1 : 0) +
            (p6 === 0 && p7 === 1 ? 1 : 0) +
            (p7 === 0 && p8 === 1 ? 1 : 0) +
            (p8 === 0 && p9 === 1 ? 1 : 0) +
            (p9 === 0 && p2 === 1 ? 1 : 0);
          if (A !== 1) continue;
          if (pass === 0) {
            if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          }
          toDelete.push(i);
        }
      }
      if (toDelete.length > 0) {
        changed = true;
        for (const i of toDelete) img[i] = 0;
      }
    }
    if (!changed) break;
  }
  return img;
}

/**
 * Point-to-segment distance squared helper for tapered anatomical finger capsules.
 */
function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 1e-6 ? clamp(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1) : 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return { dist: Math.hypot(px - cx, py - cy), t };
}

function pointInPoly(px: number, py: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Rasterizes a clean, 100% hand-only anatomical mask from 21 MediaPipe landmarks
 * and computes true 5-finger lengths and 4 inter-finger splay angles.
 */
function buildLandmarkHandMask(
  landmarks: HandLandmark[],
  w: number,
  h: number,
  sensitivity: -1 | 0 | 1
): {
  mask: Uint8Array;
  palmCx: number;
  palmCy: number;
  palmR: number;
  fingerLengths: [number, number, number, number, number];
  fingerSplays: [number, number, number, number];
  thumbProtrusion: number;
  fingerLength: number;
  fingerSpread: number;
} {
  const pts = landmarks.map((p) => [p.x * (w - 1), p.y * (h - 1)] as [number, number]);
  const palmSpan = Math.max(
    8,
    Math.hypot(pts[5][0] - pts[17][0], pts[5][1] - pts[17][1])
  );
  const palmLen = Math.max(
    8,
    Math.hypot(pts[0][0] - pts[9][0], pts[0][1] - pts[9][1])
  );

  // Palm center from wrist + 4 MCP knuckles
  const palmIds = [0, 1, 5, 9, 13, 17];
  let cx = 0;
  let cy = 0;
  for (const id of palmIds) {
    cx += pts[id][0];
    cy += pts[id][1];
  }
  cx /= palmIds.length;
  cy /= palmIds.length;
  const palmR = Math.max(8, Math.min(palmSpan, palmLen) * 0.44);

  const thickScale = sensitivity === -1 ? 0.88 : sensitivity === 1 ? 1.14 : 1.0;

  // Anatomical palm polygon + slightly expanded rim
  const palmPoly: Array<[number, number]> = [
    pts[0],
    pts[1],
    pts[2],
    pts[5],
    pts[9],
    pts[13],
    pts[17],
  ];
  const palmRimPad = palmSpan * 0.055 * thickScale;

  // 15 slender anatomical bone capsules: diameter total (~0.76 * palmSpan) < palmSpan
  // so adjacent fingers keep crisp visible gaps even when only lightly spread.
  const rBase = palmSpan * 0.098 * thickScale;
  const rMid = palmSpan * 0.084 * thickScale;
  const rTip = palmSpan * 0.068 * thickScale;
  const capsules: Array<[number, number, number, number]> = [
    // Thumb (slightly thicker)
    [1, 2, rBase * 1.18, rBase * 1.08],
    [2, 3, rBase * 1.05, rMid * 1.05],
    [3, 4, rMid * 1.02, rTip * 1.05],
    // Index
    [5, 6, rBase, rMid],
    [6, 7, rMid, rTip * 1.02],
    [7, 8, rTip * 1.02, rTip * 0.9],
    // Middle
    [9, 10, rBase * 1.02, rMid * 1.02],
    [10, 11, rMid * 1.02, rTip * 1.04],
    [11, 12, rTip * 1.04, rTip * 0.9],
    // Ring
    [13, 14, rBase * 0.96, rMid * 0.96],
    [14, 15, rMid * 0.96, rTip],
    [15, 16, rTip, rTip * 0.88],
    // Pinky (slender)
    [17, 18, rBase * 0.86, rMid * 0.84],
    [18, 19, rMid * 0.84, rTip * 0.86],
    [19, 20, rTip * 0.86, rTip * 0.78],
  ];

  // Carve lines along the inter-finger webs so adjacent fingers never fuse at the base
  const webCarveEdges = [
    [5, 9],
    [9, 13],
    [13, 17],
  ];

  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let inside = pointInPoly(x, y, palmPoly);
      if (!inside) {
        // Soft palm border padding (skip top knuckle edges so webs stay separated)
        for (let k = 0; k < palmPoly.length; k++) {
          const isTopWeb = k >= 3 && k <= 5;
          if (isTopWeb) continue;
          const a = palmPoly[k];
          const b = palmPoly[(k + 1) % palmPoly.length];
          if (distToSegment(x, y, a[0], a[1], b[0], b[1]).dist <= palmRimPad) {
            inside = true;
            break;
          }
        }
      }
      if (!inside) {
        for (let c = 0; c < capsules.length; c++) {
          const [i0, i1, ra, rb] = capsules[c];
          const { dist, t } = distToSegment(x, y, pts[i0][0], pts[i0][1], pts[i1][0], pts[i1][1]);
          if (dist <= ra + (rb - ra) * t) {
            inside = true;
            break;
          }
        }
      }
      if (inside) mask[y * w + x] = 1;
    }
  }

  // Enforce a subtle minimum separation notch between adjacent fingers above the knuckle line
  const maxCarveR = Math.max(1.2, palmSpan * 0.032);
  for (const [aIdx, bIdx] of webCarveEdges) {
    const midBaseX = (pts[aIdx][0] + pts[bIdx][0]) * 0.5;
    const midBaseY = (pts[aIdx][1] + pts[bIdx][1]) * 0.5;
    const tipMidX = (pts[aIdx + 3][0] + pts[bIdx + 3][0]) * 0.5;
    const tipMidY = (pts[aIdx + 3][1] + pts[bIdx + 3][1]) * 0.5;
    // Start carving slightly above the knuckle line so the palm stays solid
    const startX = midBaseX + (tipMidX - midBaseX) * 0.08;
    const startY = midBaseY + (tipMidY - midBaseY) * 0.08;
    const xMin = Math.max(0, Math.floor(Math.min(startX, tipMidX) - maxCarveR - 1));
    const xMax = Math.min(w - 1, Math.ceil(Math.max(startX, tipMidX) + maxCarveR + 1));
    const yMin = Math.max(0, Math.floor(Math.min(startY, tipMidY) - maxCarveR - 1));
    const yMax = Math.min(h - 1, Math.ceil(Math.max(startY, tipMidY) + maxCarveR + 1));
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        if (distToSegment(x, y, startX, startY, tipMidX, tipMidY).dist <= maxCarveR) {
          mask[y * w + x] = 0;
        }
      }
    }
  }

  // Compute exact anatomical finger lengths normalized by palmLen
  const chainLen = (ids: number[]) => {
    let s = 0;
    for (let i = 0; i < ids.length - 1; i++) {
      s += Math.hypot(
        pts[ids[i + 1]][0] - pts[ids[i]][0],
        pts[ids[i + 1]][1] - pts[ids[i]][1]
      );
    }
    return s / palmLen;
  };
  const rawLens = [
    chainLen([2, 3, 4]),       // thumb
    chainLen([5, 6, 7, 8]),    // index
    chainLen([9, 10, 11, 12]), // middle
    chainLen([13, 14, 15, 16]),// ring
    chainLen([17, 18, 19, 20]),// pinky
  ];
  const fingerLengths: [number, number, number, number, number] = [
    clamp((rawLens[0] - 0.35) / 0.55, 0, 1),
    clamp((rawLens[1] - 0.55) / 0.55, 0, 1),
    clamp((rawLens[2] - 0.62) / 0.58, 0, 1),
    clamp((rawLens[3] - 0.55) / 0.55, 0, 1),
    clamp((rawLens[4] - 0.42) / 0.48, 0, 1),
  ];

  // Inter-finger angular splays
  const dirVec = (a: number, b: number): [number, number] => {
    const dx = pts[b][0] - pts[a][0];
    const dy = pts[b][1] - pts[a][1];
    const l = Math.max(1e-4, Math.hypot(dx, dy));
    return [dx / l, dy / l];
  };
  const angleBetween = (v1: [number, number], v2: [number, number]) => {
    const dot = clamp(v1[0] * v2[0] + v1[1] * v2[1], -1, 1);
    return (Math.acos(dot) * 180) / Math.PI;
  };
  const fDirs = [
    dirVec(2, 4),
    dirVec(5, 8),
    dirVec(9, 12),
    dirVec(13, 16),
    dirVec(17, 20),
  ];
  const rawSplays = [
    angleBetween(fDirs[0], fDirs[1]), // thumb-index (~20..75 deg)
    angleBetween(fDirs[1], fDirs[2]), // index-middle (~4..32 deg)
    angleBetween(fDirs[2], fDirs[3]), // middle-ring (~4..28 deg)
    angleBetween(fDirs[3], fDirs[4]), // ring-pinky (~6..34 deg)
  ];
  const fingerSplays: [number, number, number, number] = [
    clamp((rawSplays[0] - 18) / 52, 0, 1),
    clamp((rawSplays[1] - 4) / 26, 0, 1),
    clamp((rawSplays[2] - 3) / 24, 0, 1),
    clamp((rawSplays[3] - 5) / 28, 0, 1),
  ];

  const thumbProtrusion = clamp(fingerSplays[0] * 0.65 + fingerLengths[0] * 0.35, 0, 1);
  const fingerLength = clamp(
    (fingerLengths[1] + fingerLengths[2] + fingerLengths[3]) / 3,
    0,
    1
  );
  const fingerSpread = clamp(
    (fingerSplays[1] + fingerSplays[2] + fingerSplays[3]) / 3 * 0.75 + fingerSplays[0] * 0.25,
    0,
    1
  );

  return {
    mask,
    palmCx: Math.round(cx),
    palmCy: Math.round(cy),
    palmR,
    fingerLengths,
    fingerSplays,
    thumbProtrusion,
    fingerLength,
    fingerSpread,
  };
}

/**
 * Multi-stage on-device Hand Cutout & Palm-Crease CV Engine.
 * Works on 128x128 RGBA pixels in ~40-80ms completely offline.
 */
export function analyzeHandRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  options: AnalyzeOptions = {}
): HandFeatures {
  const sensitivity = options.sensitivity ?? 0;
  const landmarks =
    Array.isArray(options.landmarks) && options.landmarks.length === 21
      ? options.landmarks
      : null;
  const count = width * height;

  const lum = new Float32Array(count);
  const cbArr = new Float32Array(count);
  const crArr = new Float32Array(count);

  // 1. Convert RGB -> YCbCr
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    cbArr[i] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    crArr[i] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  }

  // 2. Build 3 outer-border background color clusters (top, left, right)
  //    Excludes bottom center where the wrist enters.
  const borderMargin = Math.max(4, Math.floor(width * 0.065));
  const bgTopY: number[] = [];
  const bgTopCb: number[] = [];
  const bgTopCr: number[] = [];
  const bgLeftY: number[] = [];
  const bgLeftCb: number[] = [];
  const bgLeftCr: number[] = [];
  const bgRightY: number[] = [];
  const bgRightCb: number[] = [];
  const bgRightCr: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (y < borderMargin) {
        bgTopY.push(lum[idx]);
        bgTopCb.push(cbArr[idx]);
        bgTopCr.push(crArr[idx]);
      } else if (x < borderMargin && y < height * 0.88) {
        bgLeftY.push(lum[idx]);
        bgLeftCb.push(cbArr[idx]);
        bgLeftCr.push(crArr[idx]);
      } else if (x >= width - borderMargin && y < height * 0.88) {
        bgRightY.push(lum[idx]);
        bgRightCb.push(cbArr[idx]);
        bgRightCr.push(crArr[idx]);
      }
    }
  }

  const bgClusters = [
    {
      y: trimmedStats(bgTopY).mean,
      cb: trimmedStats(bgTopCb).mean,
      cr: trimmedStats(bgTopCr).mean,
    },
    {
      y: trimmedStats(bgLeftY).mean,
      cb: trimmedStats(bgLeftCb).mean,
      cr: trimmedStats(bgLeftCr).mean,
    },
    {
      y: trimmedStats(bgRightY).mean,
      cb: trimmedStats(bgRightCb).mean,
      cr: trimmedStats(bgRightCr).mean,
    },
  ];

  // 3. Adaptive Palm Core color learning from central reticle zone
  const coreX0 = Math.floor(width * 0.36);
  const coreX1 = Math.floor(width * 0.64);
  const coreY0 = Math.floor(height * 0.48);
  const coreY1 = Math.floor(height * 0.74);

  const coreY: number[] = [];
  const coreCb: number[] = [];
  const coreCr: number[] = [];
  const skinCoreY: number[] = [];
  const skinCoreCb: number[] = [];
  const skinCoreCr: number[] = [];

  for (let y = coreY0; y <= coreY1; y++) {
    for (let x = coreX0; x <= coreX1; x++) {
      const idx = y * width + x;
      const yv = lum[idx];
      const cb = cbArr[idx];
      const cr = crArr[idx];
      coreY.push(yv);
      coreCb.push(cb);
      coreCr.push(cr);

      // Broad chromatic skin prior (works across skin tones & warm/cool lighting)
      if (cb >= 74 && cb <= 134 && cr >= 128 && cr <= 182 && yv >= 35) {
        skinCoreY.push(yv);
        skinCoreCb.push(cb);
        skinCoreCr.push(cr);
      }
    }
  }

  const useSkinSamples = skinCoreY.length >= coreY.length * 0.25;
  const pYStats = trimmedStats(useSkinSamples ? skinCoreY : coreY);
  const pCbStats = trimmedStats(useSkinSamples ? skinCoreCb : coreCb);
  const pCrStats = trimmedStats(useSkinSamples ? skinCoreCr : coreCr);

  const palmY = pYStats.mean;
  const palmCb = pCbStats.mean;
  const palmCr = pCrStats.mean;
  const stdY = clamp(pYStats.std * 2.1, 20, 52);
  const stdCb = clamp(pCbStats.std * 2.2, 8, 22);
  const stdCr = clamp(pCrStats.std * 2.2, 8, 22);

  // Measure color separation between learned palm color and nearest background cluster
  let minBgPalmSep = 1e6;
  for (const bg of bgClusters) {
    const dy = (palmY - bg.y) * 0.45;
    const dcb = (palmCb - bg.cb) * 1.45;
    const dcr = (palmCr - bg.cr) * 1.45;
    const d = Math.sqrt(dy * dy + dcb * dcb + dcr * dcr);
    if (d < minBgPalmSep) minBgPalmSep = d;
  }

  // 4. Compute per-pixel adaptive Hand Foreground Likelihood
  const handScore = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    const ny = (y / (height - 1)) * 2 - 1;
    for (let x = 0; x < width; x++) {
      const nx = (x / (width - 1)) * 2 - 1;
      const idx = y * width + x;

      const dCb = (cbArr[idx] - palmCb) / stdCb;
      const dCr = (crArr[idx] - palmCr) / stdCr;
      const dLum = (lum[idx] - palmY) / stdY;

      // Palm similarity (chroma-weighted so shadows on fingers still match!)
      const pPalm = Math.exp(-0.34 * (dCb * dCb + dCr * dCr) - 0.14 * dLum * dLum);

      // Distance from closest border background cluster
      let minBgDist = 1e6;
      for (let b = 0; b < bgClusters.length; b++) {
        const bg = bgClusters[b];
        const dy = (lum[idx] - bg.y) * 0.45;
        const dcb = (cbArr[idx] - bg.cb) * 1.4;
        const dcr = (crArr[idx] - bg.cr) * 1.4;
        const d = Math.sqrt(dy * dy + dcb * dcb + dcr * dcr);
        if (d < minBgDist) minBgDist = d;
      }
      const pNotBg = 1 - Math.exp(-(minBgDist * minBgDist) / 480);

      // Soft spatial vignette (penalizes outer corners where faces/objects intrude)
      const edgePenalty = clamp(1.12 - (nx * nx * 0.42 + (ny - 0.08) * (ny - 0.08) * 0.25), 0.55, 1.0);

      handScore[idx] = pPalm * (0.36 + 0.64 * pNotBg) * edgePenalty;
    }
  }

  let handMask: Uint8Array;
  let palmCx = Math.floor(width * 0.5);
  let palmCy = Math.floor(height * 0.6);
  let palmR = 0;
  let lmMetrics: ReturnType<typeof buildLandmarkHandMask> | null = null;

  if (landmarks) {
    // 21-point neural landmark lock: exact anatomical hand-only mask (zero face/wall bleed!)
    lmMetrics = buildLandmarkHandMask(landmarks, width, height, sensitivity);
    handMask = lmMetrics.mask;
    palmCx = lmMetrics.palmCx;
    palmCy = lmMetrics.palmCy;
    palmR = lmMetrics.palmR;
  } else {
    // Offline/album fallback: adaptive color + morphology + center-seeded BFS + wrist trim
    const baseThresh = clamp(0.46 - sensitivity * 0.085, 0.26, 0.66);
    let mask: Uint8Array = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      mask[i] = handScore[i] >= baseThresh ? 1 : 0;
    }

    // 5. Opening FIRST (breaks thin speckles & dark gaps between fingers WITHOUT fusing them!),
    //    then a gentle single erode-free pass isn't needed—follow with one pass of dilate/erode only if noisy.
    mask = morphErode(mask, width, height);
    mask = morphDilate(mask, width, height);

    // 6. Find best palm-core seed pixel and extract SINGLE connected hand component via BFS
    let bestSeedScore = -1;
    let seedX = Math.floor(width * 0.5);
    let seedY = Math.floor(height * 0.6);

    const searchX0 = Math.floor(width * 0.28);
    const searchX1 = Math.floor(width * 0.72);
    const searchY0 = Math.floor(height * 0.38);
    const searchY1 = Math.floor(height * 0.78);

    for (let y = searchY0; y <= searchY1; y++) {
      for (let x = searchX0; x <= searchX1; x++) {
        const idx = y * width + x;
        if (!mask[idx]) continue;
        const dx = (x - width * 0.5) / width;
        const dy = (y - height * 0.6) / height;
        const s = handScore[idx] - Math.sqrt(dx * dx + dy * dy) * 0.35;
        if (s > bestSeedScore) {
          bestSeedScore = s;
          seedX = x;
          seedY = y;
        }
      }
    }

    handMask =
      bestSeedScore > 0
        ? extractSingleHandComponent(mask, width, height, seedX, seedY)
        : new Uint8Array(count);

    // 7. Distance Transform -> exact Inscribed Palm Center & Radius -> Wrist Auto-Trim
    const distBeforeTrim = computeDistanceTransform(handMask, width, height);
    const pSearchY0 = Math.floor(height * 0.32);
    const pSearchY1 = Math.floor(height * 0.84);
    for (let y = pSearchY0; y <= pSearchY1; y++) {
      for (let x = 2; x < width - 2; x++) {
        const d = distBeforeTrim[y * width + x];
        if (d > palmR) {
          palmR = d;
          palmCx = x;
          palmCy = y;
        }
      }
    }

    if (palmR >= 6) {
      const wristScanStart = clamp(Math.round(palmCy + palmR * 0.72), 0, height - 1);
      const wristMaxCut = clamp(Math.round(palmCy + palmR * 1.18), wristScanStart, height - 1);
      let minSpan = width;
      let wristY = wristMaxCut;

      for (let y = wristScanStart; y <= wristMaxCut; y++) {
        let rowMinX = width;
        let rowMaxX = -1;
        for (let x = 0; x < width; x++) {
          if (handMask[y * width + x]) {
            if (x < rowMinX) rowMinX = x;
            if (x > rowMaxX) rowMaxX = x;
          }
        }
        if (rowMaxX >= rowMinX) {
          const span = rowMaxX - rowMinX + 1;
          if (span < minSpan) {
            minSpan = span;
            wristY = y;
          }
        }
      }

      const cutY = Math.min(wristMaxCut, wristY + 3);
      for (let y = cutY + 1; y < height; y++) {
        for (let x = 0; x < width; x++) {
          handMask[y * width + x] = 0;
        }
      }
    }
  }

  // Recompute area & tight bounding box on wrist-trimmed hand-only mask
  let area = 0;
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let leftMass = 0;
  let rightMass = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (handMask[y * width + x]) {
        area++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x < palmCx) leftMass++;
        else if (x > palmCx) rightMass++;
      }
    }
  }

  // 8. Quality Gate & Confidence
  const areaRatio = area / count;
  let qualityHint: ScanQualityHint = 'OK';
  if (!lmMetrics) {
    if (areaRatio < 0.08 || palmR < width * 0.06) {
      qualityHint = 'TOO_SMALL';
    } else if (areaRatio > 0.78) {
      qualityHint = 'TOO_CLOSE';
    } else if (minBgPalmSep < 14) {
      qualityHint = 'LOW_CONTRAST';
    }
  }

  const sepScore = clamp((minBgPalmSep - 8) / 36, 0, 1);
  const sizeScore =
    areaRatio < 0.08
      ? areaRatio / 0.08
      : areaRatio > 0.78
        ? clamp((0.95 - areaRatio) / 0.17, 0, 1)
        : 1;
  const confidence = lmMetrics
    ? 0.96
    : clamp(sepScore * 0.55 + sizeScore * 0.45, 0.05, 0.99);

  // Fallback geometry if nothing detected
  if (area < 30 || palmR < 4) {
    minX = Math.floor(width * 0.25);
    maxX = Math.floor(width * 0.75);
    minY = Math.floor(height * 0.15);
    maxY = Math.floor(height * 0.85);
    palmCx = Math.floor(width * 0.5);
    palmCy = Math.floor(height * 0.58);
    palmR = Math.floor(width * 0.16);
    area = Math.max(1, (maxX - minX) * (maxY - minY) * 0.5);
  }

  const bboxW = Math.max(4, maxX - minX + 1);
  const bboxH = Math.max(4, maxY - minY + 1);
  const aspectRatio = clamp(bboxH / bboxW, 0.65, 1.85);
  const solidity = clamp(area / (bboxW * bboxH), 0.25, 0.92);

  // 9. Polar Radial Profile from Palm Center -> Finger Length, Spread, Thumb, Asymmetry
  const rayCount = 72; // -180 deg (left) to 0 deg (right) across the top
  const radii = new Float32Array(rayCount);
  const maxRayDist = Math.hypot(width, height);

  for (let rIdx = 0; rIdx < rayCount; rIdx++) {
    const angle = (-Math.PI * (rayCount - 1 - rIdx)) / (rayCount - 1); // -PI .. 0
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let furthest = 0;
    for (let step = 1; step < maxRayDist; step++) {
      const rx = Math.round(palmCx + dx * step);
      const ry = Math.round(palmCy + dy * step);
      if (rx < 0 || rx >= width || ry < 0 || ry >= height) break;
      if (handMask[ry * width + rx]) {
        furthest = step;
      }
    }
    radii[rIdx] = furthest;
  }

  // Smooth radial profile (3-tap)
  const smoothR = new Float32Array(rayCount);
  for (let i = 0; i < rayCount; i++) {
    const a = radii[Math.max(0, i - 1)];
    const b = radii[i];
    const c = radii[Math.min(rayCount - 1, i + 1)];
    smoothR[i] = (a + b + c) / 3;
  }

  // Detect finger peaks & valleys in upper arc (indices 8..64 -> -160..-20 deg)
  let peakCount = 0;
  let maxPeakRatio = 1.2;
  let valleyDepthSum = 0;
  let upperLeftReach = 0;
  let upperRightReach = 0;

  for (let i = 10; i < rayCount - 10; i++) {
    const val = smoothR[i];
    if (i < rayCount / 2) upperLeftReach += val;
    else upperRightReach += val;

    if (
      val > smoothR[i - 1] &&
      val >= smoothR[i + 1] &&
      val > palmR * 1.38
    ) {
      // Find local valleys to left and right within 8 rays
      let leftMin = val;
      for (let k = 1; k <= 8 && i - k >= 0; k++) leftMin = Math.min(leftMin, smoothR[i - k]);
      let rightMin = val;
      for (let k = 1; k <= 8 && i + k < rayCount; k++) rightMin = Math.min(rightMin, smoothR[i + k]);
      const prom = val - Math.max(leftMin, rightMin);
      if (prom > palmR * 0.14) {
        peakCount++;
        valleyDepthSum += prom / Math.max(1, palmR);
      }
    }
    const ratio = val / Math.max(1, palmR);
    if (ratio > maxPeakRatio) maxPeakRatio = ratio;
  }

  // Lateral thumb protrusion (far left indices 0..11 or far right indices 60..71)
  let sideLeftMax = 0;
  let sideRightMax = 0;
  for (let i = 0; i <= 12; i++) sideLeftMax = Math.max(sideLeftMax, smoothR[i]);
  for (let i = rayCount - 13; i < rayCount; i++) sideRightMax = Math.max(sideRightMax, smoothR[i]);
  const thumbRatio = Math.max(sideLeftMax, sideRightMax) / Math.max(1, palmR);
  const thumbProtrusion = lmMetrics
    ? lmMetrics.thumbProtrusion
    : clamp((thumbRatio - 1.2) / 1.3, 0, 1);

  const fingerLength = lmMetrics
    ? lmMetrics.fingerLength
    : clamp((maxPeakRatio - 1.35) / 1.45, 0, 1);
  const fingerSpread = lmMetrics
    ? lmMetrics.fingerSpread
    : clamp(
        (peakCount - 1) * 0.18 + valleyDepthSum * 0.24 + (1 - solidity) * 0.35,
        0,
        1
      );

  const fingerLengths: [number, number, number, number, number] = lmMetrics
    ? lmMetrics.fingerLengths
    : [
        thumbProtrusion,
        clamp(fingerLength * 0.95, 0, 1),
        fingerLength,
        clamp(fingerLength * 0.92, 0, 1),
        clamp(fingerLength * 0.74, 0, 1),
      ];
  const fingerSplays: [number, number, number, number] = lmMetrics
    ? lmMetrics.fingerSplays
    : [thumbProtrusion, fingerSpread, fingerSpread * 0.9, fingerSpread * 0.85];

  // Silhouette asymmetry & lean direction
  let symIntersect = 0;
  let symUnion = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const mx = clamp(2 * palmCx - x, 0, width - 1);
      const a = handMask[y * width + x];
      const b = handMask[y * width + mx];
      if (a && b) symIntersect++;
      if (a || b) symUnion++;
    }
  }
  const symmetry = clamp(symIntersect / Math.max(1, symUnion), 0.2, 0.98);
  const asymmetry = clamp(1 - symmetry, 0.02, 0.8);

  const balanceDiff =
    (rightMass - leftMass) / Math.max(1, rightMass + leftMass) +
    ((upperRightReach - upperLeftReach) / Math.max(1, upperRightReach + upperLeftReach)) * 0.6;
  const tiltSign: -1 | 0 | 1 =
    Math.abs(balanceDiff) < 0.06 ? 0 : balanceDiff > 0 ? 1 : -1;

  // 10. Multi-scale Frangi Vesselness (Hessian eigen-analysis, Frangi et al. MICCAI 1998)
  //     -> hysteresis threshold -> Zhang-Suen thinning -> skeleton graph analysis.
  //     Second-derivative filtering cancels smooth lighting gradients, so only true creases survive.
  const distAfterTrim = computeDistanceTransform(handMask, width, height);
  const innerRadius = Math.max(4, palmR * 0.84);
  const minEdgeClearance = Math.max(3, Math.floor(palmR * 0.16));

  const roiX0 = clamp(Math.floor(palmCx - innerRadius), 3, width - 4);
  const roiX1 = clamp(Math.ceil(palmCx + innerRadius), 3, width - 4);
  const roiY0 = clamp(Math.floor(palmCy - innerRadius), 3, height - 4);
  const roiY1 = clamp(Math.ceil(palmCy + innerRadius), 3, height - 4);

  const inRoi = new Uint8Array(count);
  let roiPixelCount = 0;
  for (let y = roiY0; y <= roiY1; y++) {
    for (let x = roiX0; x <= roiX1; x++) {
      const idx = y * width + x;
      if (!handMask[idx] || distAfterTrim[idx] < minEdgeClearance) continue;
      if (Math.hypot(x - palmCx, y - palmCy) > innerRadius) continue;
      inRoi[idx] = 1;
      roiPixelCount++;
    }
  }

  const valleyMap = new Float32Array(count); // Frangi vesselness (0..1), max over scales
  const lineAngle = new Float32Array(count); // along-line direction at best scale (radians)
  const SIGMAS = [1.0, 1.6, 2.4];
  const BETA = 0.5;

  const l1Arr = new Float32Array(count);
  const l2Arr = new Float32Array(count);
  const angArr = new Float32Array(count);

  for (const sigma of SIGMAS) {
    const sm = gaussianBlur(lum, width, height, sigma);
    const norm = sigma * sigma;
    let maxS = 0;

    for (let y = roiY0; y <= roiY1; y++) {
      for (let x = roiX0; x <= roiX1; x++) {
        const idx = y * width + x;
        if (!inRoi[idx]) continue;
        const c = sm[idx];
        const dxx = (sm[idx + 1] - 2 * c + sm[idx - 1]) * norm;
        const dyy = (sm[idx + width] - 2 * c + sm[idx - width]) * norm;
        const dxy =
          ((sm[idx + width + 1] - sm[idx + width - 1] - sm[idx - width + 1] + sm[idx - width - 1]) / 4) *
          norm;

        const tmp = Math.sqrt((dxx - dyy) * (dxx - dyy) + 4 * dxy * dxy);
        const mu1 = 0.5 * (dxx + dyy + tmp);
        const mu2 = 0.5 * (dxx + dyy - tmp);
        const L1 = Math.abs(mu1) < Math.abs(mu2) ? mu1 : mu2; // small |λ| (along line)
        const L2 = Math.abs(mu1) < Math.abs(mu2) ? mu2 : mu1; // large |λ| (across line)

        // Eigenvector of L1 gives the along-line direction
        let vx = dxy;
        let vy = L1 - dxx;
        if (Math.abs(vx) + Math.abs(vy) < 1e-9) {
          vx = Math.abs(dxx) < Math.abs(dyy) ? 1 : 0;
          vy = Math.abs(dxx) < Math.abs(dyy) ? 0 : 1;
        }

        l1Arr[idx] = L1;
        l2Arr[idx] = L2;
        angArr[idx] = Math.atan2(vy, vx);
        const S = Math.sqrt(L1 * L1 + L2 * L2);
        if (S > maxS) maxS = S;
      }
    }

    // Absolute floor on c keeps JPEG noise from being promoted to "lines" on smooth palms
    const cParam = Math.max(0.5 * maxS, 6);
    for (let y = roiY0; y <= roiY1; y++) {
      for (let x = roiX0; x <= roiX1; x++) {
        const idx = y * width + x;
        if (!inRoi[idx]) continue;
        const L1 = l1Arr[idx];
        const L2 = l2Arr[idx];
        if (L2 <= 0) continue; // dark crease on bright skin => positive across-curvature
        const Rb = L1 / L2;
        const S2 = L1 * L1 + L2 * L2;
        const V =
          Math.exp(-(Rb * Rb) / (2 * BETA * BETA)) * (1 - Math.exp(-S2 / (2 * cParam * cParam)));
        if (V > valleyMap[idx]) {
          valleyMap[idx] = V;
          lineAngle[idx] = angArr[idx];
        }
      }
    }
  }

  // Hysteresis thresholding (relative percentiles + absolute floors)
  const roiV: number[] = [];
  for (let y = roiY0; y <= roiY1; y++) {
    for (let x = roiX0; x <= roiX1; x++) {
      const idx = y * width + x;
      if (inRoi[idx]) roiV.push(valleyMap[idx]);
    }
  }
  roiV.sort((a, b) => a - b);
  const pct = (p: number) => (roiV.length > 0 ? roiV[Math.floor((roiV.length - 1) * p)] : 1);
  const hiThresh = Math.max(pct(0.9), 0.35);
  const loThresh = Math.max(pct(0.76), 0.18);

  const creaseBinary = new Uint8Array(count);
  {
    const queue = new Int32Array(Math.max(1, roiPixelCount));
    let head = 0;
    let tail = 0;
    for (let y = roiY0; y <= roiY1; y++) {
      for (let x = roiX0; x <= roiX1; x++) {
        const idx = y * width + x;
        if (inRoi[idx] && valleyMap[idx] >= hiThresh) {
          creaseBinary[idx] = 1;
          if (tail < queue.length) queue[tail++] = idx;
        }
      }
    }
    while (head < tail) {
      const idx = queue[head++];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const n = idx + dy * width + dx;
          if (inRoi[n] && !creaseBinary[n] && valleyMap[n] >= loThresh) {
            creaseBinary[n] = 1;
            if (tail < queue.length) queue[tail++] = n;
          }
        }
      }
    }
  }

  // Zhang-Suen thinning -> 1px palm-line skeleton
  const skeleton = zhangSuenThin(creaseBinary, width, height, roiX0, roiY0, roiX1, roiY1);

  // Connected-component graph analysis on the skeleton (8-connectivity)
  const cleanCrease = new Uint8Array(count);
  const compLabel = new Int32Array(count);
  const minCompPx = 5;
  const majorCompPx = Math.max(6, Math.round(innerRadius * 0.45));
  let majorLines = 0;
  let longestComp = 0;
  {
    let label = 0;
    const stack: number[] = [];
    const members: number[] = [];
    for (let y = roiY0; y <= roiY1; y++) {
      for (let x = roiX0; x <= roiX1; x++) {
        const start = y * width + x;
        if (!skeleton[start] || compLabel[start]) continue;
        label++;
        members.length = 0;
        stack.push(start);
        compLabel[start] = label;
        while (stack.length > 0) {
          const idx = stack.pop() as number;
          members.push(idx);
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const n = idx + dy * width + dx;
              if (skeleton[n] && !compLabel[n]) {
                compLabel[n] = label;
                stack.push(n);
              }
            }
          }
        }
        if (members.length >= minCompPx) {
          for (const m of members) cleanCrease[m] = 1;
          if (members.length >= majorCompPx) majorLines++;
          if (members.length > longestComp) longestComp = members.length;
        }
      }
    }
  }

  // Accumulate palm-line features from the cleaned skeleton
  let creasePixels = 0;
  let branchPoints = 0;
  let horizEnergy = 0;
  let vertEnergy = 0;
  let upperEnergy = 0;
  let lowerEnergy = 0;
  let slantSum = 0;
  let vSum = 0;

  for (let y = roiY0; y <= roiY1; y++) {
    for (let x = roiX0; x <= roiX1; x++) {
      const idx = y * width + x;
      if (!cleanCrease[idx]) continue;
      creasePixels++;

      let neigh = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (cleanCrease[idx + dy * width + dx]) neigh++;
        }
      }
      if (neigh >= 3) branchPoints++;

      const w = Math.max(0.05, valleyMap[idx]);
      const a = lineAngle[idx];
      horizEnergy += w * Math.abs(Math.cos(a));
      vertEnergy += w * Math.abs(Math.sin(a));
      slantSum += w * -Math.sin(2 * a); // image y-axis points down
      vSum += w;

      if (y <= palmCy) upperEnergy += w;
      else lowerEnergy += w;
    }
  }

  const palmDiameter = Math.max(4, innerRadius * 2);
  const lineDensity = clamp(creasePixels / palmDiameter / 4.5, 0.05, 0.98);
  const lineOrientation = clamp(
    ((horizEnergy - vertEnergy) / Math.max(1e-6, horizEnergy + vertEnergy)) * 1.6,
    -1,
    1
  );
  const heartVsLife = clamp(upperEnergy / Math.max(1e-3, upperEnergy + lowerEnergy), 0.1, 0.9);
  const headLineSlope = clamp((slantSum / Math.max(1e-6, vSum)) * 1.8, -1, 1);
  const ridgeContrast = clamp((vSum / Math.max(1, creasePixels)) * 1.1, 0.05, 0.98);
  const lineLength = clamp(longestComp / palmDiameter, 0, 1);
  const palmRedness = clamp((palmCr - 138) / 28, 0, 1);

  // 8x6 palm-line sigil (the real skeleton, downsampled) to imprint onto the character
  const SIGIL_W = 8;
  const SIGIL_H = 6;
  const palmSigil: number[][] = Array.from({ length: SIGIL_H }, () => Array(SIGIL_W).fill(0));
  {
    const sx0 = palmCx - innerRadius;
    const sy0 = palmCy - innerRadius;
    const cellW = palmDiameter / SIGIL_W;
    const cellH = palmDiameter / SIGIL_H;
    for (let gy = 0; gy < SIGIL_H; gy++) {
      for (let gx = 0; gx < SIGIL_W; gx++) {
        const x0 = Math.floor(sx0 + gx * cellW);
        const x1 = Math.floor(sx0 + (gx + 1) * cellW);
        const y0 = Math.floor(sy0 + gy * cellH);
        const y1 = Math.floor(sy0 + (gy + 1) * cellH);
        let hits = 0;
        for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) {
          for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
            if (cleanCrease[y * width + x]) hits++;
          }
        }
        if (hits >= 2) palmSigil[gy][gx] = 2;
      }
    }
  }

  // 11. Build crisp 32x32 centered PALM MAP (0 = bg, 1 = soft hand fill, 2 = outline & palm lines)
  //     Uses strict non-overlapping center-biased subsampling so thin finger gaps never fuse!
  const MAP_SIZE = 32;
  const PAD = 2;
  const usable = MAP_SIZE - PAD * 2;
  const maxDim = Math.max(bboxW, bboxH);
  const scale = maxDim / usable;
  const cxSrc = (minX + maxX) * 0.5;
  const cySrc = (minY + maxY) * 0.5;

  const mapMask: number[][] = Array.from({ length: MAP_SIZE }, () => Array(MAP_SIZE).fill(0));
  const mapCrease: number[][] = Array.from({ length: MAP_SIZE }, () => Array(MAP_SIZE).fill(0));

  for (let py = 0; py < MAP_SIZE; py++) {
    for (let px = 0; px < MAP_SIZE; px++) {
      const fx0 = cxSrc + (px - MAP_SIZE * 0.5) * scale;
      const fy0 = cySrc + (py - MAP_SIZE * 0.5) * scale;

      // Sample a 2x2 sub-grid centered strictly inside this output cell (no neighbor bleed!)
      let fg = 0;
      let cr = 0;
      const offsets = [0.25, 0.75];
      for (let oy = 0; oy < 2; oy++) {
        const sy = Math.round(fy0 + offsets[oy] * scale);
        if (sy < 0 || sy >= height) continue;
        for (let ox = 0; ox < 2; ox++) {
          const sx = Math.round(fx0 + offsets[ox] * scale);
          if (sx < 0 || sx >= width) continue;
          const idx = sy * width + sx;
          if (handMask[idx]) fg++;
          if (cleanCrease[idx]) cr++;
        }
      }

      // Landmark masks carve explicit web gaps (fg>=2 keeps slender fingers continuous);
      // fallback CV masks use strict majority (fg>=3) so narrow finger gaps never bridge.
      const fillNeed = lmMetrics ? 2 : 3;
      if (fg >= fillNeed) {
        mapMask[py][px] = 1;
        if (cr >= 1) {
          mapCrease[py][px] = 1;
        } else {
          const sx0 = Math.max(0, Math.floor(fx0));
          const sx1 = Math.min(width, Math.ceil(fx0 + scale));
          const sy0 = Math.max(0, Math.floor(fy0));
          const sy1 = Math.min(height, Math.ceil(fy0 + scale));
          for (let sy = sy0; sy < sy1 && !mapCrease[py][px]; sy++) {
            for (let sx = sx0; sx < sx1; sx++) {
              if (cleanCrease[sy * width + sx]) {
                mapCrease[py][px] = 1;
                break;
              }
            }
          }
        }
      }
    }
  }

  const palmPreview: number[][] = Array.from({ length: MAP_SIZE }, () => Array(MAP_SIZE).fill(0));
  for (let py = 0; py < MAP_SIZE; py++) {
    for (let px = 0; px < MAP_SIZE; px++) {
      if (!mapMask[py][px]) continue;
      const isOutline =
        px === 0 ||
        px === MAP_SIZE - 1 ||
        py === 0 ||
        py === MAP_SIZE - 1 ||
        !mapMask[py][px - 1] ||
        !mapMask[py][px + 1] ||
        !mapMask[py - 1][px] ||
        !mapMask[py + 1][px];

      if (isOutline || mapCrease[py][px]) {
        palmPreview[py][px] = 2;
      } else {
        palmPreview[py][px] = 1;
      }
    }
  }

  // 12. Quantized deterministic palm fingerprint seed
  const sigBytes: number[] = [
    Math.round(aspectRatio * 12),
    Math.round(solidity * 12),
    Math.round(fingerSpread * 12),
    Math.round(fingerLength * 12),
    Math.round(asymmetry * 12),
    tiltSign + 1,
    Math.round(thumbProtrusion * 12),
    Math.round(lineDensity * 12),
    Math.round((lineOrientation + 1) * 8),
    Math.round(heartVsLife * 12),
    Math.round((headLineSlope + 1) * 8),
    Math.round(ridgeContrast * 12),
  ];

  // Add 4x4 coarse crease grid from inner palm
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const rx0 = roiX0 + Math.floor(((roiX1 - roiX0) * gx) / 4);
      const rx1 = roiX0 + Math.floor(((roiX1 - roiX0) * (gx + 1)) / 4);
      const ry0 = roiY0 + Math.floor(((roiY1 - roiY0) * gy) / 4);
      const ry1 = roiY0 + Math.floor(((roiY1 - roiY0) * (gy + 1)) / 4);
      let sum = 0;
      let n = 0;
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          sum += valleyMap[y * width + x];
          n++;
        }
      }
      sigBytes.push(Math.round(clamp((sum / Math.max(1, n)) * 40, 0, 15)));
    }
  }

  const seed = fnv1aHash(sigBytes);

  return {
    aspectRatio,
    solidity,
    fingerSpread,
    fingerLength,
    asymmetry,
    tiltSign,
    thumbProtrusion,
    symmetry,
    lineDensity,
    lineOrientation,
    heartVsLife,
    headLineSlope,
    ridgeContrast,
    branchPoints,
    majorLines,
    lineLength,
    palmRedness,
    palmSigil,
    confidence,
    landmarkLocked: Boolean(lmMetrics),
    fingerLengths,
    fingerSplays,
    qualityHint,
    seed,
    palmPreview,
  };
}
