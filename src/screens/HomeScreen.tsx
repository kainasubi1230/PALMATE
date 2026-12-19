import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import { LcdMatrix } from '../components/LcdMatrix';
import { LcdHeader } from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { buildCharacterSprite, LCD_ICONS } from '../engine/spriteRenderer';
import { playSfx } from '../engine/soundEngine';
import {
  LCD,
  LCD_BORDER,
  LCD_LAYOUT,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type { AppScreen, PalmateCharacter, SpritePose } from '../types/palmate';

interface HomeScreenProps {
  character: PalmateCharacter;
  onNavigate: (screen: AppScreen) => void;
  onPet: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

type DockAction = 'PLAY' | 'VS' | 'HOME' | 'DATA' | 'SCAN';
type SleepState = 'AWAKE' | 'SLEEPING' | 'WAKING';
type FxIcon = 'heart' | 'star' | 'note' | 'bang' | 'question' | 'dizzy1' | 'dizzy2' | 'dots';

interface DroppedTrinket {
  id: number;
  icon: 'star' | 'heart' | 'trophy';
  offsetX: number;
}

const DOCK_ITEMS: Array<{
  id: DockAction;
  label: string;
  icon: keyof typeof LCD_ICONS;
}> = [
  { id: 'PLAY', label: 'PLAY', icon: 'game' },
  { id: 'VS', label: 'VS', icon: 'sword' },
  { id: 'HOME', label: 'HOME', icon: 'home' },
  { id: 'DATA', label: 'DATA', icon: 'info' },
  { id: 'SCAN', label: 'SCAN', icon: 'hand' },
];

const HOME_DOCK_INDEX = 2;
const GYRO_SPRITE_PX = 4.6;
const GYRO_SPRITE_HALF = (24 * (GYRO_SPRITE_PX + 0.5)) / 2;
const TRINKET_POOL: Array<DroppedTrinket['icon']> = ['star', 'heart', 'trophy'];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  character,
  onNavigate,
  onPet,
  onControlsChange,
}) => {
  const [selectedDock, setSelectedDock] = useState(HOME_DOCK_INDEX);
  const [pose, setPose] = useState<SpritePose>('idle1');
  const [beatPulse, setBeatPulse] = useState(false);
  const [walkOffset, setWalkOffset] = useState(0);
  const [bobY, setBobY] = useState(0);
  const [facingLeft, setFacingLeft] = useState(false);
  const [bubble, setBubble] = useState<FxIcon | null>(null);
  const [happyLock, setHappyLock] = useState(false);

  // GYRO tilt-slide sandbox mode
  const [gyroOn, setGyroOn] = useState(false);
  const [slidePos, setSlidePos] = useState({ x: 0, y: 0, rot: 0 });

  // Face-down SLEEP mode (dark inverted screen + slow Zzz + groggy wake-up)
  const [sleepState, setSleepState] = useState<SleepState>('AWAKE');
  const [zzzPhase, setZzzPhase] = useState(0);

  // SHAKE dizzy reaction + dropped pixel trinkets
  const [shiverX, setShiverX] = useState(0);
  const [trinkets, setTrinkets] = useState<DroppedTrinket[]>([]);

  const stageSizeRef = useRef({ w: 260, h: 280 });
  const physRef = useRef({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    baseY: null as number | null,
    lastBonkAt: 0,
    bonkLockUntil: 0,
  });
  const happyLockRef = useRef(false);
  happyLockRef.current = happyLock;
  const sleepRef = useRef<SleepState>('AWAKE');
  sleepRef.current = sleepState;
  const faceDownTicksRef = useRef(0);
  const seenAwakeRef = useRef(false);
  const wakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeLockUntilRef = useRef(0);
  const nextTrinketIdRef = useRef(1);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      if (wakeTimerRef.current) clearTimeout(wakeTimerRef.current);
      for (const t of timersRef.current) clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  const handleStageLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      stageSizeRef.current = { w: width, h: height };
    }
  }, []);

  const toggleGyro = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setGyroOn((prev) => {
      const next = !prev;
      playSfx(next ? 'confirm' : 'back');
      physRef.current = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        baseY: null,
        lastBonkAt: 0,
        bonkLockUntil: 0,
      };
      setSlidePos({ x: 0, y: 0, rot: 0 });
      setPose('idle1');
      setBubble(null);
      return next;
    });
  }, []);

  const triggerShakeReaction = useCallback(() => {
    const now = Date.now();
    if (now < shakeLockUntilRef.current || sleepRef.current === 'SLEEPING') return;
    shakeLockUntilRef.current = now + 1100;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    playSfx('miss');
    setPose('hit');
    setBubble('dizzy1');

    // Quick retro shiver keyframes + alternating spinning pixel stars
    const offsets = [-8, 8, -6, 6, -3, 3, 0];
    offsets.forEach((dx, idx) => {
      scheduleTimer(() => {
        setShiverX(dx);
        setBubble(idx % 2 === 0 ? 'dizzy1' : 'dizzy2');
      }, idx * 65);
    });

    // Drop a cute pixel trinket onto the stage!
    scheduleTimer(() => {
      playSfx('coin');
      const icon = TRINKET_POOL[Math.floor(Math.random() * TRINKET_POOL.length)];
      const offsetX = Math.round((Math.random() - 0.5) * 140);
      const id = nextTrinketIdRef.current++;
      setTrinkets((prev) => [...prev.slice(-2), { id, icon, offsetX }]);
      scheduleTimer(() => {
        setTrinkets((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    }, 220);

    scheduleTimer(() => {
      if (!happyLockRef.current && sleepRef.current === 'AWAKE') {
        setPose('idle1');
        setBubble((cur) => (cur === 'dizzy1' || cur === 'dizzy2' ? null : cur));
      }
    }, 780);
  }, [scheduleTimer]);

  const collectTrinket = useCallback(
    (id: number) => {
      setTrinkets((prev) => prev.filter((item) => item.id !== id));
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      playSfx('pet');
      setHappyLock(true);
      setPose('happy');
      setBubble('heart');
      onPet();
      scheduleTimer(() => {
        setHappyLock(false);
        if (sleepRef.current === 'AWAKE') {
          setPose('idle1');
          setBubble(null);
        }
      }, 800);
    },
    [onPet, scheduleTimer]
  );

  // Heartbeat idle, slow Zzz sleep breath, and autonomous walk
  useEffect(() => {
    const motion = character.motionStyle;
    const bpm = character.bio?.bpm ?? 72;
    const baseHalfBeat = Math.max(240, Math.min(680, Math.round(30000 / bpm)));
    const tickMs = sleepState === 'SLEEPING' ? Math.round(baseHalfBeat * 1.6) : baseHalfBeat;

    const tick = setInterval(() => {
      setBeatPulse((b) => !b);
      if (sleepRef.current === 'SLEEPING') {
        setZzzPhase((z) => (z + 1) % 3);
        setPose((p) => (p === 'idle1' ? 'idle2' : 'idle1'));
        return;
      }
      if (happyLockRef.current || sleepRef.current === 'WAKING') return;
      if (Date.now() < shakeLockUntilRef.current) return;
      if (gyroOn && Date.now() < physRef.current.bonkLockUntil) return;

      setPose((p) => {
        const next = p === 'idle1' ? 'idle2' : 'idle1';
        if (!gyroOn) {
          if (motion === 'BOUNCE') setBobY(next === 'idle2' ? -6 : 0);
          else if (motion === 'FLOAT') setBobY(next === 'idle2' ? -5 : -1);
          else setBobY(0);
        }
        return next;
      });
    }, tickMs);

    if (gyroOn || sleepState !== 'AWAKE') {
      return () => clearInterval(tick);
    }

    const wander = setInterval(() => {
      if (
        happyLockRef.current ||
        sleepRef.current !== 'AWAKE' ||
        Date.now() < shakeLockUntilRef.current
      ) {
        return;
      }
      if (motion === 'QUIRK' && Math.random() < 0.45) {
        setFacingLeft((f) => !f);
      } else {
        setWalkOffset((prev) => {
          const dir = Math.random() < 0.5 ? -1 : 1;
          const next = Math.max(-1, Math.min(1, prev + dir));
          if (next !== prev) setFacingLeft(next < prev);
          return next;
        });
      }
      if (Math.random() < 0.3) {
        const syms: FxIcon[] =
          motion === 'QUIRK'
            ? ['question', 'bang', 'note', 'dots']
            : motion === 'BOUNCE'
              ? ['note', 'bang', 'star']
              : motion === 'FLOAT'
                ? ['dots', 'note', 'star']
                : ['dots', 'bang', 'note'];
        setBubble(syms[Math.floor(Math.random() * syms.length)]);
        scheduleTimer(() => setBubble(null), 1100);
      }
    }, motion === 'BOUNCE' ? 1900 : 2400);

    return () => {
      clearInterval(tick);
      clearInterval(wander);
    };
  }, [character.bio?.bpm, character.motionStyle, gyroOn, scheduleTimer, sleepState]);

  // Unified Accelerometer sensor: GYRO slide + Face-Down SLEEP + SHAKE drop
  useEffect(() => {
    let mounted = true;
    const intervalMs = gyroOn ? 33 : 90;
    const faceDownNeeded = gyroOn ? 12 : 5; // ~400-450ms continuous face-down
    // Android TYPE_ACCELEROMETER reports proper acceleration (+g face-up),
    // opposite of iOS CMAccelerometerData (-g face-up). Normalize to iOS frame.
    const axisSign = Platform.OS === 'android' ? -1 : 1;
    let sub: { remove: () => void } | null = null;

    try {
      Accelerometer.setUpdateInterval(intervalMs);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        if (!mounted) return;
        const ax = x * axisSign;
        const ay = y * axisSign;
        const az = z * axisSign;

        // 1. Face-down SLEEP detector (normalized: screen downward -> az > +0.78)
        if (az > 0.78) {
          if (!seenAwakeRef.current) return;
          faceDownTicksRef.current += 1;
          if (wakeTimerRef.current) {
            clearTimeout(wakeTimerRef.current);
            wakeTimerRef.current = null;
          }
          if (faceDownTicksRef.current >= faceDownNeeded && sleepRef.current !== 'SLEEPING') {
            sleepRef.current = 'SLEEPING';
            setSleepState('SLEEPING');
            setBubble(null);
            playSfx('pulse');
          }
          return;
        }

        seenAwakeRef.current = true;
        faceDownTicksRef.current = 0;

        // Linger in dark sleep for 650ms as phone is lifted so user sees Zzz, then wake groggily!
        if (sleepRef.current === 'SLEEPING' && az < 0.45 && !wakeTimerRef.current) {
          wakeTimerRef.current = setTimeout(() => {
            wakeTimerRef.current = null;
            if (!mounted || sleepRef.current !== 'SLEEPING') return;
            sleepRef.current = 'WAKING';
            setSleepState('WAKING');
            setPose('idle2');
            setBubble('question');
            playSfx('btn');
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            scheduleTimer(() => {
              if (!mounted) return;
              sleepRef.current = 'AWAKE';
              setSleepState('AWAKE');
              setPose('idle1');
              setBubble((cur) => (cur === 'question' ? null : cur));
            }, 900);
          }, 650);
          return;
        }

        if (sleepRef.current === 'SLEEPING') return;

        // 2. SHAKE detector (brisk acceleration spike)
        const mag = Math.hypot(ax, ay, az);
        if (mag > 2.15) {
          triggerShakeReaction();
        }

        // 3. GYRO tilt-slide physics (only while GYRO ON)
        if (!gyroOn) return;

        const p = physRef.current;
        if (p.baseY === null) {
          p.baseY = clamp(ay, -0.82, -0.15);
        }

        const rawTx = ax;
        const rawTy = -(ay - p.baseY);
      const tx = Math.abs(rawTx) < 0.07 ? 0 : rawTx;
      const ty = Math.abs(rawTy) < 0.07 ? 0 : rawTy;

      p.vx = clamp(p.vx * 0.9 + tx * 2.15, -14, 14);
      p.vy = clamp(p.vy * 0.9 + ty * 2.15, -14, 14);

      p.x += p.vx;
      p.y += p.vy;

      const maxX = Math.max(24, stageSizeRef.current.w / 2 - GYRO_SPRITE_HALF - 4);
      const maxY = Math.max(24, stageSizeRef.current.h / 2 - GYRO_SPRITE_HALF - 4);

      let bonked = false;
      const hitSpeed = Math.max(Math.abs(p.vx), Math.abs(p.vy));

      if (p.x > maxX) {
        p.x = maxX;
        if (p.vx > 2.2) bonked = true;
        p.vx = -p.vx * 0.36;
      } else if (p.x < -maxX) {
        p.x = -maxX;
        if (p.vx < -2.2) bonked = true;
        p.vx = -p.vx * 0.36;
      }

      if (p.y > maxY) {
        p.y = maxY;
        if (p.vy > 2.2) bonked = true;
        p.vy = -p.vy * 0.36;
      } else if (p.y < -maxY) {
        p.y = -maxY;
        if (p.vy < -2.2) bonked = true;
        p.vy = -p.vy * 0.36;
      }

      if (p.vx < -0.55) setFacingLeft(true);
      else if (p.vx > 0.55) setFacingLeft(false);

      const now = Date.now();
      if (bonked && hitSpeed > 2.2 && now - p.lastBonkAt > 280) {
        p.lastBonkAt = now;
        p.bonkLockUntil = now + 240;
        if (!happyLockRef.current) {
          setPose('hit');
          setBubble('bang');
          scheduleTimer(() => {
            if (!mounted) return;
            setBubble((cur) => (cur === 'bang' ? null : cur));
          }, 320);
        }
        playSfx('pulse');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

        const rot = clamp(p.vx * 2.2, -18, 18);
        setSlidePos({ x: p.x, y: p.y, rot });
      });
    } catch {
      // Accelerometer unavailable on this device
    }

    return () => {
      mounted = false;
      sub?.remove();
    };
  }, [gyroOn, scheduleTimer, triggerShakeReaction]);

  const triggerPet = useCallback(() => {
    if (sleepRef.current === 'SLEEPING') {
      // Gentle tap wakes the sleeping mate immediately
      sleepRef.current = 'AWAKE';
      setSleepState('AWAKE');
      setBubble('question');
      playSfx('btn');
      scheduleTimer(() => setBubble((cur) => (cur === 'question' ? null : cur)), 700);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    playSfx('pet');
    setHappyLock(true);
    setPose('happy');
    setBubble('heart');
    onPet();
    scheduleTimer(() => {
      setHappyLock(false);
      setPose('idle1');
      setBubble(null);
    }, 900);
  }, [onPet, scheduleTimer]);

  const activateDock = useCallback(
    (action: DockAction) => {
      if (action === 'HOME') {
        setSelectedDock(HOME_DOCK_INDEX);
        triggerPet();
      } else if (action === 'PLAY') {
        onNavigate('MINIGAME_MENU');
      } else if (action === 'VS') {
        onNavigate('VS_MENU');
      } else if (action === 'DATA') {
        onNavigate('INFO');
      } else {
        onNavigate('SCAN_SELF');
      }
    },
    [onNavigate, triggerPet]
  );

  const moveLeft = useCallback(() => {
    setSelectedDock((i) => (i + DOCK_ITEMS.length - 1) % DOCK_ITEMS.length);
  }, []);

  const moveRight = useCallback(() => {
    setSelectedDock((i) => (i + 1) % DOCK_ITEMS.length);
  }, []);

  const openSelected = useCallback(() => {
    activateDock(DOCK_ITEMS[selectedDock].id);
  }, [activateDock, selectedDock]);

  useEffect(() => {
    const activeItem = DOCK_ITEMS[selectedDock];
    onControlsChange({
      leftLabel: '◀',
      centerLabel: activeItem.id === 'HOME' ? 'PET' : activeItem.label,
      rightLabel: '▶',
      onLeft: moveLeft,
      onCenter: openSelected,
      onRight: moveRight,
    });
  }, [moveLeft, moveRight, onControlsChange, openSelected, selectedDock]);

  const isSleeping = sleepState === 'SLEEPING';
  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);
  const sleepIcon = zzzPhase === 0 ? 'sleep1' : zzzPhase === 1 ? 'sleep2' : 'sleep3';

  return (
    <View style={styles.root}>
      <LcdHeader
        left={
          <View style={styles.nameRow}>
            <Text style={styles.nameText} numberOfLines={1}>
              {character.name}
            </Text>
            <Text style={styles.bpmTag}>
              {beatPulse ? '♥' : '♡'}
              {character.bio?.bpm ?? 72}
            </Text>
          </View>
        }
        right={
          <View style={styles.headerRight}>
            <Pressable
              style={[styles.gyroBtn, gyroOn && styles.gyroBtnOn]}
              onPress={toggleGyro}
              hitSlop={6}
            >
              <Text style={[styles.gyroText, gyroOn && styles.gyroTextOn]}>
                GYRO
              </Text>
            </Pressable>
            <View style={styles.heartsRow}>
              {[1, 2, 3].map((pip) => (
                <LcdMatrix
                  key={pip}
                  grid={character.mood >= pip ? LCD_ICONS.heart : LCD_ICONS.heartEmpty}
                  pixelSize={2}
                  gap={0}
                />
              ))}
            </View>
          </View>
        }
      />

      <Pressable
        style={[styles.stage, isSleeping && styles.stageNight]}
        onPress={triggerPet}
        onLayout={handleStageLayout}
      >
        {isSleeping ? (
          <View style={styles.moonSlot}>
            <LcdMatrix
              grid={LCD_ICONS.moon}
              pixelSize={2.6}
              gap={0.3}
              inkColor={LCD.screenBg}
              midColor={LCD.screenMid}
            />
          </View>
        ) : null}

        {!gyroOn || isSleeping ? (
          <View style={styles.bubbleSlot}>
            {isSleeping ? (
              <LcdMatrix
                grid={LCD_ICONS[sleepIcon]}
                pixelSize={2.8}
                gap={0.3}
                inkColor={LCD.screenBg}
                midColor={LCD.screenMid}
              />
            ) : bubble ? (
              <LcdMatrix
                grid={LCD_ICONS[bubble]}
                pixelSize={2.8}
                gap={0.3}
              />
            ) : null}
          </View>
        ) : null}

        <View
          style={[
            styles.spriteHolder,
            gyroOn && !isSleeping
              ? {
                  transform: [
                    { translateX: slidePos.x + shiverX },
                    { translateY: slidePos.y },
                    { rotate: `${slidePos.rot}deg` },
                  ],
                }
              : {
                  transform: [
                    { translateX: (isSleeping ? 0 : walkOffset * 26) + shiverX },
                    { translateY: isSleeping ? 10 : bobY },
                  ],
                },
          ]}
        >
          {gyroOn && !isSleeping && bubble ? (
            <View style={styles.gyroBubble}>
              <LcdMatrix grid={LCD_ICONS[bubble]} pixelSize={2.4} gap={0.25} />
            </View>
          ) : null}
          <LcdMatrix
            grid={sprite}
            pixelSize={gyroOn && !isSleeping ? GYRO_SPRITE_PX : SPRITE_PX.hero}
            gap={gyroOn && !isSleeping ? 0.5 : 0.7}
            flipX={facingLeft}
            inkColor={isSleeping ? LCD.screenBg : LCD.screenInk}
            midColor={isSleeping ? LCD.screenMid : LCD.screenMid}
          />
        </View>

        {/* Dropped trinkets from SHAKE */}
        {!isSleeping && trinkets.length > 0 ? (
          <View style={styles.trinketLayer} pointerEvents="box-none">
            {trinkets.map((t) => (
              <Pressable
                key={t.id}
                style={[
                  styles.trinketItem,
                  { transform: [{ translateX: t.offsetX }] },
                ]}
                onPress={() => collectTrinket(t.id)}
                hitSlop={10}
              >
                <LcdMatrix grid={LCD_ICONS[t.icon]} pixelSize={2.6} gap={0.3} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {!gyroOn || isSleeping ? (
          <View style={[styles.groundLine, isSleeping && styles.groundLineNight]} />
        ) : null}
      </Pressable>

      <View style={styles.dock}>
        {DOCK_ITEMS.map((item, idx) => {
          const active = idx === selectedDock;
          return (
            <Pressable
              key={item.id}
              style={[
                styles.dockItem,
                idx === DOCK_ITEMS.length - 1 && styles.dockItemLast,
                active && styles.dockItemActive,
              ]}
              onPress={() => {
                setSelectedDock(idx);
                if (item.id !== 'HOME') playSfx('confirm');
                activateDock(item.id);
              }}
            >
              <LcdMatrix
                grid={LCD_ICONS[item.icon]}
                pixelSize={2.1}
                gap={0.35}
                inkColor={active ? LCD.screenBg : LCD.screenInk}
                midColor={active ? LCD.screenBg : LCD.screenMid}
              />
              <Text
                style={[styles.dockLabel, active && styles.dockLabelActive]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  nameText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  bpmTag: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gyroBtn: {
    borderWidth: 1.5,
    borderColor: LCD.screenInk,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  gyroBtnOn: {
    backgroundColor: LCD.screenInk,
  },
  gyroText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: LCD.screenInk,
  },
  gyroTextOn: {
    color: LCD.screenBg,
  },
  heartsRow: {
    flexDirection: 'row',
    gap: 3,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  stageNight: {
    backgroundColor: LCD.screenInk,
  },
  moonSlot: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
  bubbleSlot: {
    height: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gyroBubble: {
    position: 'absolute',
    top: -22,
    alignSelf: 'center',
  },
  spriteHolder: {
    paddingVertical: LCD_SPACE.sm,
    alignItems: 'center',
  },
  trinketLayer: {
    position: 'absolute',
    bottom: 22,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  trinketItem: {
    position: 'absolute',
    padding: 4,
  },
  groundLine: {
    width: '72%',
    height: 2,
    backgroundColor: LCD.screenMid,
    marginTop: LCD_SPACE.md,
  },
  groundLineNight: {
    backgroundColor: LCD.screenBg,
  },
  dock: {
    height: LCD_LAYOUT.dockH,
    flexDirection: 'row',
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
  },
  dockItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRightWidth: 1,
    borderRightColor: LCD.screenMid,
  },
  dockItemLast: {
    borderRightWidth: 0,
  },
  dockItemActive: {
    backgroundColor: LCD.screenInk,
  },
  dockLabel: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    color: LCD.screenInk,
  },
  dockLabelActive: {
    color: LCD.screenBg,
  },
});
