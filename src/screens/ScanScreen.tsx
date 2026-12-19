import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Accelerometer, Gyroscope } from 'expo-sensors';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Rect } from 'react-native-svg';
import { LcdMatrix } from '../components/LcdMatrix';
import {
  LcdActionButton,
  LcdBar,
  LcdBox,
  LcdChip,
  LcdFooter,
  LcdHeader,
} from '../components/LcdUI';
import { PulseScope } from '../components/PulseScope';
import {
  RppgCameraSensor,
  type RppgCameraHandle,
} from '../components/RppgCameraSensor';
import type { DeckControls } from '../components/HandheldShell';
import {
  analyzeHandRgba,
  decodeHandBase64Jpeg,
  decodeHandImageUri,
  type DecodedHandBuffer,
} from '../engine/handAnalyzer';
import { fuseBio } from '../engine/bioFusion';
import {
  blendHandSignature,
  extractHandSignature,
  type HandMatchCandidate,
} from '../engine/handSignature';
import { analyzeRppgSamples, type RgbFrameSample, type RppgResult } from '../engine/rppgCore';
import { analyzeImuSamples, type ImuSample, type SensorBiometrics } from '../engine/sensorCore';
import {
  createCharacterFromHand,
  createRivalFromHand,
  totalStats,
} from '../engine/characterGenerator';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import { playSfx } from '../engine/soundEngine';
import { findMatchingMatesInDb } from '../services/mateRepository';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type {
  BioReadout,
  HandFeatures,
  HandLandmark,
  HandSignature,
  PalmateCharacter,
  RivalRecord,
  ScanQualityHint,
} from '../types/palmate';

