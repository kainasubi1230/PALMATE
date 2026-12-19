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
import { TYPE_MARK } from '../engine/moves';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import {
  fetchMateByIdFromDb,
  fetchOnlineMatesFromDb,
} from '../services/mateRepository';
import { isSupabaseConfigured } from '../services/supabaseClient';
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
  const [searching, setSearching] = useState(false);
  const [dbPreview, setDbPreview] = useState<RivalRecord | null>(null);
  const [onlineRivals, setOnlineRivals] = useState<RivalRecord[]>([]);

  // Fetch recently synced real characters from Supabase DB when VS opens
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    fetchOnlineMatesFromDb(player.id, 15).then((rows) => {
      if (active) setOnlineRivals(rows);
    });
    return () => {
      active = false;
    };
  }, [player.id]);

  // Merge DB mates + local scanned/starter rivals without duplicate share codes
  const mergedRivals = React.useMemo(() => {
    const seen = new Set<string>();
    const out: RivalRecord[] = [];
    for (const rv of [...onlineRivals, ...rivals]) {
      const key = rv.code.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(rv);
    }
    return out;
  }, [onlineRivals, rivals]);

  // Live lookup by DB ID (6-char XXX-XXX) or fallback to offline 9-char code
  useEffect(() => {
    const clean = codeInput.replace(/[^A-Za-z0-9]/g, '');
    if (clean.length !== 6 && clean.length !== 9) {
      setDbPreview(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    if (isSupabaseConfigured()) {
      setSearching(true);
      fetchMateByIdFromDb(clean).then((found) => {
        if (cancelled) return;
        setSearching(false);
        if (found) {
          setDbPreview(found);
          setCodeErr(false);
        } else if (clean.length === 9) {
          setDbPreview(createRivalFromCode(clean));
        } else {
          setDbPreview(null);
        }
      });
    } else if (clean.length === 9) {
      setDbPreview(createRivalFromCode(clean));
    } else {
      setDbPreview(null);
    }

    return () => {
      cancelled = true;
    };
  }, [codeInput]);

  const handleSubmitCode = useCallback(async () => {
    if (dbPreview) {
      setCodeErr(false);
      onStartBattle(dbPreview, true);
      return;
    }
    const clean = codeInput.replace(/[^A-Za-z0-9]/g, '');
    if (isSupabaseConfigured() && (clean.length === 6 || clean.length === 9)) {
      setSearching(true);
      const found = await fetchMateByIdFromDb(clean);
      setSearching(false);
      if (found) {
        setCodeErr(false);
        onStartBattle(found, true);
        return;
      }
    }
    setCodeErr(true);
  }, [codeInput, dbPreview, onStartBattle]);

  const handleCycleRival = useCallback(() => {
    if (mergedRivals.length === 0) return;
    setSelectedIdx((i) => (i + 1) % mergedRivals.length);
  }, [mergedRivals.length]);

  const handleFightSelected = useCallback(() => {
    if (tab === 'CODE') {
      handleSubmitCode();
      return;
    }
    const target = mergedRivals[selectedIdx];
    if (target) onStartBattle(target, false);
  }, [handleSubmitCode, mergedRivals, onStartBattle, selectedIdx, tab]);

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
      <LcdHeader left="VS" right={`${mergedRivals.length}`} />

      <View style={styles.body}>
        <LcdActionButton
          label="+ SCAN HAND"
          inverted
          onPress={onScanRival}
        />

        <LcdSegmentedTabs
          items={[
            { key: 'RIVALS', label: 'LIST' },
            { key: 'CODE', label: 'ID' },
          ]}
          activeKey={tab}
          onSelect={setTab}
        />

        {tab === 'RIVALS' ? (
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {mergedRivals.map((rv, idx) => {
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
                    <Text style={[styles.rivalName, active && styles.textInv]}>
                      {rv.name}
                    </Text>
                  </View>
                  <Text style={[styles.rivalHp, active && styles.textInv]}>
                    {rv.source === 'db' ? '● ' : ''}
                    {TYPE_MARK[rv.archetype]} HP{rv.stats.hp}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.codePane}>
            <TextInput
              style={styles.codeInput}
              value={codeInput}
              onChangeText={(v) => {
                setCodeInput(v.toUpperCase());
                setCodeErr(false);
              }}
              placeholder={isSupabaseConfigured() ? 'XXX-XXX' : 'XXX-XXX-XXX'}
              placeholderTextColor={LCD.screenMid}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={11}
              returnKeyType="go"
              onSubmitEditing={handleSubmitCode}
            />
            {searching ? (
              <Text style={styles.codeHint}>...</Text>
            ) : dbPreview ? (
              <LcdBox style={styles.decodedBox}>
                <LcdMatrix
                  grid={buildCharacterSprite(
                    dbPreview.genes,
                    'idle1',
                    dbPreview.palmSigil
                  )}
                  pixelSize={2.8}
                  gap={0.3}
                />
                <View>
                  <Text style={styles.rivalName}>{dbPreview.name}</Text>
                  <Text style={styles.rivalSub}>
                    {TYPE_MARK[dbPreview.archetype]} HP{dbPreview.stats.hp} ATK{dbPreview.stats.atk}
                  </Text>
                </View>
              </LcdBox>
            ) : codeErr ? (
              <Text style={styles.codeHint}>✕ NOT FOUND</Text>
            ) : null}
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

