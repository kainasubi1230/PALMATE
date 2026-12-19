import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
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
  LcdActionButton,
  LcdHeader,
  LcdSegmentedTabs,
} from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { TYPE_MARK } from '../engine/moves';
import { playSfx } from '../engine/soundEngine';
import { buildCharacterSprite } from '../engine/spriteRenderer';
import {
  cancelWaitingRoom,
  enterRoomMatch,
  normalizeRoomPin,
  randomRoomPin,
  startOnlineMatch,
  subscribeToBattleRoom,
  type MatchMode,
  type OnlineMatchSession,
} from '../services/matchService';
import { fetchOnlineMatesFromDb } from '../services/mateRepository';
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
  onStartOnlineBattle: (session: OnlineMatchSession) => void;
  onBack: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

type VsTab = 'ONLINE' | 'ROOM' | 'LOCAL';

interface WaitingRoom {
  roomId: string;
  roomCode: string;
  mode: MatchMode;
}

export const VsMenuScreen: React.FC<VsMenuScreenProps> = ({
  player,
  rivals,
  onScanRival,
  onStartBattle,
  onStartOnlineBattle,
  onBack,
  onControlsChange,
}) => {
  const [tab, setTab] = useState<VsTab>('ONLINE');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [roomPin, setRoomPin] = useState(() => randomRoomPin());
  const [waiting, setWaiting] = useState<WaitingRoom | null>(null);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [onlineRivals, setOnlineRivals] = useState<RivalRecord[]>([]);
  const [animFrame, setAnimFrame] = useState(0);

  const waitingRef = useRef<WaitingRoom | null>(null);
  waitingRef.current = waiting;
  const matchedRef = useRef(false);

  // Sprite pulse while on ONLINE / ROOM tabs
  useEffect(() => {
    if (tab === 'LOCAL') return;
    const id = setInterval(() => setAnimFrame((f) => (f + 1) % 2), 460);
    return () => clearInterval(id);
  }, [tab]);

  // Cleanup any open waiting room if user leaves VS screen
  useEffect(() => {
    return () => {
      if (waitingRef.current && !matchedRef.current) {
        cancelWaitingRoom(waitingRef.current.roomId);
      }
    };
  }, []);

  // Load recent DB mates for LOCAL list tab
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

  // Listen for guest joining our waiting room via Realtime + poll fallback
  useEffect(() => {
    if (!waiting) return;
    matchedRef.current = false;
    return subscribeToBattleRoom(waiting.roomId, (room) => {
      if (room.status === 'active' && room.guest_snapshot && !matchedRef.current) {
        matchedRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        playSfx('birth');
        const session: OnlineMatchSession = {
          roomId: room.id,
          roomCode: room.room_code,
          mode: room.mode,
          role: 'host',
          opponent: room.guest_snapshot,
          initialTurnSeed: room.turn_seed,
        };
        setWaiting(null);
        onStartOnlineBattle(session);
      }
    });
  }, [onStartOnlineBattle, waiting]);

  const mergedRivals = useMemo(() => {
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

  const cancelSearch = useCallback(() => {
    if (waitingRef.current) {
      cancelWaitingRoom(waitingRef.current.roomId);
    }
    setWaiting(null);
    setBusy(false);
    setErrMsg(null);
  }, []);

  const handleStartOnline = useCallback(async () => {
    if (busy || waiting) return;
    setErrMsg(null);
    setBusy(true);
    playSfx('scan');

    const res = await startOnlineMatch(player);
    setBusy(false);

    if (res.kind === 'matched') {
      matchedRef.current = true;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      playSfx('birth');
      onStartOnlineBattle(res.session);
    } else if (res.kind === 'waiting') {
      setWaiting({
        roomId: res.roomId,
        roomCode: res.roomCode,
        mode: res.mode,
      });
    } else {
      playSfx('miss');
      setErrMsg(res.message);
    }
  }, [busy, onStartOnlineBattle, player, waiting]);

  const handleEnterRoom = useCallback(async () => {
    if (busy || waiting) return;
    Keyboard.dismiss();
    const clean = normalizeRoomPin(roomPin);
    if (clean.length < 2) {
      playSfx('miss');
      setErrMsg('PIN 2-6');
      return;
    }
    setErrMsg(null);
    setBusy(true);
    playSfx('scan');

    const res = await enterRoomMatch(player, clean);
    setBusy(false);

    if (res.kind === 'matched') {
      matchedRef.current = true;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      playSfx('birth');
      onStartOnlineBattle(res.session);
    } else if (res.kind === 'waiting') {
      setWaiting({
        roomId: res.roomId,
        roomCode: res.roomCode,
        mode: res.mode,
      });
    } else {
      playSfx('miss');
      setErrMsg(res.message);
    }
  }, [busy, onStartOnlineBattle, player, roomPin, waiting]);

  const handleCycleRival = useCallback(() => {
    if (mergedRivals.length === 0) return;
    setSelectedIdx((i) => (i + 1) % mergedRivals.length);
  }, [mergedRivals.length]);

  const handleFightLocal = useCallback(() => {
    const target = mergedRivals[selectedIdx];
    if (target) onStartBattle(target, false);
  }, [mergedRivals, onStartBattle, selectedIdx]);

  const cycleTab = useCallback(() => {
    if (waiting) return;
    setErrMsg(null);
    setTab((cur) =>
      cur === 'ONLINE' ? 'ROOM' : cur === 'ROOM' ? 'LOCAL' : 'ONLINE'
    );
  }, [waiting]);

  useEffect(() => {
    if (waiting) {
      onControlsChange({
        leftLabel: '',
        centerLabel: '...',
        rightLabel: 'CANCEL',
        onRight: cancelSearch,
      });
      return;
    }

    if (tab === 'ONLINE') {
      onControlsChange({
        leftLabel: 'TAB',
        centerLabel: 'MATCH',
        rightLabel: 'BACK',
        onLeft: cycleTab,
        onCenter: handleStartOnline,
        centerDisabled: busy,
        onRight: onBack,
      });
    } else if (tab === 'ROOM') {
      onControlsChange({
        leftLabel: 'TAB',
        centerLabel: 'GO',
        rightLabel: 'BACK',
        onLeft: cycleTab,
        onCenter: handleEnterRoom,
        centerDisabled: busy,
        onRight: onBack,
      });
    } else {
      onControlsChange({
        leftLabel: 'NEXT',
        centerLabel: 'FIGHT',
        rightLabel: 'BACK',
        onLeft: handleCycleRival,
        onCenter: handleFightLocal,
        onRight: onBack,
      });
    }
  }, [
    busy,
    cancelSearch,
    cycleTab,
    handleCycleRival,
    handleEnterRoom,
    handleFightLocal,
    handleStartOnline,
    onBack,
    onControlsChange,
    tab,
    waiting,
  ]);

  const mySprite = useMemo(
    () =>
      buildCharacterSprite(
        player.genes,
        waiting
          ? animFrame === 0
            ? 'idle1'
            : 'idle2'
          : animFrame === 0
            ? 'idle1'
            : 'happy',
        player.palmSigil
      ),
    [animFrame, player.genes, player.palmSigil, waiting]
  );

  // Full waiting screen while ONLINE or ROOM is searching for an opponent
  if (waiting) {
    return (
      <View style={styles.root}>
        <LcdHeader
          left={waiting.mode === 'room' ? 'ROOM' : 'ONLINE'}
          right="● LIVE"
        />

        <View style={styles.waitBody}>
          {waiting.mode === 'room' ? (
            <View style={styles.roomBanner}>
              <Text style={styles.roomBannerLabel}>PIN</Text>
              <Text style={styles.roomBannerCode}>{waiting.roomCode}</Text>
            </View>
          ) : null}

          <LcdMatrix grid={mySprite} pixelSize={SPRITE_PX.battle} gap={0.5} />

          <Text style={styles.waitTitle}>
            {waiting.mode === 'room'
              ? `WAIT${animFrame === 0 ? '..' : '...'}`
              : `SEARCH${animFrame === 0 ? '..' : '...'}`}
          </Text>

          <LcdActionButton label="CANCEL" onPress={cancelSearch} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <LcdHeader left="VS" right={isSupabaseConfigured() ? '● DB' : 'LOCAL'} />

      <View style={styles.body}>
        <LcdSegmentedTabs
          items={[
            { key: 'ONLINE', label: 'ONLINE' },
            { key: 'ROOM', label: 'ROOM' },
            { key: 'LOCAL', label: 'LOCAL' },
          ]}
          activeKey={tab}
          onSelect={(next) => {
            playSfx('btn');
            setErrMsg(null);
            setTab(next);
          }}
        />

        {tab === 'ONLINE' ? (
          <View style={styles.matchPane}>
            <LcdMatrix grid={mySprite} pixelSize={SPRITE_PX.hero} gap={0.6} />
            <LcdActionButton
              label={busy ? '...' : '▶ AUTO MATCH'}
              inverted
              onPress={handleStartOnline}
              style={styles.bigBtn}
            />
            {errMsg ? <Text style={styles.errText}>✕ {errMsg}</Text> : null}
          </View>
        ) : tab === 'ROOM' ? (
          <Pressable style={styles.matchPane} onPress={Keyboard.dismiss}>
            <LcdMatrix grid={mySprite} pixelSize={SPRITE_PX.card} gap={0.45} />

            <View style={styles.pinRow}>
              <TextInput
                style={styles.pinInput}
                value={roomPin}
                onChangeText={(v) => {
                  setRoomPin(normalizeRoomPin(v));
                  setErrMsg(null);
                }}
                placeholder="0000"
                placeholderTextColor={LCD.screenMid}
                keyboardType="number-pad"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={6}
                returnKeyType="go"
                onSubmitEditing={handleEnterRoom}
                selectionColor={LCD.screenInk}
              />
              <Pressable
                style={styles.rndBtn}
                onPress={() => {
                  playSfx('btn');
                  setRoomPin(randomRoomPin());
                }}
              >
                <Text style={styles.rndText}>RND</Text>
              </Pressable>
            </View>

            <LcdActionButton
              label={busy ? '...' : '▶ ENTER ROOM'}
              inverted
              onPress={handleEnterRoom}
              style={styles.bigBtn}
            />
            {errMsg ? <Text style={styles.errText}>✕ {errMsg}</Text> : null}
          </Pressable>
        ) : (
          <View style={styles.localPane}>
            <LcdActionButton
              label="+ SCAN HAND"
              inverted
              onPress={onScanRival}
            />

            <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
              {mergedRivals.map((rv, idx) => {
                const active = idx === selectedIdx;
                const miniSprite = buildCharacterSprite(
                  rv.genes,
                  'idle1',
                  rv.palmSigil
                );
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
  matchPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: LCD_SPACE.sm,
  },
  waitBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    padding: LCD_SPACE.lg,
  },
  roomBanner: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 18,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 2,
  },
  roomBannerLabel: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenMid,
  },
  roomBannerCode: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xl,
    fontWeight: '700',
    letterSpacing: 6,
    color: LCD.screenInk,
  },
  waitTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
  },
  pinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  pinInput: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xl,
    fontWeight: '700',
    letterSpacing: 6,
    color: LCD.screenInk,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: 6,
    minWidth: 138,
    textAlign: 'center',
  },
  rndBtn: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 10,
    paddingVertical: 11,
  },
  rndText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenInk,
  },
  bigBtn: {
    minWidth: 184,
    paddingVertical: 10,
  },
  errText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  localPane: {
    flex: 1,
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
  rivalHp: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  textInv: {
    color: LCD.screenBg,
  },
});
