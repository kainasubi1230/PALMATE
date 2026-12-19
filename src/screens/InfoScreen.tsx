import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { LcdMatrix } from '../components/LcdMatrix';
import {
  LcdBar,
  LcdBox,
  LcdHeader,
  LcdSegmentedTabs,
} from '../components/LcdUI';
import { PulseScope } from '../components/PulseScope';
import type { DeckControls } from '../components/HandheldShell';
import { totalStats } from '../engine/characterGenerator';
import { formatMoveSpec, getMoveById, MOVE_LIST, TYPE_MARK } from '../engine/moves';
import { expToNextLevel, MAX_LEVEL } from '../engine/progression';
import { playSfx } from '../engine/soundEngine';
import type { DbSyncState } from '../services/mateRepository';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
} from '../theme/lcd';
import type { PalmateCharacter, StatKey } from '../types/palmate';

interface InfoScreenProps {
  character: PalmateCharacter;
  dbSync?: DbSyncState;
  onRename: (name: string) => void;
  onUpdateMoves: (equippedMoves: string[]) => void;
  onSpendStatPoint: (stat: StatKey) => void;
  onBack: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

type InfoView = 'MATE' | 'PALM' | 'BIO';

export const InfoScreen: React.FC<InfoScreenProps> = ({
  character,
  dbSync = 'OFFLINE',
  onRename,
  onUpdateMoves,
  onSpendStatPoint,
  onBack,
  onControlsChange,
}) => {
  const [view, setView] = useState<InfoView>('MATE');
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(character.name);

  // Inline move picker opened directly from the 2x2 WAZA grid on the first screen
  const [pickingSlot, setPickingSlot] = useState<number | null>(null);
  const [pickerCursor, setPickerCursor] = useState(0);

  const unlocked = character.unlockedMoves ?? [];
  const equipped = character.equippedMoves ?? [];

  const tabs = useMemo<Array<{ key: InfoView; label: string }>>(() => {
    return character.palmPreview
      ? [
          { key: 'MATE', label: 'MATE' },
          { key: 'PALM', label: 'PALM' },
          { key: 'BIO', label: 'BIO' },
        ]
      : [
          { key: 'MATE', label: 'MATE' },
          { key: 'BIO', label: 'BIO' },
        ];
  }, [character.palmPreview]);

  const cycleView = useCallback(() => {
    setPickingSlot(null);
    setEditingName(false);
    setView((cur) => {
      const idx = tabs.findIndex((t) => t.key === cur);
      return tabs[(idx + 1) % tabs.length].key;
    });
  }, [tabs]);

  const commitName = useCallback(() => {
    const trimmed = draftName.trim().slice(0, 8);
    if (trimmed.length > 0) {
      onRename(trimmed);
    } else {
      setDraftName(character.name);
    }
    setEditingName(false);
  }, [character.name, draftName, onRename]);

  const openSlotPicker = useCallback(
    (slot: number) => {
      setEditingName(false);
      setPickingSlot(slot);
      const curId = equipped[slot];
      const found = curId ? unlocked.indexOf(curId) : 0;
      setPickerCursor(found >= 0 ? found : 0);
    },
    [equipped, unlocked]
  );

  const assignMoveToSlot = useCallback(
    (targetSlot: number, moveId: string) => {
      const next = [...equipped];
      const existingIdx = next.indexOf(moveId);

      if (existingIdx >= 0 && existingIdx !== targetSlot) {
        const displaced = next[targetSlot];
        next[targetSlot] = moveId;
        if (displaced) next[existingIdx] = displaced;
        else next.splice(existingIdx, 1);
      } else if (targetSlot < next.length) {
        next[targetSlot] = moveId;
      } else {
        next.push(moveId);
      }

      const unique = Array.from(new Set(next)).slice(0, 4);
      onUpdateMoves(unique);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      playSfx('confirm');
      setPickingSlot(null);
    },
    [equipped, onUpdateMoves]
  );

  useEffect(() => {
    if (pickingSlot !== null) {
      onControlsChange({
        leftLabel: 'NEXT',
        centerLabel: 'SET',
        rightLabel: 'BACK',
        onLeft: () =>
          setPickerCursor((i) => (unlocked.length > 0 ? (i + 1) % unlocked.length : 0)),
        onCenter: () => {
          const chosen = unlocked[pickerCursor];
          if (chosen) assignMoveToSlot(pickingSlot, chosen);
        },
        onRight: () => setPickingSlot(null),
      });
      return;
    }

    if (editingName) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'SAVE',
        rightLabel: 'BACK',
        onCenter: commitName,
        onRight: () => {
          setDraftName(character.name);
          setEditingName(false);
        },
      });
      return;
    }