interface ScanScreenProps {
  mode: 'self' | 'rival' | 'friend';
  canCancel: boolean;
  existingPlayer?: PalmateCharacter | null;
  friendCount?: number;
  onCompleteSelf: (character: PalmateCharacter) => void;
  onRescanBio?: (bio: BioReadout, handSignature?: HandSignature) => void;
  onCompleteRival: (rival: RivalRecord) => void;
  onCompleteFriend?: (friend: RivalRecord) => void;
  onOpenFriendZoo?: () => void;
  onCancel: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

type ScanStage =
  | 'CHOOSE_MODE'
  | 'CAMERA'
  | 'MEASURING'
  | 'SCANNING'
  | 'HAND_MATCH'
  | 'CHECK_MAP'
  | 'MORPH'
  | 'REVEAL'
  | 'RESCAN_DONE'
  | 'ERROR';
type ScanIntent = 'rescan' | 'new';
type Sensitivity = -1 | 0 | 1;

const QUALITY_TEXT: Record<ScanQualityHint, string> = {
  OK: 'OK',
  LOW_CONTRAST: 'LOW',
  TOO_SMALL: 'FAR',
  TOO_CLOSE: 'NEAR',
};

const EMPTY_WAVE = new Array(28).fill(0);

export const ScanScreen: React.FC<ScanScreenProps> = ({
  mode,
  canCancel,
  existingPlayer = null,
  friendCount = 0,
  onCompleteSelf,
  onRescanBio,
  onCompleteRival,
  onCompleteFriend,
  onOpenFriendZoo,
  onCancel,
  onControlsChange,
}) => {
  const canRescan = mode === 'self' && existingPlayer !== null;
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const rppgRef = useRef<RppgCameraHandle | null>(null);

  const [useOpticalSensor, setUseOpticalSensor] = useState(true);
  const [sensorReady, setSensorReady] = useState(false);
  const [trackerReady, setTrackerReady] = useState(false);
  const [handDetected, setHandDetected] = useState(false);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [scanIntent, setScanIntent] = useState<ScanIntent>(canRescan ? 'rescan' : 'new');
  const [choiceIdx, setChoiceIdx] = useState(0);
  const [stage, setStage] = useState<ScanStage>(canRescan ? 'CHOOSE_MODE' : 'CAMERA');
  const [scanRow, setScanRow] = useState(0);
  const [sensitivity, setSensitivity] = useState<Sensitivity>(0);

  const [measureProgress, setMeasureProgress] = useState(0);
  const [liveWave, setLiveWave] = useState<number[]>(EMPTY_WAVE);

  const decodedBufferRef = useRef<DecodedHandBuffer | null>(null);
  const landmarksRef = useRef<HandLandmark[] | null>(null);
  const handSigRef = useRef<HandSignature | null>(null);
  const rppgResultRef = useRef<RppgResult | null>(null);
  const imuBioRef = useRef<SensorBiometrics>({
    steadiness: 0.65,
    tremorHz: 7.5,
    tiltDeg: 0,
    microEnergy: 0.35,
    sampleCount: 0,
  });

  const imuSamplesRef = useRef<ImuSample[]>([]);
  const latestGyroRef = useRef({ x: 0, y: 0, z: 0 });
  const imuSubsRef = useRef<Array<{ remove: () => void }>>([]);
  const fallbackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [features, setFeatures] = useState<HandFeatures | null>(null);
  const [bio, setBio] = useState<BioReadout | null>(null);
  const [selfResult, setSelfResult] = useState<PalmateCharacter | null>(null);
  const [rivalResult, setRivalResult] = useState<RivalRecord | null>(null);
  const [handMatches, setHandMatches] = useState<HandMatchCandidate[]>([]);
  const [matchIdx, setMatchIdx] = useState(0);
  const [nameInput, setNameInput] = useState('');
  const [namePromptErr, setNamePromptErr] = useState(false);
  const nameInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [animFrame, setAnimFrame] = useState(0);

  const stopImuRecording = useCallback((): SensorBiometrics => {
    for (const sub of imuSubsRef.current) {
      try {
        sub.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
    imuSubsRef.current = [];
    if (fallbackTimerRef.current) {
      clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    const analyzed = analyzeImuSamples(imuSamplesRef.current);
    imuBioRef.current = analyzed;
    return analyzed;
  }, []);

  const startImuRecording = useCallback((pushToScope = false) => {
    stopImuRecording();
    imuSamplesRef.current = [];
    latestGyroRef.current = { x: 0, y: 0, z: 0 };
    const tStart = Date.now();
    let tickCount = 0;

    try {
      Accelerometer.setUpdateInterval(16);
      Gyroscope.setUpdateInterval(16);

      const gSub = Gyroscope.addListener((g) => {
        latestGyroRef.current = g;
      });
      const aSub = Accelerometer.addListener((a) => {
        const g = latestGyroRef.current;
        imuSamplesRef.current.push({
          t: Date.now() - tStart,
          ax: a.x,
          ay: a.y,
          az: a.z,
          gx: g.x,
          gy: g.y,
          gz: g.z,
        });
        if (pushToScope) {
          tickCount++;
          if (tickCount % 4 === 0) {
            const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 1;
            const v = Math.max(-1, Math.min(1, mag * 14));
            setLiveWave((prev) => [...prev.slice(1), v]);
          }
        }
      });
      imuSubsRef.current = [aSub, gSub];
    } catch {
      // Sensor unavailable
    }
  }, [stopImuRecording]);

  useEffect(() => {
    return () => {
      stopImuRecording();
    };
  }, [stopImuRecording]);

  useEffect(() => {
    if (stage !== 'REVEAL' && stage !== 'HAND_MATCH' && stage !== 'RESCAN_DONE') return;
    const periodMs = bio ? Math.max(280, Math.min(700, Math.round(30000 / bio.bpm))) : 450;
    const id = setInterval(() => setAnimFrame((f) => (f + 1) % 2), periodMs);
    return () => clearInterval(id);
  }, [bio, stage]);

  useEffect(() => {
    if (stage !== 'SCANNING' && stage !== 'MORPH') return;
    setScanRow(0);
    const id = setInterval(() => {
      setScanRow((r) => (r + 2) % 32);
    }, 45);
    return () => clearInterval(id);
  }, [stage]);

  const applyAnalysis = useCallback(
    (buf: DecodedHandBuffer, sens: Sensitivity) => {
      const extracted = analyzeHandRgba(buf.rgba, buf.width, buf.height, {
        sensitivity: sens,
        landmarks: landmarksRef.current,
      });
      const fused = fuseBio(rppgResultRef.current, imuBioRef.current, extracted);
      const sig = extractHandSignature(landmarksRef.current, extracted);
      handSigRef.current = sig;
      setFeatures(extracted);
      setBio(fused);
      setSensitivity(sens);

      if (mode === 'self') {
        const created = createCharacterFromHand(extracted, fused);
        setSelfResult({ ...created, handSignature: sig });
        setRivalResult(null);
      } else {
        setRivalResult(createRivalFromHand(extracted, fused));
        setSelfResult(null);
      }
      return { extracted, fused, sig };
    },
    [mode]
  );

  const routeAfterAnalysis = useCallback(
    async (extracted: HandFeatures, sig: HandSignature) => {
      if (scanIntent === 'rescan' && existingPlayer) {
        playSfx('birth');
        setStage('RESCAN_DONE');
        return;
      }
      if (mode === 'self') {
        try {
          const matches = await findMatchingMatesInDb(sig, extracted.palmSigil);
          if (matches.length > 0) {
            setHandMatches(matches);
            setMatchIdx(0);
            playSfx('confirm');
            setStage('HAND_MATCH');
            return;
          }
        } catch {
          // Non-fatal: fall through to new character flow
        }
      }
      setStage('CHECK_MAP');
    },
    [existingPlayer, mode, scanIntent]
  );

  const processUri = useCallback(
    async (
      uri: string,
      width?: number,
      height?: number,
      mirrorHorizontal = false
    ) => {
      setStage('SCANNING');
      setErrorMsg('');
      setNameInput('');
      setNamePromptErr(false);
      setHandMatches([]);
      try {
        const buf = await decodeHandImageUri(uri, {
          sourceWidth: width,
          sourceHeight: height,
          mirrorHorizontal,
        });
        decodedBufferRef.current = buf;
        const { extracted, sig } = applyAnalysis(buf, 0);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        await routeAfterAnalysis(extracted, sig);
      } catch {
        setErrorMsg('SCAN ERR');
        setStage('ERROR');
      }
    },
    [applyAnalysis, routeAfterAnalysis]
  );

  const handleOpticalReady = useCallback(() => {
    setSensorReady(true);
  }, []);

  const handleOpticalUnavailable = useCallback(() => {
    setUseOpticalSensor(false);
    setTrackerReady(false);
    setHandDetected(false);
    setSensorReady(false);
  }, []);

  const handleTrackerState = useCallback((ready: boolean, detected: boolean) => {
    setTrackerReady(ready);
    setHandDetected(detected);
  }, []);

  const handleOpticalTick = useCallback(
    (progress: number, v: number, detected: boolean) => {
      setMeasureProgress(progress);
      setHandDetected(detected);
      setLiveWave((prev) => [...prev.slice(1), v]);
    },
    []
  );

  const handleOpticalComplete = useCallback(
    (
      samples: RgbFrameSample[],
      jpegBase64: string,
      landmarks: HandLandmark[] | null
    ) => {
      stopImuRecording();
      setStage('SCANNING');
      setErrorMsg('');
      setNameInput('');
      setNamePromptErr(false);
      setHandMatches([]);
      try {
        rppgResultRef.current = analyzeRppgSamples(samples);
        landmarksRef.current = landmarks;
        const buf = decodeHandBase64Jpeg(jpegBase64);
        decodedBufferRef.current = buf;
        const { extracted, sig } = applyAnalysis(buf, 0);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        void routeAfterAnalysis(extracted, sig);
      } catch {
        setErrorMsg('SCAN ERR');
        setStage('ERROR');
      }
    },
    [applyAnalysis, routeAfterAnalysis, stopImuRecording]
  );

  const handleStartMeasure = useCallback(() => {
    if (stage !== 'CAMERA' || !sensorReady) return;
    setMeasureProgress(0);
    setLiveWave(EMPTY_WAVE);
    rppgResultRef.current = null;
    setStage('MEASURING');
    playSfx('scan');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    if (useOpticalSensor && rppgRef.current) {
      startImuRecording(false);
      rppgRef.current.startScan(6400);
    } else {
      landmarksRef.current = null;
      startImuRecording(true);
      const started = Date.now();
      const durationMs = 2000;
      fallbackTimerRef.current = setInterval(async () => {
        const p = Math.min(1, (Date.now() - started) / durationMs);
        setMeasureProgress(p);
        if (p >= 1) {
          stopImuRecording();
          try {
            if (!cameraRef.current) throw new Error('No camera');
            const pic = await cameraRef.current.takePictureAsync({
              quality: 0.8,
              skipProcessing: false,
            });
            if (pic?.uri) {
              await processUri(pic.uri, pic.width, pic.height, facing === 'front');
            } else {
              setErrorMsg('CAM ERR');
              setStage('ERROR');
            }
          } catch {
            setErrorMsg('CAM ERR');
            setStage('ERROR');
          }
        }
      }, 90);
    }
  }, [
    facing,
    processUri,
    sensorReady,
    stage,
    startImuRecording,
    stopImuRecording,
    useOpticalSensor,
  ]);

  const handleCancelMeasure = useCallback(() => {
    rppgRef.current?.cancelScan();
    stopImuRecording();
    setStage('CAMERA');
  }, [stopImuRecording]);

  const handleCycleSensitivity = useCallback(() => {
    const buf = decodedBufferRef.current;
    if (!buf) return;
    const nextSens: Sensitivity =
      sensitivity === 0 ? 1 : sensitivity === 1 ? -1 : 0;
    applyAnalysis(buf, nextSens);
  }, [applyAnalysis, sensitivity]);

  const handleSetSensitivity = useCallback(
    (sens: Sensitivity) => {
      const buf = decodedBufferRef.current;
      if (!buf) return;
      applyAnalysis(buf, sens);
    },
    [applyAnalysis]
  );

  const handleAcceptMap = useCallback(() => {
    setStage('MORPH');
    setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      playSfx('birth');
      setStage('REVEAL');
    }, 520);
  }, []);

  const handlePickPhoto = useCallback(async () => {
    if (stage !== 'CAMERA' && stage !== 'ERROR') return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (!res.canceled && res.assets[0]?.uri) {
        rppgResultRef.current = null;
        landmarksRef.current = null;
        imuBioRef.current = {
          steadiness: 0.65,
          tremorHz: 7.5,
          tiltDeg: 0,
          microEnergy: 0.35,
          sampleCount: 0,
        };
        const asset = res.assets[0];
        await processUri(asset.uri, asset.width, asset.height, false);
      }
    } catch {
      setErrorMsg('IMG ERR');
      setStage('ERROR');
    }
  }, [processUri, stage]);

  const handleConfirm = useCallback(() => {
    const trimmed = nameInput.trim().slice(0, 8);
    if (trimmed.length === 0) {
      setNamePromptErr(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      nameInputRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    if (mode === 'self' && selfResult) {
      onCompleteSelf({ ...selfResult, name: trimmed });
    } else if (mode === 'friend' && rivalResult && onCompleteFriend) {
      onCompleteFriend({ ...rivalResult, name: trimmed });
    } else if (mode === 'rival' && rivalResult) {
      onCompleteRival({ ...rivalResult, name: trimmed });
    }
  }, [mode, nameInput, onCompleteFriend, onCompleteRival, onCompleteSelf, rivalResult, selfResult]);

  const handleRetry = useCallback(() => {
    Keyboard.dismiss();
    rppgRef.current?.cancelScan();
    stopImuRecording();
    decodedBufferRef.current = null;
    landmarksRef.current = null;
    handSigRef.current = null;
    rppgResultRef.current = null;
    setFeatures(null);
    setBio(null);
    setSelfResult(null);
    setRivalResult(null);
    setHandMatches([]);
    setMatchIdx(0);
    setNameInput('');
    setNamePromptErr(false);
    setSensitivity(0);
    setErrorMsg('');
    setStage('CAMERA');
  }, [stopImuRecording]);

  const handleLoginMatched = useCallback(() => {
    const picked = handMatches[matchIdx];
    if (!picked) {
      setStage('CHECK_MAP');
      return;
    }
    const updatedSig = handSigRef.current
      ? blendHandSignature(picked.character.handSignature, handSigRef.current)
      : picked.character.handSignature;
    const updatedChar: PalmateCharacter = {
      ...picked.character,
      bio: bio ?? picked.character.bio,
      handSignature: updatedSig,
      mood: 3,
    };
    playSfx('birth');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onCompleteSelf(updatedChar);
  }, [bio, handMatches, matchIdx, onCompleteSelf]);

  const handleSkipMatchToNew = useCallback(() => {
    playSfx('btn');
    setStage('CHECK_MAP');
  }, []);

  const handleCommitRescan = useCallback(() => {
    if (bio && onRescanBio) {
      playSfx('confirm');
      onRescanBio(bio, handSigRef.current ?? undefined);
    } else {
      onCancel();
    }
  }, [bio, onCancel, onRescanBio]);

  const startWithIntent = useCallback((intent: ScanIntent) => {
    playSfx('confirm');
    setScanIntent(intent);
    setStage('CAMERA');
  }, []);

  useEffect(() => {
    if (stage === 'CHOOSE_MODE') {
      const choiceCount = onOpenFriendZoo ? 3 : 2;
      onControlsChange({
        leftLabel: 'NEXT',
        centerLabel: 'OK',
        rightLabel: canCancel ? 'BACK' : '',
        onLeft: () => setChoiceIdx((i) => (i + 1) % choiceCount),
        onCenter: () => {
          if (choiceIdx === 0) {
            startWithIntent('rescan');
          } else if (onOpenFriendZoo && choiceIdx === 1) {
            playSfx('confirm');
            onOpenFriendZoo();
          } else {
            startWithIntent('new');
          }
        },
        onRight: canCancel ? onCancel : undefined,
      });
    } else if (stage === 'RESCAN_DONE') {
      onControlsChange({
        leftLabel: 'RETRY',
        centerLabel: 'OK',
        rightLabel: canCancel ? 'BACK' : '',
        onLeft: handleRetry,
        onCenter: handleCommitRescan,
        onRight: canCancel ? onCancel : undefined,
      });
    } else if (stage === 'CAMERA') {
      onControlsChange({
        leftLabel: 'PHOTO',
        centerLabel: 'SCAN',
        rightLabel: canCancel ? 'BACK' : '',
        onLeft: handlePickPhoto,
        onCenter: permission?.granted ? handleStartMeasure : requestPermission,
        onRight: canRescan ? () => setStage('CHOOSE_MODE') : canCancel ? onCancel : undefined,
        centerDisabled: permission?.granted ? !sensorReady : false,
      });
    } else if (stage === 'MEASURING') {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'HOLD',
        rightLabel: 'STOP',
        onRight: handleCancelMeasure,
      });
    } else if (stage === 'SCANNING' || stage === 'MORPH') {
      onControlsChange({
        leftLabel: '',
        centerLabel: '...',
        rightLabel: '',
      });
    } else if (stage === 'HAND_MATCH') {
      const hasMulti = handMatches.length > 1;
      onControlsChange({
        leftLabel: hasMulti ? 'NEXT' : '',
        centerLabel: 'LOGIN',
        rightLabel: 'NEW',
        onLeft: hasMulti
          ? () => setMatchIdx((i) => (i + 1) % handMatches.length)
          : undefined,
        onCenter: handleLoginMatched,
        onRight: handleSkipMatchToNew,
      });
    } else if (stage === 'CHECK_MAP') {
      onControlsChange({
        leftLabel: 'ADJ',
        centerLabel: 'OK',
        rightLabel: 'RETRY',
        onLeft: handleCycleSensitivity,
        onCenter: handleAcceptMap,
        onRight: handleRetry,
      });
    } else if (stage === 'REVEAL') {
      onControlsChange({
        leftLabel: 'RETRY',
        centerLabel: mode === 'rival' ? 'FIGHT' : mode === 'friend' ? 'ADD' : 'OK',
        rightLabel: canCancel ? 'BACK' : '',
        onLeft: handleRetry,
        onCenter: handleConfirm,
        onRight: canCancel ? onCancel : undefined,
      });
    } else {
      onControlsChange({
        leftLabel: 'PHOTO',
        centerLabel: 'RETRY',
        rightLabel: canCancel ? 'BACK' : '',
        onLeft: handlePickPhoto,
        onCenter: handleRetry,
        onRight: canCancel ? onCancel : undefined,
      });
    }
  }, [
    canCancel,
    canRescan,
    choiceIdx,
    handleAcceptMap,
    handleCancelMeasure,
    handleCommitRescan,
    handleConfirm,
    handleCycleSensitivity,
    handleLoginMatched,
    handlePickPhoto,
    handleRetry,
    handleSkipMatchToNew,
    handleStartMeasure,
    handMatches.length,
    mode,
    onCancel,
    onControlsChange,
    onOpenFriendZoo,
    permission?.granted,
    requestPermission,
    sensorReady,
    stage,
    startWithIntent,
  ]);

  const activeEntity = mode === 'self' ? selfResult : rivalResult;
  const activeStats = selfResult ? totalStats(selfResult) : rivalResult?.stats;

  const animatedMapGrid = React.useMemo(() => {
    const base =
      features?.palmPreview ??
      Array.from({ length: 32 }, () => Array(32).fill(0));
    return base.map((row, y) =>
      row.map((cell) => (y === scanRow || y === scanRow + 1 ? 2 : cell))
    );
  }, [features?.palmPreview, scanRow]);

  if (stage === 'CHOOSE_MODE' && existingPlayer) {
    const sprite = buildCharacterSprite(
      existingPlayer.genes,
      animFrame === 0 ? 'idle1' : 'idle2',
      existingPlayer.palmSigil
    );
    return (
      <View style={styles.fullRoot}>
        <LcdHeader left="SCAN" right={existingPlayer.name} />

        <View style={styles.choiceBody}>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.45} />

          <View style={styles.choiceList}>
            <Pressable
              style={[styles.choiceBtn, choiceIdx === 0 && styles.choiceBtnActive]}
              onPress={() => {
                setChoiceIdx(0);
                startWithIntent('rescan');
              }}
            >
              <Text style={[styles.choiceTitle, choiceIdx === 0 && styles.choiceInv]}>
                {choiceIdx === 0 ? '▶ ' : '  '}RESCAN
              </Text>
              <Text style={[styles.choiceSub, choiceIdx === 0 && styles.choiceInvSub]}>
                ♥ BPM / BIO
              </Text>
            </Pressable>

            {onOpenFriendZoo ? (
              <Pressable
                style={[styles.choiceBtn, choiceIdx === 1 && styles.choiceBtnActive]}
                onPress={() => {
                  setChoiceIdx(1);
                  playSfx('confirm');
                  onOpenFriendZoo();
                }}
              >
                <Text style={[styles.choiceTitle, choiceIdx === 1 && styles.choiceInv]}>
                  {choiceIdx === 1 ? '▶ ' : '  '}FRIEND ZOO
                </Text>
                <Text style={[styles.choiceSub, choiceIdx === 1 && styles.choiceInvSub]}>
                  ×{friendCount}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                styles.choiceBtn,
                choiceIdx === (onOpenFriendZoo ? 2 : 1) && styles.choiceBtnActive,
              ]}
              onPress={() => {
                setChoiceIdx(onOpenFriendZoo ? 2 : 1);
                startWithIntent('new');
              }}
            >
              <Text
                style={[
                  styles.choiceTitle,
                  choiceIdx === (onOpenFriendZoo ? 2 : 1) && styles.choiceInv,
                ]}
              >
                {choiceIdx === (onOpenFriendZoo ? 2 : 1) ? '▶ ' : '  '}HAND LOGIN / NEW
              </Text>
              <Text
                style={[
                  styles.choiceSub,
                  choiceIdx === (onOpenFriendZoo ? 2 : 1) && styles.choiceInvSub,
                ]}
              >
                ⇄ / +
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  if (stage === 'RESCAN_DONE' && existingPlayer && bio) {
    const sprite = buildCharacterSprite(
      existingPlayer.genes,
      animFrame === 0 ? 'happy' : 'idle1',
      existingPlayer.palmSigil
    );
    return (
      <View style={styles.fullRoot}>
        <LcdHeader left="SYNC OK" right={existingPlayer.name} />

        <View style={styles.choiceBody}>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.battle} gap={0.5} />

          <View style={styles.syncCard}>
            <Text style={styles.syncMain}>
              ♥ {existingPlayer.bio.bpm} → {bio.bpm}
            </Text>
            <Text style={styles.syncSub}>
              VIT {bio.vitality}  STB {Math.round(bio.steadiness * 100)}%
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (stage === 'SCANNING' || stage === 'MORPH') {
    return (
      <View style={styles.fullRoot}>
        <LcdHeader
          left={stage === 'MORPH' ? 'BIRTH' : 'SCAN'}
          right="..."
        />
        <View style={styles.centerContainer}>
          <LcdBox>
            <LcdMatrix grid={animatedMapGrid} pixelSize={5.4} gap={0.5} showGhostGrid />
          </LcdBox>
        </View>
      </View>
    );
  }

  if (stage === 'HAND_MATCH' && handMatches.length > 0) {
    const picked = handMatches[matchIdx] ?? handMatches[0];
    const mate = picked.character;
    const sprite = buildCharacterSprite(
      mate.genes,
      animFrame === 0 ? 'happy' : 'idle1',
      mate.palmSigil
    );
    return (
      <View style={styles.fullRoot}>
        <LcdHeader
          left="HAND MATCH"
          right={`${picked.matchPct}%`}
        />

        <View style={styles.choiceBody}>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.battle} gap={0.5} />

          <View style={styles.syncCard}>
            <Text style={styles.syncMain}>{mate.name}</Text>
            <Text style={styles.syncSub}>
              LV.{mate.level}  ☆{mate.wins}  {mate.code}
            </Text>
          </View>

          <View style={styles.matchBtnRow}>
            <LcdActionButton
              label="▶ LOGIN"
              inverted
              onPress={handleLoginMatched}
              style={styles.matchLoginBtn}
            />
            <LcdActionButton
              label="+ NEW"
              onPress={handleSkipMatchToNew}
            />
          </View>
        </View>

        {handMatches.length > 1 ? (
          <LcdFooter>{`${matchIdx + 1}/${handMatches.length}  ◀ NEXT`}</LcdFooter>
        ) : null}
      </View>
    );
  }

  if (stage === 'CHECK_MAP' && features && bio) {
    return (
      <View style={styles.fullRoot}>
        <LcdHeader
          left="PALM"
          right={`♥${bio.bpm} ${QUALITY_TEXT[features.qualityHint]}`}
        />

        <View style={styles.checkBody}>
          <LcdBox>
            <LcdMatrix
              grid={features.palmPreview}
              pixelSize={5.2}
              gap={0.45}
              showGhostGrid
            />
          </LcdBox>
        </View>

        <LcdFooter>
          <View style={styles.sensRow}>
            {([-1, 0, 1] as Sensitivity[]).map((s) => (
              <LcdChip
                key={s}
                label={s === -1 ? '-' : s === 0 ? 'AUTO' : '+'}
                active={s === sensitivity}
                onPress={() => handleSetSensitivity(s)}
              />
            ))}
          </View>
        </LcdFooter>
      </View>
    );
  }

  if (stage === 'REVEAL' && activeEntity && activeStats && bio) {
    const sprite = buildCharacterSprite(
      activeEntity.genes,
      animFrame === 0 ? 'happy' : 'idle1',
      activeEntity.palmSigil
    );
    return (
      <Pressable style={styles.fullRoot} onPress={Keyboard.dismiss}>
        <LcdHeader
          left={mode === 'rival' ? 'RIVAL' : mode === 'friend' ? 'FRIEND' : 'NAME'}
          right={activeEntity.archetype}
        />

        <View style={styles.revealBody}>
          <View style={styles.revealCenter}>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.hero} gap={0.6} />
            <TextInput
              ref={nameInputRef}
              style={[styles.nameBox, namePromptErr && styles.nameBoxErr]}
              value={nameInput}
              onChangeText={(t) => {
                setNameInput(t);
                if (namePromptErr) setNamePromptErr(false);
              }}
              placeholder="NAME"
              placeholderTextColor={LCD.screenMid}
              maxLength={8}
              returnKeyType="done"
              onSubmitEditing={handleConfirm}
              selectionColor={LCD.screenInk}
            />
          </View>
        </View>
      </Pressable>
    );
  }

  if (stage === 'ERROR') {
    return (
      <View style={styles.fullRoot}>
        <LcdHeader left="SCAN" right="ERR" />
        <View style={styles.centerContainer}>
          <Text style={styles.headerTag}>{errorMsg || 'ERR'}</Text>
        </View>
      </View>
    );
  }

  if (!permission) {
    return (
      <View style={styles.fullRoot}>
        <LcdHeader left="SCAN" right="..." />
        <View style={styles.centerContainer}>
          <Text style={styles.miniText}>...</Text>
        </View>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.fullRoot}>
        <LcdHeader left="SCAN" right={mode === 'rival' ? 'RIVAL' : 'SELF'} />
        <View style={styles.centerContainer}>
          <LcdActionButton label="CAMERA ON" inverted onPress={requestPermission} />
          <LcdActionButton label="PHOTO" onPress={handlePickPhoto} />
        </View>
      </View>
    );
  }

