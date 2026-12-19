import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LcdMatrix } from '../components/LcdMatrix';
import {
  LcdActionButton,
  LcdBox,
  LcdHeader,
  LcdSegmentedTabs,
} from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { createRivalFromCode } from '../engine/characterGenerator';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type { PalmateCharacter, RivalRecord } from '../types/palmate';

interface VsMenuScreenProps {
  player: PalmateCharacter;
  rivals: RivalRecord[];
  onScanRival: () => void;
  onStartBattle: (rival: RivalRecord, saveToList?: boolean) => void;
  onBack: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

type VsTab = 'RIVALS' | 'CODE';

export const VsMenuScreen: React.FC<VsMenuScreenProps> = ({
  player,
  rivals,
  onScanRival,
  onStartBattle,
  onBack,
  onControlsChange,
}) => {
  const [tab, setTab] = useState<VsTab>('RIVALS');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [codeInput, setCodeInput] = useState('');
  const [codeErr, setCodeErr] = useState(false);

  const decodedPreview = React.useMemo(() => {
    const clean = codeInput.replace(/[^A-Za-z0-9]/g, '');
    if (clean.length !== 9) return null;
    return createRivalFromCode(clean);
  }, [codeInput]);

  const handleSubmitCode = useCallback(() => {
    if (decodedPreview) {
      setCodeErr(false);
      onStartBattle(decodedPreview, true);
    } else {
      setCodeErr(true);
    }
  }, [decodedPreview, onStartBattle]);

  const handleCycleRival = useCallback(() => {
    if (rivals.length === 0) return;
    setSelectedIdx((i) => (i + 1) % rivals.length);
  }, [rivals.length]);

  const handleFightSelected = useCallback(() => {
    if (tab === 'CODE') {
      handleSubmitCode();
      return;
    }
    const target = rivals[selectedIdx];
    if (target) onStartBattle(target, false);
  }, [handleSubmitCode, onStartBattle, rivals, selectedIdx, tab]);

  useEffect(() => {
    if (tab === 'CODE') {
      onControlsChange({
        leftLabel: 'SCAN',
        centerLabel: 'FIGHT',
        rightLabel: 'BACK',
        onLeft: onScanRival,
        onCenter: handleSubmitCode,
        onRight: onBack,
      });
    } else {
      onControlsChange({
        leftLabel: 'NEXT',
        centerLabel: 'FIGHT',
        rightLabel: 'BACK',
        onLeft: handleCycleRival,
        onCenter: handleFightSelected,
        onRight: onBack,
      });
    }
  }, [
    handleCycleRival,
    handleFightSelected,
    handleSubmitCode,
    onBack,
    onControlsChange,
    onScanRival,
    tab,
  ]);

  return (
    <View style={styles.root}>
      <LcdHeader left="VS" right={player.code} />

      <View style={styles.body}>
        <LcdActionButton
          label="SCAN RIVAL HAND"
          inverted
          onPress={onScanRival}
        />

        <LcdSegmentedTabs
          items={[
            { key: 'RIVALS', label: `RIVALS ${rivals.length}` },
            { key: 'CODE', label: 'CODE VS' },
          ]}
          activeKey={tab}
          onSelect={setTab}
        />

        {tab === 'RIVALS' ? (
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {rivals.map((rv, idx) => {
              const active = idx === selectedIdx;
              const miniSprite = buildCharacterSprite(rv.genes, 'idle1', rv.palmSigil);
              return (
                <Pressable
                  key={rv.id}
                  style={[styles.rivalRow, active && styles.rivalRowActive]}
                  onPress={() => {
                    setSelectedIdx(idx);
                    onStartBattle(rv, false);
                  }}
                >
                  <View style={styles.rivalLeft}>
                    <Text style={[styles.cursor, active && styles.textInv]}>
                      {active ? '▶' : ' '}
                    </Text>
                    <LcdMatrix
                      grid={miniSprite}
                      pixelSize={SPRITE_PX.mini}
                      gap={0}
                      inkColor={active ? LCD.screenBg : LCD.screenInk}
                      midColor={active ? LCD.screenBg : LCD.screenMid}
                    />
                    <View>
                      <Text style={[styles.rivalName, active && styles.textInv]}>
                        {rv.name}
                      </Text>
                      <Text style={[styles.rivalSub, active && styles.textInvMuted]}>
                        {rv.archetype} / {rv.code}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.rivalHp, active && styles.textInv]}>
                    HP{rv.stats.hp}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.codePane}>
            <Text style={styles.codePrompt}>RIVAL CODE</Text>
            <TextInput
              style={styles.codeInput}
              value={codeInput}
              onChangeText={(v) => {
                setCodeInput(v.toUpperCase());
                setCodeErr(false);
              }}
              placeholder="XXX-XXX-XXX"
              placeholderTextColor={LCD.screenMid}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={11}
              returnKeyType="go"
              onSubmitEditing={handleSubmitCode}
            />
            {decodedPreview ? (
              <LcdBox style={styles.decodedBox}>
                <LcdMatrix
                  grid={buildCharacterSprite(decodedPreview.genes, 'idle1')}
                  pixelSize={2.8}
                  gap={0.3}
                />
                <View>
                  <Text style={styles.rivalName}>{decodedPreview.name}</Text>
                  <Text style={styles.rivalSub}>
                    {decodedPreview.archetype} HP{decodedPreview.stats.hp} ATK{decodedPreview.stats.atk}
                  </Text>
                </View>
              </LcdBox>
            ) : (
              <Text style={styles.codeHint}>
                {codeErr ? '✕ INVALID CODE' : 'ENTER 9-CHAR CODE'}
              </Text>
            )}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  body: {
    flex: 1,
    padding: LCD_SPACE.md,
    gap: LCD_SPACE.sm,
  },
  list: {
    flex: 1,
  },
  rivalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: LCD.screenMid,
  },
  rivalRowActive: {
    backgroundColor: LCD.screenInk,
  },
  rivalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  cursor: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    width: 12,
    color: LCD.screenInk,
  },
  rivalName: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  rivalSub: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  rivalHp: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  textInv: {
    color: LCD.screenBg,
  },
  textInvMuted: {
    color: LCD.screenGhost,
  },
  codePane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: LCD_SPACE.md,
  },
  codePrompt: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  codeInput: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    letterSpacing: 3,
    color: LCD.screenInk,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: LCD_SPACE.sm,
    minWidth: 196,
    textAlign: 'center',
  },
  decodedBox: {
    flexDirection: 'row',
    gap: LCD_SPACE.md,
    padding: LCD_SPACE.sm,
  },
  codeHint: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
});

