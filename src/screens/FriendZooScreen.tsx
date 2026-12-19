import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LcdMatrix } from '../components/LcdMatrix';
import { LcdActionButton, LcdFooter, LcdHeader } from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import { playSfx } from '../engine/soundEngine';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
} from '../theme/lcd';
import type { RivalRecord } from '../types/palmate';

interface FriendZooScreenProps {
  friends: RivalRecord[];
  onScanFriend: () => void;
  onBattleFriend: (friend: RivalRecord) => void;
  onBack: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

const PAGE_SIZE = 6;

export const FriendZooScreen: React.FC<FriendZooScreenProps> = ({
  friends,
  onScanFriend,
  onBattleFriend,
  onBack,
  onControlsChange,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [tick, setTick] = useState(0);
  const [showPalm, setShowPalm] = useState(false);

  // Keep selectedIdx within bounds if friends list changes
  const safeIdx = friends.length > 0 ? Math.min(selectedIdx, friends.length - 1) : 0;
  const selected = friends[safeIdx] ?? null;

  // Live animation heartbeat for all creatures inside the zoo pen
  useEffect(() => {
    const id = setInterval(() => {
      setTick((t) => (t + 1) % 24);
    }, 320);
    return () => clearInterval(id);
  }, []);

  const cycleNext = useCallback(() => {
    if (friends.length <= 1) return;
    playSfx('btn');
    setSelectedIdx((i) => (i + 1) % friends.length);
    setShowPalm(false);
  }, [friends.length]);

  useEffect(() => {
    onControlsChange({
      leftLabel: friends.length > 1 ? 'NEXT' : '',
      centerLabel: '+ SCAN',
      rightLabel: 'BACK',
      onLeft: friends.length > 1 ? cycleNext : undefined,
      onCenter: onScanFriend,
      onRight: onBack,
    });
  }, [cycleNext, friends.length, onBack, onControlsChange, onScanFriend]);

  const page = Math.floor(safeIdx / PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(friends.length / PAGE_SIZE));
  const pageFriends = useMemo(
    () => friends.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    [friends, page]
  );

  return (
    <View style={styles.root}>
      <LcdHeader
        left="FRIEND ZOO"
        right={`×${friends.length}${totalPages > 1 ? ` ${page + 1}/${totalPages}` : ''}`}
      />

      {friends.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>NO FRIENDS</Text>
          <Text style={styles.emptySub}>SCAN A FRIEND&apos;S HAND</Text>
          <LcdActionButton
            label="▶ + FRIEND SCAN"
            inverted
            onPress={onScanFriend}
            style={styles.emptyBtn}
          />
        </View>
      ) : (
        <View style={styles.body}>
          {/* Live Animated Zoo Pen (up to 6 moving pixel creatures per page) */}
          <View style={styles.pen}>
            {pageFriends.map((fr, localIdx) => {
              const globalIdx = page * PAGE_SIZE + localIdx;
              const isSelected = globalIdx === safeIdx;
              // Each creature bobs on its own offset phase based on its BPM
              const phase = (tick + localIdx * 3) % 4;
              const pose = isSelected
                ? phase % 2 === 0
                  ? 'happy'
                  : 'idle1'
                : phase < 2
                  ? 'idle1'
                  : 'idle2';
              const bobY =
                fr.motionStyle === 'FLOAT'
                  ? phase % 2 === 0
                    ? -2
                    : 1
                  : phase === 1
                    ? -2
                    : 0;
              const sprite = buildCharacterSprite(fr.genes, pose, fr.palmSigil);

              return (
                <Pressable
                  key={fr.id}
                  style={[styles.penCell, isSelected && styles.penCellSelected]}
                  onPress={() => {
                    playSfx('btn');
                    setSelectedIdx(globalIdx);
                    setShowPalm(false);
                  }}
                >
                  <View style={{ transform: [{ translateY: bobY }] }}>
                    <LcdMatrix grid={sprite} pixelSize={2.2} gap={0.25} />
                  </View>
                  <Text
                    style={[styles.cellName, isSelected && styles.cellNameSelected]}
                    numberOfLines={1}
                  >
                    {fr.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Selected Friend Inspection Card */}
          {selected ? (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.cardTitleGroup}>
                  <Text style={styles.cardName} numberOfLines={1}>
                    {selected.name}
                  </Text>
                  <Text style={styles.cardMeta}>
                    {selected.archetype}  ♥{selected.bio.bpm}
                  </Text>
                </View>

                <View style={styles.cardActions}>
                  {selected.palmPreview ? (
                    <Pressable
                      style={[styles.miniBtn, showPalm && styles.miniBtnActive]}
                      onPress={() => {
                        playSfx('btn');
                        setShowPalm((v) => !v);
                      }}
                    >
                      <Text style={[styles.miniBtnTxt, showPalm && styles.miniBtnTxtInv]}>
                        PALM
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    style={[styles.miniBtn, styles.miniBtnActive]}
                    onPress={() => {
                      playSfx('confirm');
                      onBattleFriend(selected);
                    }}
                  >
                    <Text style={[styles.miniBtnTxt, styles.miniBtnTxtInv]}>VS</Text>
                  </Pressable>
                </View>
              </View>

              {showPalm && selected.palmPreview ? (
                <View style={styles.palmRow}>
                  <LcdMatrix
                    grid={selected.palmPreview}
                    pixelSize={2.1}
                    gap={0.2}
                    showGhostGrid
                  />
                  <View style={styles.palmInfo}>
                    <Text style={styles.statText}>
                      HP {selected.stats.hp}  ATK {selected.stats.atk}
                    </Text>
                    <Text style={styles.statText}>
                      SPD {selected.stats.spd}  DEF {selected.stats.def}
                    </Text>
                    <Text style={styles.codeText}>{selected.code}</Text>
                  </View>
                </View>
              ) : (
                <View style={styles.statRow}>
                  <Text style={styles.statText}>HP {selected.stats.hp}</Text>
                  <Text style={styles.statText}>ATK {selected.stats.atk}</Text>
                  <Text style={styles.statText}>SPD {selected.stats.spd}</Text>
                  <Text style={styles.statText}>DEF {selected.stats.def}</Text>
                </View>
              )}
            </View>
          ) : null}
        </View>
      )}

      <LcdFooter>
        {friends.length > 0 ? `+ SCAN  /  TAP TO INSPECT` : `FRIEND COLLECTION`}
      </LcdFooter>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: LCD.screenBg,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: LCD_SPACE.md,
    paddingHorizontal: LCD_SPACE.lg,
  },
  emptyTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
  },
  emptySub: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenMid,
  },
  emptyBtn: {
    minWidth: 170,
    paddingVertical: 10,
  },
  body: {
    flex: 1,
    paddingHorizontal: LCD_SPACE.sm,
    paddingVertical: LCD_SPACE.xs,
    justifyContent: 'space-between',
    gap: LCD_SPACE.xs,
  },
  pen: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'center',
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    padding: 4,
    gap: 4,
  },
  penCell: {
    width: '31%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 2,
  },
  penCellSelected: {
    borderColor: LCD.screenInk,
    backgroundColor: LCD.screenGhost,
  },
  cellName: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    color: LCD.screenMid,
    letterSpacing: 0.4,
  },
  cellNameSelected: {
    color: LCD.screenInk,
  },
  card: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.sm,
    paddingVertical: 6,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cardTitleGroup: {
    flex: 1,
    gap: 1,
  },
  cardName: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
    letterSpacing: 1,
  },
  cardMeta: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  miniBtn: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  miniBtnActive: {
    backgroundColor: LCD.screenInk,
  },
  miniBtnTxt: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
    letterSpacing: 0.8,
  },
  miniBtnTxtInv: {
    color: LCD.screenBg,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  statText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  palmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.md,
    paddingTop: 2,
  },
  palmInfo: {
    flex: 1,
    gap: 3,
  },
  codeText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
    letterSpacing: 1,
  },
});
