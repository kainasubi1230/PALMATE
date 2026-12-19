import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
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

  useEffect(() => {
    const motion = character.motionStyle;
    const bpm = character.bio?.bpm ?? 72;
    const halfBeatMs = Math.max(240, Math.min(680, Math.round(30000 / bpm)));

    const tick = setInterval(() => {
      setBeatPulse((b) => !b);
      if (happyLock) return;
      setPose((p) => {
        const next = p === 'idle1' ? 'idle2' : 'idle1';
        if (motion === 'BOUNCE') setBobY(next === 'idle2' ? -6 : 0);
        else if (motion === 'FLOAT') setBobY(next === 'idle2' ? -5 : -1);
        else setBobY(0);
        return next;
      });
    }, halfBeatMs);

    const wander = setInterval(() => {
      if (happyLock) return;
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
  }, [character.bio?.bpm, character.motionStyle, happyLock]);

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
          <View style={styles.statusRight}>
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
            <Text style={styles.winText}>W{character.wins}</Text>
          </View>
        }
      />

      <Pressable style={styles.stage} onPress={triggerPet}>
        <View style={styles.bubbleSlot}>
          {bubble ? <Text style={styles.bubbleText}>{bubble}</Text> : null}
        </View>

        <View
          style={[
            styles.spriteHolder,
            { transform: [{ translateX: walkOffset * 26 }, { translateY: bobY }] },
          ]}
        >
          <LcdMatrix
            grid={sprite}
            pixelSize={SPRITE_PX.hero}
            gap={0.7}
            flipX={facingLeft}
          />
        </View>

        <View style={styles.groundRow}>
          {Array.from({ length: 22 }).map((_, i) => (
            <View
              key={i}
              style={[styles.groundDot, i % 3 === 0 && styles.groundDotDark]}
            />
          ))}
        </View>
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
  statusRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  heartsRow: {
    flexDirection: 'row',
    gap: 3,
  },
  winText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: LCD_SPACE.md,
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
  spriteHolder: {
    paddingVertical: LCD_SPACE.sm,
  },
  groundRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: LCD_SPACE.md,
  },
  groundDot: {
    width: 4,
    height: 2,
    backgroundColor: LCD.screenGhost,
  },
  groundDotDark: {
    backgroundColor: LCD.screenMid,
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