  const isMeasuring = stage === 'MEASURING';

  return (
    <View style={styles.cameraRoot}>
      {useOpticalSensor ? (
        <RppgCameraSensor
          ref={rppgRef}
          facing={facing}
          onReady={handleOpticalReady}
          onUnavailable={handleOpticalUnavailable}
          onTrackerState={handleTrackerState}
          onTick={handleOpticalTick}
          onComplete={handleOpticalComplete}
        />
      ) : (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          onCameraReady={() => setSensorReady(true)}
        />
      )}

      <View style={styles.lcdTintOverlay} pointerEvents="none" />

      <LcdHeader
        overlay
        left={
          isMeasuring
            ? '♥ LOCK'
            : mode === 'rival'
              ? 'RIVAL'
              : mode === 'friend'
                ? 'FRIEND'
                : 'SCAN'
        }
        right={
          <View style={styles.camTopRight}>
            <Text style={styles.sensorBadge}>
              {trackerReady && handDetected ? '●' : '○'}
            </Text>
            {!isMeasuring ? (
              <Pressable
                onPress={() => {
                  if (useOpticalSensor) setSensorReady(false);
                  setFacing((f) => (f === 'front' ? 'back' : 'front'));
                }}
                hitSlop={8}
              >
                <Text style={styles.camFlipTag}>
                  {facing === 'front' ? 'IN' : 'OUT'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
      />

      <Pressable
        style={styles.reticleWrap}
        onPress={isMeasuring ? undefined : handleStartMeasure}
      >
        <Svg width={186} height={186} viewBox="0 0 204 204">
          <Rect x={4} y={4} width={22} height={4} fill={LCD.screenInk} />
          <Rect x={4} y={4} width={4} height={22} fill={LCD.screenInk} />

          <Rect x={178} y={4} width={22} height={4} fill={LCD.screenInk} />
          <Rect x={196} y={4} width={4} height={22} fill={LCD.screenInk} />

          <Rect x={4} y={196} width={22} height={4} fill={LCD.screenInk} />
          <Rect x={4} y={178} width={4} height={22} fill={LCD.screenInk} />

          <Rect x={178} y={196} width={22} height={4} fill={LCD.screenInk} />
          <Rect x={196} y={178} width={4} height={22} fill={LCD.screenInk} />

          <Path
            d="M75 168 L71 122 L50 95 C46 89 52 81 58 86 L73 102 L71 50 C71 43 81 43 81 50 L85 91 L92 40 C92 33 103 33 103 40 L105 89 L114 44 C115 37 125 38 124 45 L120 94 L132 60 C134 54 143 57 141 64 L129 118 L125 168 Z"
            fill="none"
            stroke={LCD.screenInk}
            strokeWidth={2.5}
            strokeDasharray={isMeasuring ? undefined : '6 5'}
          />
        </Svg>
      </Pressable>

      {isMeasuring ? (
        <View style={styles.camScopeBar} pointerEvents="none">
          <PulseScope values={liveWave} width={216} height={28} rows={7} />
          <LcdBar
            label="♥"
            value={Math.round(measureProgress * 100)}
            max={100}
            segments={12}
            height={7}
          />
        </View>
      ) : (
        <View style={styles.camBottomSpacer} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  fullRoot: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: LCD.screenBg,
  },
  choiceBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: LCD_SPACE.lg,
    paddingVertical: LCD_SPACE.md,
  },
  choiceList: {
    width: '100%',
    gap: LCD_SPACE.sm,
  },
  choiceBtn: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  choiceBtnActive: {
    backgroundColor: LCD.screenInk,
  },
  choiceTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: LCD.screenInk,
  },
  choiceSub: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  choiceInv: {
    color: LCD.screenBg,
  },
  choiceInvSub: {
    color: LCD.screenGhost,
  },
  syncCard: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.lg,
    paddingVertical: LCD_SPACE.sm,
    alignItems: 'center',
    gap: 4,
    width: '100%',
  },
  matchBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: LCD_SPACE.sm,
    width: '100%',
  },
  matchLoginBtn: {
    flex: 1,
  },
  syncMain: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  syncSub: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenMid,
  },
  cameraRoot: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: LCD.screenBg,
  },
  camBottomSpacer: {
    height: 16,
  },
  lcdTintOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: LCD.screenTint,
  },
  camTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  sensorBadge: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  camFlipTag: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenInk,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  reticleWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  camScopeBar: {
    alignItems: 'center',
    paddingVertical: LCD_SPACE.xs,
    paddingHorizontal: LCD_SPACE.md,
    gap: LCD_SPACE.xs,
    backgroundColor: LCD.screenOverlay,
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: LCD_SPACE.lg,
    gap: LCD_SPACE.md,
  },
  checkBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: LCD_SPACE.md,
    gap: LCD_SPACE.sm,
  },
  bioStrip: {
    flexDirection: 'row',
    gap: 6,
  },
  warnText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  sensRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sensLabel: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenMid,
    marginRight: 2,
  },
  headerTag: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  miniText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  revealBody: {
    flex: 1,
    justifyContent: 'space-between',
    padding: LCD_SPACE.md,
  },
  revealCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  nameBox: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: 5,
    minWidth: 168,
    textAlign: 'center',
  },
  nameBoxErr: {
    backgroundColor: LCD.screenGhost,
  },
  traitLine: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingTop: LCD_SPACE.sm,
  },
  statChip: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  statVal: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
});
