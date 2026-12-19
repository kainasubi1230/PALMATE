import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
  const [bubble, setBubble] = useState<string | null>(null);
  const [happyLock, setHappyLock] = useState(false);

  // GYRO tilt-slide sandbox mode
  const [gyroOn, setGyroOn] = useState(false);
  const [slidePos, setSlidePos] = useState({ x: 0, y: 0, rot: 0 });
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

  // Heartbeat idle & autonomous walk (wander paused while GYRO is ON)
  useEffect(() => {
    const motion = character.motionStyle;
    const bpm = character.bio?.bpm ?? 72;
    const halfBeatMs = Math.max(240, Math.min(680, Math.round(30000 / bpm)));

    const tick = setInterval(() => {
      setBeatPulse((b) => !b);
      if (happyLockRef.current) return;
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
    }, halfBeatMs);

    if (gyroOn) {
      return () => clearInterval(tick);
    }

    const wander = setInterval(() => {
      if (happyLockRef.current) return;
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
        const syms =
          motion === 'QUIRK'
            ? ['?', '!', '♪', '…']
            : motion === 'BOUNCE'
              ? ['♪', '!', '★']
              : motion === 'FLOAT'
                ? ['…', '•', '♪']
                : ['•', '!', '♪'];
        setBubble(syms[Math.floor(Math.random() * syms.length)]);
        setTimeout(() => setBubble(null), 1100);
      }
    }, motion === 'BOUNCE' ? 1900 : 2400);

    return () => {
      clearInterval(tick);
      clearInterval(wander);
    };
  }, [character.bio?.bpm, character.motionStyle, gyroOn]);

  // GYRO tilt-slide gravity physics loop
  useEffect(() => {
    if (!gyroOn) return;
    let mounted = true;
    Accelerometer.setUpdateInterval(33);

    const sub = Accelerometer.addListener(({ x, y }) => {
      if (!mounted) return;
      const p = physRef.current;

      // Auto-calibrate resting pitch angle on first sample
      if (p.baseY === null) {
        p.baseY = clamp(y, -0.82, -0.15);
      }

      const rawTx = x;
      const rawTy = -(y - p.baseY); // tilt bottom down -> +y (down), top down -> -y (up)
      const tx = Math.abs(rawTx) < 0.07 ? 0 : rawTx;
      const ty = Math.abs(rawTy) < 0.07 ? 0 : rawTy;

      // Slippery "ずるずる" sliding friction & gentle acceleration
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
          setBubble('!');
          setTimeout(() => {
            if (!mounted) return;
            setBubble((cur) => (cur === '!' ? null : cur));
          }, 320);
        }
        playSfx('pulse');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      const rot = clamp(p.vx * 2.2, -18, 18);
      setSlidePos({ x: p.x, y: p.y, rot });
    });

    return () => {
      mounted = false;
      sub.remove();
    };
  }, [gyroOn]);

  const triggerPet = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    playSfx('pet');
    setHappyLock(true);
    setPose('happy');
    setBubble('♥');
    onPet();
    setTimeout(() => {
      setHappyLock(false);
      setPose('idle1');
      setBubble(null);
    }, 900);
  }, [onPet]);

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

  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);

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
        style={styles.stage}
        onPress={triggerPet}
        onLayout={handleStageLayout}
      >
        {!gyroOn ? (
          <View style={styles.bubbleSlot}>
            {bubble ? <Text style={styles.bubbleText}>{bubble}</Text> : null}
          </View>
        ) : null}

        <View
          style={[
            styles.spriteHolder,
            gyroOn
              ? {
                  transform: [
                    { translateX: slidePos.x },
                    { translateY: slidePos.y },
                    { rotate: `${slidePos.rot}deg` },
                  ],
                }
              : {
                  transform: [
                    { translateX: walkOffset * 26 },
                    { translateY: bobY },
                  ],
                },
          ]}
        >
          {gyroOn && bubble ? (
            <Text style={styles.gyroBubble}>{bubble}</Text>
          ) : null}
          <LcdMatrix
            grid={sprite}
            pixelSize={gyroOn ? GYRO_SPRITE_PX : SPRITE_PX.hero}
            gap={gyroOn ? 0.5 : 0.7}
            flipX={facingLeft}
          />
        </View>

        {!gyroOn ? <View style={styles.groundLine} /> : null}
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
  bubbleSlot: {
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bubbleText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  gyroBubble: {
    position: 'absolute',
    top: -18,
    alignSelf: 'center',
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  spriteHolder: {
    paddingVertical: LCD_SPACE.sm,
    alignItems: 'center',
  },
  groundLine: {
    width: '72%',
    height: 2,
    backgroundColor: LCD.screenMid,
    marginTop: LCD_SPACE.md,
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