    onControlsChange({
      leftLabel: 'TAB',
      centerLabel: view === 'MATE' ? 'WAZA' : 'NAME',
      rightLabel: 'BACK',
      onLeft: cycleView,
      onCenter:
        view === 'MATE'
          ? () => openSlotPicker(0)
          : () => {
              setView('MATE');
              setEditingName(true);
            },
      onRight: onBack,
    });
  }, [
    assignMoveToSlot,
    character.name,
    commitName,
    cycleView,
    editingName,
    onBack,
    onControlsChange,
    openSlotPicker,
    pickerCursor,
    pickingSlot,
    unlocked,
    view,
  ]);

  const stats = totalStats(character);
  const bio = character.bio;
  const sprite = useMemo(
    () => buildCharacterSprite(character.genes, 'idle1', character.palmSigil),
    [character.genes, character.palmSigil]
  );

  // Full inline Move Picker when user taps any of the 4 WAZA slots on DATA
  if (pickingSlot !== null) {
    const curSlotMoveId = equipped[pickingSlot];
    return (
      <View style={styles.root}>
        <LcdHeader
          left={`WAZA ${pickingSlot + 1}`}
          right={`★ ${unlocked.length}/${MOVE_LIST.length}`}
        />

        {/* Quick slot switcher 1..4 */}
        <View style={styles.slotTabRow}>
          {[0, 1, 2, 3].map((s) => {
            const active = s === pickingSlot;
            const m = equipped[s] ? getMoveById(equipped[s]) : null;
            return (
              <Pressable
                key={s}
                style={[styles.slotTab, active && styles.slotTabActive]}
                onPress={() => openSlotPicker(s)}
              >
                <Text
                  style={[styles.slotTabText, active && styles.inv]}
                  numberOfLines={1}
                >
                  {s + 1}:{m ? m.name.slice(0, 3) : '--'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView
          style={styles.pickerList}
          contentContainerStyle={styles.pickerListContent}
          showsVerticalScrollIndicator={false}
        >
          {unlocked.map((id, idx) => {
            const move = getMoveById(id);
            const isCurrent = id === curSlotMoveId;
            const isEquipped = equipped.includes(id);
            const active = pickerCursor === idx;
            const badge = isCurrent ? '●' : isEquipped ? '○' : ' ';
            return (
              <Pressable
                key={id}
                style={[styles.pickerRow, active && styles.pickerRowActive]}
                onPress={() => {
                  setPickerCursor(idx);
                  assignMoveToSlot(pickingSlot, id);
                }}
              >
                <View style={styles.pickerTop}>
                  <Text
                    style={[styles.pickerName, active && styles.inv]}
                    numberOfLines={1}
                  >
                    {active ? '▸' : badge} {move.name}
                  </Text>
                  <Text style={[styles.pickerMeta, active && styles.invMuted]}>
                    PP{move.pp}
                  </Text>
                </View>
                <Text
                  style={[styles.pickerDesc, active && styles.invMuted]}
                  numberOfLines={1}
                >
                  {formatMoveSpec(move, bio.bpm)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <LcdHeader left="DATA" right={`${TYPE_MARK[character.archetype]} ${character.archetype}`} />

      <View style={styles.tabWrap}>
        <LcdSegmentedTabs
          items={tabs}
          activeKey={view}
          onSelect={(next) => {
            playSfx('btn');
            setEditingName(false);
            setView(next);
          }}
        />
      </View>

      {view === 'BIO' ? (
        <View style={styles.body}>
          <LcdBox style={styles.scopeCard}>
            <View style={styles.scopeHeader}>
              <Text style={styles.scopeTitle}>
                ♥{bio.bpm} {bio.opticalLock ? 'OPT' : 'EST'}
              </Text>
              <Text style={styles.scopeTitle}>VIT {bio.vitality}</Text>
            </View>
            <PulseScope values={bio.pulseWave} width={220} height={46} rows={9} />
          </LcdBox>

          <View style={styles.barsBlock}>
            <LcdBar label="VIT" value={bio.vitality} max={99} showValue />
            <LcdBar label="STB" value={Math.round(bio.steadiness * 100)} max={100} showValue />
          </View>
        </View>
      ) : view === 'PALM' && character.palmPreview ? (
        <View style={styles.palmBody}>
          <LcdBox style={styles.palmFrame}>
            <LcdMatrix
              grid={character.palmPreview}
              pixelSize={5.4}
              gap={0.4}
              showGhostGrid
            />
          </LcdBox>
          <Text style={styles.codeInline}>{character.code}</Text>
        </View>
      ) : (
        <View style={styles.mateBody}>
          {/* Compact Top Profile */}
          <View style={styles.main}>
            <LcdBox style={styles.previewBox}>
              <LcdMatrix grid={sprite} pixelSize={3.1} gap={0.35} />
            </LcdBox>

            <View style={styles.metaCol}>
              {editingName ? (
                <TextInput
                  style={styles.nameInput}
                  value={draftName}
                  onChangeText={setDraftName}
                  maxLength={8}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={commitName}
                  selectionColor={LCD.screenInk}
                />
              ) : (
                <Pressable
                  style={styles.namePress}
                  onPress={() => setEditingName(true)}
                >
                  <Text style={styles.nameText} numberOfLines={1}>
                    {character.name}
                  </Text>
                  <Text style={styles.editGlyph}>✎</Text>
                </Pressable>
              )}

              <Text style={styles.recordText} numberOfLines={1}>
                LV.{character.level}  ☆{character.wins}  ♥{bio.bpm}
              </Text>
              <Text style={styles.codeInline} numberOfLines={1}>
                {character.level >= MAX_LEVEL
                  ? 'EXP MAX'
                  : `EXP ${character.exp}/${expToNextLevel(character.level)}`}{' '}
                • {character.code}
                {dbSync === 'SYNCED' ? ' ●' : dbSync === 'SYNCING' ? ' …' : ''}
              </Text>
            </View>
          </View>

          {/* Compact 2x2 Stats Grid (+1 PT allocation on ATK / SPD / DEF when points available) */}
          <View style={styles.statsSection}>
            {character.statPoints > 0 ? (
              <View style={styles.ptBanner}>
                <Text style={styles.ptText}>★ +1 PT ×{character.statPoints}</Text>
              </View>
            ) : null}

            <View style={styles.statsGrid}>
              <View style={styles.statCell}>
                <LcdBar label="HP" value={stats.hp} max={48} segments={6} height={6} showValue />
              </View>
              <View style={styles.statCellRow}>
                <View style={styles.statBarFlex}>
                  <LcdBar label="ATK" value={stats.atk} max={28} segments={6} height={6} showValue />
                </View>
                {character.statPoints > 0 ? (
                  <Pressable
                    style={styles.plusBtn}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      playSfx('buff');
                      onSpendStatPoint('atk');
                    }}
                    hitSlop={6}
                  >
                    <Text style={styles.plusText}>+</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.statCellRow}>
                <View style={styles.statBarFlex}>
                  <LcdBar label="SPD" value={stats.spd} max={30} segments={6} height={6} showValue />
                </View>
                {character.statPoints > 0 ? (
                  <Pressable
                    style={styles.plusBtn}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      playSfx('buff');
                      onSpendStatPoint('spd');
                    }}
                    hitSlop={6}
                  >
                    <Text style={styles.plusText}>+</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.statCellRow}>
                <View style={styles.statBarFlex}>
                  <LcdBar label="DEF" value={stats.def} max={28} segments={6} height={6} showValue />
                </View>
                {character.statPoints > 0 ? (
                  <Pressable
                    style={styles.plusBtn}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      playSfx('buff');
                      onSpendStatPoint('def');
                    }}
                    hitSlop={6}
                  >
                    <Text style={styles.plusText}>+</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          {/* Inline 2x2 WAZA Loadout right on the first DATA screen */}
          <View style={styles.wazaSection}>
            <View style={styles.wazaHeader}>
              <Text style={styles.wazaTitle}>WAZA</Text>
              <Text style={styles.wazaHint}>⇄ {equipped.length}/4</Text>
            </View>

            <View style={styles.wazaGrid}>
              {[0, 1, 2, 3].map((idx) => {
                const moveId = equipped[idx];
                const move = moveId ? getMoveById(moveId) : null;
                return (
                  <Pressable
                    key={idx}
                    style={[styles.wazaTile, !move && styles.wazaTileEmpty]}
                    onPress={() => {
                      playSfx('btn');
                      openSlotPicker(idx);
                    }}
                  >
                    <Text
                      style={[styles.wazaName, !move && styles.wazaEmptyText]}
                      numberOfLines={1}
                    >
                      {move ? move.name : '+ ---'}
                    </Text>
                    <Text style={styles.wazaMeta} numberOfLines={1}>
                      {move ? formatMoveSpec(move, bio.bpm) : 'SET'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  tabWrap: {
    paddingHorizontal: LCD_SPACE.md,
    paddingTop: 6,
  },
  body: {
    flex: 1,
    justifyContent: 'space-between',
    padding: LCD_SPACE.md,
  },
  mateBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: 8,
    gap: 8,
  },
  main: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  previewBox: {
    padding: 4,
  },
  metaCol: {
    flex: 1,
    gap: 3,
  },
  namePress: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  nameText: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenInk,
  },
  editGlyph: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  nameInput: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
    borderBottomWidth: LCD_BORDER,
    borderBottomColor: LCD.screenInk,
    paddingVertical: 1,
  },
  recordText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  codeInline: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: LCD.screenMid,
  },
  statsSection: {
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
    paddingTop: 6,
    gap: 5,
  },
  ptBanner: {
    alignSelf: 'flex-start',
    backgroundColor: LCD.screenInk,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  ptText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: LCD.screenBg,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 5,
  },
  statCell: {
    width: '48%',
  },
  statCellRow: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statBarFlex: {
    flex: 1,
  },
  plusBtn: {
    backgroundColor: LCD.screenInk,
    width: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: LCD.screenBg,
    lineHeight: 14,
  },
  wazaSection: {
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
    paddingTop: 6,
    gap: 5,
  },
  wazaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wazaTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: LCD.screenInk,
  },
  wazaHint: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  wazaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 6,
  },
  wazaTile: {
    width: '48.5%',
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 2,
  },
  wazaTileEmpty: {
    borderStyle: 'dashed',
    borderColor: LCD.screenMid,
  },
  wazaName: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  wazaEmptyText: {
    color: LCD.screenMid,
  },
  wazaMeta: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  slotTabRow: {
    flexDirection: 'row',
    borderBottomWidth: LCD_BORDER,
    borderBottomColor: LCD.screenInk,
  },
  slotTab: {
    flex: 1,
    paddingVertical: 5,
    paddingHorizontal: 3,
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: LCD.screenMid,
  },
  slotTabActive: {
    backgroundColor: LCD.screenInk,
  },
  slotTabText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  pickerList: {
    flex: 1,
  },
  pickerListContent: {
    paddingHorizontal: LCD_SPACE.sm,
    paddingVertical: 6,
    gap: 5,
  },
  pickerRow: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 7,
    paddingVertical: 5,
    gap: 2,
  },
  pickerRowActive: {
    backgroundColor: LCD.screenInk,
  },
  pickerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  pickerName: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  pickerMeta: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  pickerDesc: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  inv: {
    color: LCD.screenBg,
  },
  invMuted: {
    color: LCD.screenGhost,
  },
  palmBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    padding: LCD_SPACE.md,
  },
  palmFrame: {
    padding: LCD_SPACE.sm,
  },
  palmMeta: {
    alignItems: 'center',
    gap: 4,
  },
  palmTrait: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  scopeCard: {
    width: '100%',
    padding: LCD_SPACE.sm,
    gap: LCD_SPACE.sm,
  },
  scopeHeader: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  scopeTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  barsBlock: {
    gap: LCD_SPACE.md,
  },
  metaRuleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
    paddingTop: LCD_SPACE.sm,
  },
  metaFoot: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenMid,
  },
});
