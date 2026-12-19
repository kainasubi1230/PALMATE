import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  HandheldShell,
  type DeckControls,
} from './src/components/HandheldShell';
import { LcdFooter, LcdHeader } from './src/components/LcdUI';
import { BattleScreen } from './src/screens/BattleScreen';
import { FriendZooScreen } from './src/screens/FriendZooScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { InfoScreen } from './src/screens/InfoScreen';
import {
  DropCatchGame,
  PlayStartScreen,
  PulseBeatGame,
  TimingSlashGame,
} from './src/screens/MinigameScreens';
import {
  DashJumpGame,
  FlashMemoGame,
  GuardClashGame,
  RapidRushGame,
} from './src/screens/ExtraMinigames';
import { ScanScreen } from './src/screens/ScanScreen';
import { TitleScreen } from './src/screens/TitleScreen';
import { VsMenuScreen } from './src/screens/VsMenuScreen';
import { blendHandSignature } from './src/engine/handSignature';
import { rollMinigameMoveDrop } from './src/engine/moves';
import { applyExpGain, calcMinigameExp } from './src/engine/progression';
import { initSoundEngine } from './src/engine/soundEngine';
import {
  syncPlayerMateToDb,
  type DbSyncState,
} from './src/services/mateRepository';
import type { OnlineMatchSession } from './src/services/matchService';
import { isSupabaseConfigured } from './src/services/supabaseClient';
import {
  loadPalmateState,
  savePalmateState,
  type PersistedState,
} from './src/storage/palmateStore';
import { LCD, MONO_FONT } from './src/theme/lcd';
import type {
  AppScreen,
  BioReadout,
  HandSignature,
  MinigameId,
  MinigameReward,
  PalmateCharacter,
  RivalRecord,
  StatKey,
} from './src/types/palmate';

const MAX_BONUS = 6;
const RANDOM_GAMES: AppScreen[] = [
  'GAME_CATCH',
  'GAME_TIMING',
  'GAME_BEAT',
  'GAME_JUMP',
  'GAME_MEMO',
  'GAME_RUSH',
  'GAME_GUARD',
];

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<PersistedState>({
    player: null,
    rivals: [],
    bestCatch: 0,
    bestTiming: 0,
    bestBeat: 0,
    bestJump: 0,
    bestMemo: 0,
    bestRush: 0,
    bestGuard: 0,
  });
  const stateRef = useRef<PersistedState>(state);
  stateRef.current = state;
  const [screen, setScreen] = useState<AppScreen>('TITLE');
  const [activeRival, setActiveRival] = useState<RivalRecord | null>(null);
  const [activeOnlineSession, setActiveOnlineSession] =
    useState<OnlineMatchSession | null>(null);
  const [dbSync, setDbSync] = useState<DbSyncState>(
    isSupabaseConfigured() ? 'SYNCING' : 'OFFLINE'
  );
  const lastGameRef = useRef<AppScreen | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Store latest hardware button callbacks in a ref so updating handlers
  // never triggers a render loop when child screens call onControlsChange.
  const controlHandlersRef = useRef<{
    onLeft?: () => void;
    onCenter?: () => void;
    onRight?: () => void;
  }>({});

  const [deckMeta, setDeckMeta] = useState<{
    leftLabel?: string;
    centerLabel?: string;
    rightLabel?: string;
    hasLeft: boolean;
    hasCenter: boolean;
    hasRight: boolean;
    leftDisabled: boolean;
    centerDisabled: boolean;
    rightDisabled: boolean;
    instantTrigger: boolean;
  }>({
    hasLeft: false,
    hasCenter: false,
    hasRight: false,
    leftDisabled: false,
    centerDisabled: false,
    rightDisabled: false,
    instantTrigger: false,
  });

  const handleControlsChange = useCallback((next: DeckControls) => {
    controlHandlersRef.current = {
      onLeft: next.onLeft,
      onCenter: next.onCenter,
      onRight: next.onRight,
    };

    const nextMeta = {
      leftLabel: next.leftLabel,
      centerLabel: next.centerLabel,
      rightLabel: next.rightLabel,
      hasLeft: Boolean(next.onLeft),
      hasCenter: Boolean(next.onCenter),
      hasRight: Boolean(next.onRight),
      leftDisabled: Boolean(next.leftDisabled),
      centerDisabled: Boolean(next.centerDisabled),
      rightDisabled: Boolean(next.rightDisabled),
      instantTrigger: Boolean(next.instantTrigger),
    };

    setDeckMeta((prev) => {
      if (
        prev.leftLabel === nextMeta.leftLabel &&
        prev.centerLabel === nextMeta.centerLabel &&
        prev.rightLabel === nextMeta.rightLabel &&
        prev.hasLeft === nextMeta.hasLeft &&
        prev.hasCenter === nextMeta.hasCenter &&
        prev.hasRight === nextMeta.hasRight &&
        prev.leftDisabled === nextMeta.leftDisabled &&
        prev.centerDisabled === nextMeta.centerDisabled &&
        prev.rightDisabled === nextMeta.rightDisabled &&
        prev.instantTrigger === nextMeta.instantTrigger
      ) {
        return prev;
      }
      return nextMeta;
    });
  }, []);

  const shellControls: DeckControls = useMemo(
    () => ({
      leftLabel: deckMeta.leftLabel,
      centerLabel: deckMeta.centerLabel,
      rightLabel: deckMeta.rightLabel,
      leftDisabled: deckMeta.leftDisabled,
      centerDisabled: deckMeta.centerDisabled,
      rightDisabled: deckMeta.rightDisabled,
      instantTrigger: deckMeta.instantTrigger,
      onLeft: deckMeta.hasLeft
        ? () => controlHandlersRef.current.onLeft?.()
        : undefined,
      onCenter: deckMeta.hasCenter
        ? () => controlHandlersRef.current.onCenter?.()
        : undefined,
      onRight: deckMeta.hasRight
        ? () => controlHandlersRef.current.onRight?.()
        : undefined,
    }),
    [deckMeta]
  );

  const goHome = useCallback(() => setScreen('HOME'), []);
  const goScanSelf = useCallback(() => setScreen('SCAN_SELF'), []);
  const goScanRival = useCallback(() => setScreen('SCAN_RIVAL'), []);
  const goFriendZoo = useCallback(() => setScreen('FRIEND_ZOO'), []);
  const goScanFriend = useCallback(() => setScreen('SCAN_FRIEND'), []);
  const goVsMenu = useCallback(() => {
    setActiveOnlineSession(null);
    setScreen('VS_MENU');
  }, []);
  const navigateTo = useCallback((next: AppScreen) => setScreen(next), []);
  const handlePlayRandom = useCallback(() => {
    const pool = lastGameRef.current
      ? RANDOM_GAMES.filter((g) => g !== lastGameRef.current)
      : RANDOM_GAMES;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    lastGameRef.current = picked;
    setScreen(picked);
  }, []);
  const cancelSelfScan = useCallback(() => {
    setScreen(state.player ? 'HOME' : 'TITLE');
  }, [state.player]);

  const queueDbSync = useCallback((player: PalmateCharacter | null) => {
    if (!player || !isSupabaseConfigured()) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    setDbSync('SYNCING');
    syncTimerRef.current = setTimeout(() => {
      syncPlayerMateToDb(player).then((res) => {
        setDbSync(res.ok ? 'SYNCED' : 'ERROR');
      });
    }, 350);
  }, []);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Android hardware Back button / swipe-back: navigate cleanly instead of exiting app
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'TITLE' || screen === 'HOME') {
        return false; // Let Android minimize/exit from top-level screens
      }
      if (screen === 'SCAN_FRIEND') {
        setScreen('FRIEND_ZOO');
        return true;
      }
      if (screen === 'SCAN_RIVAL' || screen === 'BATTLE') {
        setActiveOnlineSession(null);
        setScreen('VS_MENU');
        return true;
      }
      if (screen === 'SCAN_SELF') {
        setScreen(stateRef.current.player ? 'HOME' : 'TITLE');
        return true;
      }
      setScreen('HOME');
      return true;
    });
    return () => sub.remove();
  }, [screen]);

  // Initial load from AsyncStorage — always starts logged out on TITLE for Hand Login
  useEffect(() => {
    let mounted = true;
    initSoundEngine();
    loadPalmateState().then((initial) => {
      if (!mounted) return;
      const loggedOut: PersistedState = { ...initial, player: null };
      setState(loggedOut);
      stateRef.current = loggedOut;
      if (isSupabaseConfigured()) {
        setDbSync('SYNCED');
      }
      setScreen('TITLE');
      setLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const updateState = useCallback(
    (updater: (prev: PersistedState) => PersistedState) => {
      setState((prev) => {
        const next = updater(prev);
        stateRef.current = next;
        savePalmateState(next);
        if (next.player && next.player !== prev.player) {
          queueDbSync(next.player);
        }
        return next;
      });
    },
    [queueDbSync]
  );

  const handleCompleteSelf = useCallback(
    (char: PalmateCharacter) => {
      updateState((prev) => ({ ...prev, player: char }));
      setScreen('HOME');
    },
    [updateState]
  );

  const handleRescanBio = useCallback(
    (bio: BioReadout, handSignature?: HandSignature) => {
      updateState((prev) => {
        if (!prev.player) return prev;
        const nextSig = handSignature
          ? blendHandSignature(prev.player.handSignature, handSignature)
          : prev.player.handSignature;
        return {
          ...prev,
          player: {
            ...prev.player,
            bio,
            handSignature: nextSig,
            mood: 3,
          },
        };
      });
      setScreen('HOME');
    },
    [updateState]
  );

  const addOrPromoteRival = useCallback(
    (rival: RivalRecord) => {
      updateState((prev) => {
        const filtered = prev.rivals.filter((r) => r.code !== rival.code);
        return {
          ...prev,
          rivals: [rival, ...filtered].slice(0, 20),
        };
      });
    },
    [updateState]
  );

  const handleCompleteRival = useCallback(
    (rival: RivalRecord) => {
      addOrPromoteRival(rival);
      setActiveOnlineSession(null);
      setActiveRival(rival);
      setScreen('BATTLE');
    },
    [addOrPromoteRival]
  );

  const handleCompleteFriend = useCallback(
    (friend: RivalRecord) => {
      addOrPromoteRival(friend);
      setScreen('FRIEND_ZOO');
    },
    [addOrPromoteRival]
  );

  const handleStartBattle = useCallback(
    (rival: RivalRecord, saveToList?: boolean) => {
      if (saveToList) addOrPromoteRival(rival);
      setActiveOnlineSession(null);
      setActiveRival(rival);
      setScreen('BATTLE');
    },
    [addOrPromoteRival]
  );

  const handleStartOnlineBattle = useCallback(
    (session: OnlineMatchSession) => {
      addOrPromoteRival(session.opponent);
      setActiveOnlineSession(session);
      setActiveRival(session.opponent);
      setScreen('BATTLE');
    },
    [addOrPromoteRival]
  );

  const handlePet = useCallback(() => {
    updateState((prev) => {
      if (!prev.player) return prev;
      return {
        ...prev,
        player: {
          ...prev.player,
          mood: Math.min(3, prev.player.mood + 1),
        },
      };
    });
  }, [updateState]);

  const handleRename = useCallback(
    (name: string) => {
      updateState((prev) => {
        if (!prev.player) return prev;
        return {
          ...prev,
          player: { ...prev.player, name },
        };
      });
    },
    [updateState]
  );

  const handleUpdateMoves = useCallback(
    (equippedMoves: string[]) => {
      updateState((prev) => {
        if (!prev.player) return prev;
        const clean = equippedMoves.slice(0, 4);
        if (clean.length === 0) return prev;
        return {
          ...prev,
          player: {
            ...prev.player,
            equippedMoves: clean,
          },
        };
      });
    },
    [updateState]
  );

  const handleSpendStatPoint = useCallback(
    (stat: StatKey) => {
      updateState((prev) => {
        if (!prev.player || prev.player.statPoints <= 0) return prev;
        const b = prev.player.bonusStats;
        return {
          ...prev,
          player: {
            ...prev.player,
            statPoints: prev.player.statPoints - 1,
            bonusStats: {
              ...b,
              [stat]: b[stat] + 1,
            },
          },
        };
      });
    },
    [updateState]
  );

  const handleBattleFinish = useCallback(
    (won: boolean) => {
      updateState((prev) => {
        if (!prev.player) return prev;
        const b = prev.player.bonusStats;
        return {
          ...prev,
          player: {
            ...prev.player,
            wins: prev.player.wins + (won ? 1 : 0),
            losses: prev.player.losses + (won ? 0 : 1),
            mood: won ? 3 : Math.max(1, prev.player.mood - 1),
            bonusStats: won
              ? {
                  hp: Math.min(MAX_BONUS, b.hp + (prev.player.wins % 2 === 0 ? 1 : 0)),
                  atk: Math.min(MAX_BONUS, b.atk + (prev.player.wins % 2 === 1 ? 1 : 0)),
                  spd: b.spd,
                  def: b.def,
                }
              : b,
          },
        };
      });
    },
    [updateState]
  );

  const completeMinigame = useCallback(
    (gameId: MinigameId, score: number): MinigameReward => {
      const currentPlayer = stateRef.current.player;
      if (!currentPlayer) {
        return { move: null, expGained: 0, leveledUp: false, newLevel: 1 };
      }

      const dropped = rollMinigameMoveDrop(
        gameId,
        score,
        currentPlayer.unlockedMoves
      );
      const expGained = calcMinigameExp(score);
      const prog = applyExpGain(
        currentPlayer.level,
        currentPlayer.exp,
        currentPlayer.statPoints,
        expGained
      );

      updateState((prev) => {
        if (!prev.player) return prev;
        const nextUnlocked =
          dropped && !prev.player.unlockedMoves.includes(dropped.id)
            ? [...prev.player.unlockedMoves, dropped.id]
            : prev.player.unlockedMoves;
        const nextEquipped =
          dropped &&
          prev.player.equippedMoves.length < 4 &&
          !prev.player.equippedMoves.includes(dropped.id)
            ? [...prev.player.equippedMoves, dropped.id]
            : prev.player.equippedMoves;

        return {
          ...prev,
          bestCatch: gameId === 'CATCH' ? Math.max(prev.bestCatch, score) : prev.bestCatch,
          bestTiming: gameId === 'STOP' ? Math.max(prev.bestTiming, score) : prev.bestTiming,
          bestBeat: gameId === 'BEAT' ? Math.max(prev.bestBeat, score) : prev.bestBeat,
          bestJump: gameId === 'JUMP' ? Math.max(prev.bestJump, score) : prev.bestJump,
          bestMemo: gameId === 'MEMO' ? Math.max(prev.bestMemo, score) : prev.bestMemo,
          bestRush: gameId === 'RUSH' ? Math.max(prev.bestRush, score) : prev.bestRush,
          bestGuard: gameId === 'GUARD' ? Math.max(prev.bestGuard, score) : prev.bestGuard,
          player: {
            ...prev.player,
            gamesPlayed: prev.player.gamesPlayed + 1,
            mood: Math.min(3, prev.player.mood + 1),
            level: prog.level,
            exp: prog.exp,
            statPoints: prog.statPoints,
            unlockedMoves: nextUnlocked,
            equippedMoves: nextEquipped,
          },
        };
      });

      return {
        move: dropped,
        expGained,
        leveledUp: prog.levelsGained > 0,
        newLevel: prog.level,
      };
    },
    [updateState]
  );

  const handleCatchComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('CATCH', score),
    [completeMinigame]
  );

  const handleTimingComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('STOP', score),
    [completeMinigame]
  );

  const handleBeatComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('BEAT', score),
    [completeMinigame]
  );

  const handleJumpComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('JUMP', score),
    [completeMinigame]
  );

  const handleMemoComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('MEMO', score),
    [completeMinigame]
  );

  const handleRushComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('RUSH', score),
    [completeMinigame]
  );

  const handleGuardComplete = useCallback(
    (score: number): MinigameReward => completeMinigame('GUARD', score),
    [completeMinigame]
  );

  const statusTag =
    screen === 'BATTLE'
      ? 'VS'
      : screen === 'SCAN_SELF' || screen === 'SCAN_RIVAL' || screen === 'SCAN_FRIEND'
        ? 'SCAN'
        : screen === 'FRIEND_ZOO'
          ? 'ZOO'
          : screen.startsWith('GAME_') || screen === 'MINIGAME_MENU'
            ? 'PLAY'
            : undefined;

  const renderLcdContent = () => {
    if (!loaded) {
      return (
        <View style={styles.bootRoot}>
          <LcdHeader left="PALMATE" right="BOOT" />
          <View style={styles.bootBox}>
            <Text style={styles.bootText}>PALMATE</Text>
          </View>
          <LcdFooter>LOADING...</LcdFooter>
        </View>
      );
    }

    if (screen === 'TITLE') {
      return (
        <TitleScreen
          onStart={goScanSelf}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'SCAN_SELF' || !state.player) {
      return (
        <ScanScreen
          mode="self"
          canCancel
          existingPlayer={state.player}
          friendCount={state.rivals.length}
          onCompleteSelf={handleCompleteSelf}
          onRescanBio={handleRescanBio}
          onCompleteRival={handleCompleteRival}
          onOpenFriendZoo={state.player ? goFriendZoo : undefined}
          onCancel={cancelSelfScan}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'SCAN_FRIEND') {
      return (
        <ScanScreen
          mode="friend"
          canCancel
          onCompleteSelf={handleCompleteSelf}
          onCompleteRival={handleCompleteRival}
          onCompleteFriend={handleCompleteFriend}
          onCancel={goFriendZoo}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'FRIEND_ZOO') {
      return (
        <FriendZooScreen
          friends={state.rivals}
          onScanFriend={goScanFriend}
          onBack={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'SCAN_RIVAL') {
      return (
        <ScanScreen
          mode="rival"
          canCancel
          onCompleteSelf={handleCompleteSelf}
          onCompleteRival={handleCompleteRival}
          onCancel={goVsMenu}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'INFO') {
      return (
        <InfoScreen
          character={state.player}
          dbSync={dbSync}
          onRename={handleRename}
          onUpdateMoves={handleUpdateMoves}
          onSpendStatPoint={handleSpendStatPoint}
          onBack={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'VS_MENU') {
      return (
        <VsMenuScreen
          player={state.player}
          rivals={state.rivals}
          onScanRival={goScanRival}
          onStartBattle={handleStartBattle}
          onStartOnlineBattle={handleStartOnlineBattle}
          onBack={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'BATTLE' && activeRival) {
      return (
        <BattleScreen
          player={state.player}
          rival={activeRival}
          onlineSession={activeOnlineSession}
          onFinish={handleBattleFinish}
          onExit={goVsMenu}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'MINIGAME_MENU') {
      return (
        <PlayStartScreen
          character={state.player}
          bestCatch={state.bestCatch}
          bestTiming={state.bestTiming}
          bestBeat={state.bestBeat}
          unlockedMoves={state.player.unlockedMoves}
          onStartRandom={handlePlayRandom}
          onBack={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_CATCH') {
      return (
        <DropCatchGame
          character={state.player}
          bestScore={state.bestCatch}
          onComplete={handleCatchComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_TIMING') {
      return (
        <TimingSlashGame
          character={state.player}
          bestScore={state.bestTiming}
          onComplete={handleTimingComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_BEAT') {
      return (
        <PulseBeatGame
          character={state.player}
          bestScore={state.bestBeat}
          onComplete={handleBeatComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_JUMP') {
      return (
        <DashJumpGame
          character={state.player}
          bestScore={state.bestJump}
          onComplete={handleJumpComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_MEMO') {
      return (
        <FlashMemoGame
          character={state.player}
          bestScore={state.bestMemo}
          onComplete={handleMemoComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_RUSH') {
      return (
        <RapidRushGame
          character={state.player}
          bestScore={state.bestRush}
          onComplete={handleRushComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    if (screen === 'GAME_GUARD') {
      return (
        <GuardClashGame
          character={state.player}
          bestScore={state.bestGuard}
          onComplete={handleGuardComplete}
          onExit={goHome}
          onControlsChange={handleControlsChange}
        />
      );
    }

    return (
      <HomeScreen
        character={state.player}
        onNavigate={navigateTo}
        onPet={handlePet}
        onControlsChange={handleControlsChange}
      />
    );
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <HandheldShell
        ledActive={
          screen === 'BATTLE' ||
          screen === 'SCAN_SELF' ||
          screen === 'SCAN_RIVAL' ||
          screen === 'SCAN_FRIEND'
        }
        statusTag={statusTag}
        controls={shellControls}
      >
        {renderLcdContent()}
      </HandheldShell>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bootRoot: {
    flex: 1,
    justifyContent: 'space-between',
  },
  bootBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bootText: {
    fontFamily: MONO_FONT,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 4,
    color: LCD.screenInk,
  },
});
