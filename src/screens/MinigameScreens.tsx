import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LcdMatrix } from '../components/LcdMatrix';
import {
  LcdActionButton,
  LcdFooter,
  LcdHeader,
  LcdTimingBar,
} from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { formatMoveSpec, MOVE_LIST } from '../engine/moves';
import { MAX_LEVEL } from '../engine/progression';
import { buildCharacterSprite, LCD_ICONS } from '../engine/spriteRenderer';
import { playSfx } from '../engine/soundEngine';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type { MinigameReward, MoveDef, PalmateCharacter } from '../types/palmate';

/* ============================================================================
 * PLAY START SCREEN (RANDOM MINI-GAME LOBBY WITH START BUTTON)
 * ========================================================================== */

interface PlayStartProps {
  character: PalmateCharacter;
  bestCatch: number;
  bestTiming: number;
  bestBeat: number;
  unlockedMoves: string[];
  onStartRandom: () => void;
  onBack: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

export const PlayStartScreen: React.FC<PlayStartProps> = ({
  character,
  bestCatch,
  bestTiming,
  bestBeat,
  unlockedMoves,
  onStartRandom,
  onBack,
  onControlsChange,
}) => {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const bpm = character.bio?.bpm ?? 72;
    const ms = Math.max(300, Math.min(620, Math.round(30000 / bpm)));
    const id = setInterval(() => setFrame((f) => (f + 1) % 2), ms);
    return () => clearInterval(id);
  }, [character.bio?.bpm]);

  useEffect(() => {
    onControlsChange({
      leftLabel: '',
      centerLabel: 'START',
      rightLabel: 'BACK',
      onCenter: onStartRandom,
      onRight: onBack,
    });
  }, [onBack, onControlsChange, onStartRandom]);

  const sprite = buildCharacterSprite(
    character.genes,
    frame === 0 ? 'idle1' : 'happy',
    character.palmSigil
  );

  return (
    <View style={styles.root}>
      <LcdHeader
        left="PLAY"
        right={`★ ${unlockedMoves.length}/${MOVE_LIST.length}`}
      />

      <View style={styles.playLobby}>
        <View style={styles.lobbySprite}>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.hero} gap={0.6} />
        </View>

        <LcdActionButton
          label="▶ START"
          inverted
          onPress={onStartRandom}
          style={styles.startBtn}
        />
      </View>
    </View>
  );
};

/* ============================================================================
 * SHARED RESULT DROP BANNER
 * ========================================================================== */

const DropBanner: React.FC<{ move: MoveDef | null }> = ({ move }) => {
  if (!move) return null;
  return (
    <View style={styles.dropBox}>
      <Text style={styles.dropTitle}>★ GET! {move.name}</Text>
      <Text style={styles.dropSub}>{formatMoveSpec(move)}</Text>
    </View>
  );
};

const RESULT_EXIT_GUARD_MS = 650;

function useResultExitReady(over: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!over) {
      setReady(false);
      return;
    }
    const id = setTimeout(() => setReady(true), RESULT_EXIT_GUARD_MS);
    return () => clearTimeout(id);
  }, [over]);
  return ready;
}

const RewardFooter: React.FC<{ reward: MinigameReward | null }> = ({ reward }) => {
  if (!reward) return null;
  if (reward.leveledUp) {
    return <LcdFooter>{`★ LV.${reward.newLevel} UP!  +1 PT`}</LcdFooter>;
  }
  if (reward.newLevel >= MAX_LEVEL) {
    return <LcdFooter>LV.10 MAX</LcdFooter>;
  }
  return <LcdFooter>{`+${reward.expGained} EXP`}</LcdFooter>;
};

/* ============================================================================
 * GAME 1: DROP CATCH (5-lane LCD Handheld Game -> WAVE / CORE moves)
 * ========================================================================== */

interface DropItem {
  id: number;
  lane: number;
  row: number;
  kind: 'star' | 'spike';
}

interface DropCatchProps {
  character: PalmateCharacter;
  bestScore: number;
  onComplete: (score: number) => MinigameReward;
  onExit: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

const LANES = 5;
const ROWS = 6;

export const DropCatchGame: React.FC<DropCatchProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [lane, setLane] = useState(2);
  const [items, setItems] = useState<DropItem[]>([]);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const laneRef = useRef(2);
  const itemsRef = useRef<DropItem[]>([]);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const nextIdRef = useRef(1);
  const reportedRef = useRef(false);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const moveLeft = useCallback(() => {
    if (over) return;
    laneRef.current = Math.max(0, laneRef.current - 1);
    setLane(laneRef.current);
    playSfx('btn');
  }, [over]);

  const moveRight = useCallback(() => {
    if (over) return;
    laneRef.current = Math.min(LANES - 1, laneRef.current + 1);
    setLane(laneRef.current);
    playSfx('btn');
  }, [over]);

  useEffect(() => {
    if (over) return;
    const speedMs = Math.max(210, 420 - score * 12);

    const timer = setInterval(() => {
      const prev = itemsRef.current;
      const next: DropItem[] = [];
      let gained = 0;
      let damaged = 0;

      for (const it of prev) {
        const nextRow = it.row + 1;
        if (nextRow >= ROWS - 1) {
          if (it.lane === laneRef.current) {
            if (it.kind === 'star') gained++;
            else damaged++;
          } else if (it.kind === 'star') {
            damaged++;
          }
        } else {
          next.push({ ...it, row: nextRow });
        }
      }

      if (gained > 0) {
        scoreRef.current += gained;
        setScore(scoreRef.current);
        playSfx('coin');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      if (damaged > 0) {
        livesRef.current = Math.max(0, livesRef.current - damaged);
        setLives(livesRef.current);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        if (livesRef.current <= 0) {
          clearInterval(timer);
          itemsRef.current = next;
          setItems(next);
          setOver(true);
          if (!reportedRef.current) {
            reportedRef.current = true;
            const res = onComplete(scoreRef.current);
            setReward(res);
            playSfx(res.move || res.leveledUp ? 'get' : 'lose');
          }
          return;
        } else {
          playSfx('miss');
        }
      }

      if (livesRef.current > 0 && Math.random() < 0.72) {
        const spawnLane = Math.floor(Math.random() * LANES);
        const isSpike = Math.random() < 0.28;
        next.push({
          id: nextIdRef.current++,
          lane: spawnLane,
          row: 0,
          kind: isSpike ? 'spike' : 'star',
        });
      }
      itemsRef.current = next;
      setItems(next);
    }, speedMs);

    return () => clearInterval(timer);
  }, [onComplete, over, score]);

  useEffect(() => {
    if (over) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'HOME',
        rightLabel: '',
        centerDisabled: !exitReady,
        onCenter: safeExit,
      });
    } else {
      onControlsChange({
        leftLabel: '◀',
        centerLabel: '',
        rightLabel: '▶',
        onLeft: moveLeft,
        onRight: moveRight,
        instantTrigger: true,
      });
    }
  }, [exitReady, moveLeft, moveRight, onControlsChange, over, safeExit]);

  const sprite = buildCharacterSprite(
    character.genes,
    over ? (reward?.move || reward?.leveledUp ? 'happy' : 'hit') : 'idle1',
    character.palmSigil
  );

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`SC ${String(score).padStart(2, '0')}`}
        right={
          <View style={styles.heartsRow}>
            {[1, 2, 3].map((n) => (
              <LcdMatrix
                key={n}
                grid={lives >= n ? LCD_ICONS.heart : LCD_ICONS.heartEmpty}
                pixelSize={2}
                gap={0}
              />
            ))}
          </View>
        }
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>GAME OVER</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score} / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <View style={styles.catchBoard}>
          <View style={styles.touchLayer}>
            <Pressable style={styles.touchHalf} onPressIn={moveLeft} />
            <Pressable style={styles.touchHalf} onPressIn={moveRight} />
          </View>

          {Array.from({ length: ROWS }).map((_, r) => (
            <View key={r} style={styles.catchRow}>
              {Array.from({ length: LANES }).map((__, c) => {
                const isPlayer = r === ROWS - 1 && c === lane;
                const found = items.find((it) => it.row === r && it.lane === c);
                return (
                  <View key={c} style={styles.catchCell}>
                    {isPlayer ? (
                      <LcdMatrix grid={sprite} pixelSize={1.9} gap={0.2} />
                    ) : found ? (
                      <LcdMatrix
                        grid={found.kind === 'star' ? LCD_ICONS.star : LCD_ICONS.spike}
                        pixelSize={3}
                        gap={0.4}
                      />
                    ) : (
                      <View style={styles.cellDot} />
                    )}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

/* ============================================================================
 * GAME 2: JUST STOP (5-Round Pixel Reflex Bar -> BLADE moves)
 * ========================================================================== */

interface TimingGameProps {
  character: PalmateCharacter;
  bestScore: number;
  onComplete: (score: number) => MinigameReward;
  onExit: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

const MAX_ROUNDS = 5;
const BAR_SLOTS = 15;
const CENTER_SLOT = 7;

export const TimingSlashGame: React.FC<TimingGameProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [round, setRound] = useState(1);
  const [score, setScore] = useState(0);
  const [pos, setPos] = useState(0);
  const [feedback, setFeedback] = useState('READY');
  const [paused, setPaused] = useState(false);
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const posRef = useRef(0);
  const dirRef = useRef(1);
  const scoreRef = useRef(0);
  const reportedRef = useRef(false);
  const roundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  useEffect(() => {
    return () => {
      if (roundTimerRef.current) clearTimeout(roundTimerRef.current);
    };
  }, []);

  const halfZone = round <= 2 ? 2 : 1;
  const speedMs = Math.max(42, 95 - round * 11);

  useEffect(() => {
    if (paused || over) return;
    const id = setInterval(() => {
      let next = posRef.current + dirRef.current;
      if (next >= BAR_SLOTS - 1) {
        next = BAR_SLOTS - 1;
        dirRef.current = -1;
      } else if (next <= 0) {
        next = 0;
        dirRef.current = 1;
      }
      posRef.current = next;
      setPos(next);
    }, speedMs);
    return () => clearInterval(id);
  }, [over, paused, speedMs]);

  const handleStop = useCallback(() => {
    if (paused || over) return;
    setPaused(true);
    const dist = Math.abs(posRef.current - CENTER_SLOT);
    let pts = 0;
    if (dist === 0) {
      pts = 3;
      setFeedback('PERFECT +3');
      playSfx('super');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    } else if (dist <= halfZone) {
      pts = 1;
      setFeedback('GOOD +1');
      playSfx('coin');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else {
      setFeedback('MISS');
      playSfx('miss');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }

    scoreRef.current += pts;
    setScore(scoreRef.current);

    roundTimerRef.current = setTimeout(() => {
      if (round >= MAX_ROUNDS) {
        setOver(true);
        setPaused(false);
        if (!reportedRef.current) {
          reportedRef.current = true;
          const res = onComplete(scoreRef.current);
          setReward(res);
          playSfx(res.move || res.leveledUp ? 'get' : scoreRef.current >= 8 ? 'confirm' : 'lose');
        }
      } else {
        setRound((r) => r + 1);
        setFeedback('READY');
        setPaused(false);
      }
    }, 680);
  }, [halfZone, onComplete, over, paused, round]);

  useEffect(() => {
    if (over) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'HOME',
        rightLabel: '',
        centerDisabled: !exitReady,
        onCenter: safeExit,
      });
    } else {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'STOP',
        rightLabel: '',
        onCenter: handleStop,
        instantTrigger: true,
      });
    }
  }, [exitReady, handleStop, onControlsChange, over, safeExit]);

  const pose = over
    ? score >= 8 || reward?.move || reward?.leveledUp
      ? 'happy'
      : 'idle1'
    : paused
      ? feedback.startsWith('MISS')
        ? 'hit'
        : 'attack'
      : 'idle1';
  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`R ${round}/${MAX_ROUNDS}`}
        right={`SC ${String(score).padStart(2, '0')}`}
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>FINISH</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score}/15 / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <Pressable style={styles.timingBody} onPressIn={handleStop}>
          <Text style={styles.bigResult}>{feedback}</Text>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.battle} gap={0.5} />

          <Text style={styles.targetArrow}>▼</Text>
          <LcdTimingBar
            slots={BAR_SLOTS}
            activeIndex={pos}
            zoneStart={CENTER_SLOT - halfZone}
            zoneEnd={CENTER_SLOT + halfZone}
            centerIndex={CENTER_SLOT}
            onPressIn={handleStop}
          />
        </Pressable>
      )}
    </View>
  );
};

/* ============================================================================
 * GAME 3: PULSE BEAT (Heartbeat Rhythm synced to your BPM -> FIST / CORE moves)
 * ========================================================================== */

interface PulseBeatProps {
  character: PalmateCharacter;
  bestScore: number;
  onComplete: (score: number) => MinigameReward;
  onExit: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

const BEAT_TOTAL = 8;
const BEAT_TRACK = 9; // index 0 = target [♥], pulse marches 8 -> 0

export const PulseBeatGame: React.FC<PulseBeatProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const bpm = character.bio?.bpm ?? 75;
  const beatMs = Math.max(540, Math.min(940, Math.round(60000 / bpm)));
  const stepMs = Math.round(beatMs / BEAT_TRACK);

  const [beatNum, setBeatNum] = useState(1);
  const [stepIdx, setStepIdx] = useState(BEAT_TRACK - 1);
  const [score, setScore] = useState(0);
  const [feedback, setFeedback] = useState('BPM SYNC');
  const [pose, setPose] = useState<'idle1' | 'happy' | 'hit'>('idle1');
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const stepRef = useRef(BEAT_TRACK - 1);
  const beatNumRef = useRef(1);
  const tappedThisBeatRef = useRef(false);
  const scoreRef = useRef(0);
  const reportedRef = useRef(false);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const finishGame = useCallback(() => {
    setOver(true);
    if (!reportedRef.current) {
      reportedRef.current = true;
      const res = onComplete(scoreRef.current);
      setReward(res);
      playSfx(res.move || res.leveledUp ? 'get' : scoreRef.current >= 8 ? 'confirm' : 'lose');
    }
  }, [onComplete]);

  useEffect(() => {
    if (over) return;
    const id = setInterval(() => {
      if (stepRef.current <= 0) {
        // Missed if never tapped before pulse passed 0
        if (!tappedThisBeatRef.current) {
          setFeedback('MISS');
          setPose('hit');
          playSfx('miss');
        }
        if (beatNumRef.current >= BEAT_TOTAL) {
          clearInterval(id);
          finishGame();
          return;
        }
        beatNumRef.current += 1;
        setBeatNum(beatNumRef.current);
        tappedThisBeatRef.current = false;
        stepRef.current = BEAT_TRACK - 1;
        setStepIdx(BEAT_TRACK - 1);
      } else {
        stepRef.current -= 1;
        setStepIdx(stepRef.current);
        if (stepRef.current === 0 && !tappedThisBeatRef.current) {
          playSfx('pulse');
        }
        if (stepRef.current === BEAT_TRACK - 2 && !tappedThisBeatRef.current) {
          setPose('idle1');
        }
      }
    }, stepMs);

    return () => clearInterval(id);
  }, [finishGame, over, stepMs]);

  const handleTapBeat = useCallback(() => {
    if (over || tappedThisBeatRef.current) return;
    tappedThisBeatRef.current = true;
    const s = stepRef.current;

    if (s <= 1) {
      scoreRef.current += 2;
      setScore(scoreRef.current);
      setFeedback('PERFECT +2');
      setPose('happy');
      playSfx('coin');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    } else if (s === 2) {
      scoreRef.current += 1;
      setScore(scoreRef.current);
      setFeedback('GOOD +1');
      setPose('happy');
      playSfx('pulse');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else {
      setFeedback('EARLY');
      setPose('hit');
      playSfx('miss');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
  }, [over]);

  useEffect(() => {
    if (over) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'HOME',
        rightLabel: '',
        centerDisabled: !exitReady,
        onCenter: safeExit,
      });
    } else {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'BEAT',
        rightLabel: '',
        onCenter: handleTapBeat,
        instantTrigger: true,
      });
    }
  }, [exitReady, handleTapBeat, onControlsChange, over, safeExit]);

  const sprite = buildCharacterSprite(
    character.genes,
    over ? (score >= 8 || reward?.move || reward?.leveledUp ? 'happy' : 'idle1') : pose,
    character.palmSigil
  );

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`♥${bpm} ${beatNum}/${BEAT_TOTAL}`}
        right={`SC ${String(score).padStart(2, '0')}`}
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>FINISH</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score}/16 / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <Pressable style={styles.timingBody} onPressIn={handleTapBeat}>
          <Text style={styles.bigResult}>{feedback}</Text>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.battle} gap={0.5} />

          {/* Heartbeat lane: target [♥] on left, pulse travels right -> left */}
          <View style={styles.beatTrack}>
            {Array.from({ length: BEAT_TRACK }).map((_, i) => {
              const isTarget = i === 0;
              const isPulse = i === stepIdx;
              return (
                <View
                  key={i}
                  style={[
                    styles.beatCell,
                    isTarget && styles.beatTarget,
                    isPulse && styles.beatPulse,
                  ]}
                >
                  {isTarget ? (
                    <Text
                      style={[
                        styles.beatHeart,
                        isPulse && styles.inv,
                      ]}
                    >
                      ♥
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  heartsRow: {
    flexDirection: 'row',
    gap: 3,
  },
  playLobby: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: LCD_SPACE.lg,
    paddingVertical: LCD_SPACE.md,
  },
  iconStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconSep: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  lobbySprite: {
    paddingVertical: LCD_SPACE.xs,
  },
  startBtn: {
    minWidth: 164,
    paddingVertical: 10,
  },
  inv: {
    color: LCD.screenBg,
  },
  invMuted: {
    color: LCD.screenGhost,
  },
  dropBox: {
    backgroundColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 2,
    width: '100%',
  },
  dropTitle: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenBg,
  },
  dropSub: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenGhost,
  },
  catchBoard: {
    flex: 1,
    justifyContent: 'space-between',
    paddingVertical: LCD_SPACE.sm,
    paddingHorizontal: LCD_SPACE.xs,
    position: 'relative',
  },
  touchLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    zIndex: 10,
  },
  touchHalf: {
    flex: 1,
  },
  catchRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  catchCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellDot: {
    width: 3,
    height: 3,
    backgroundColor: LCD.screenGhost,
  },
  resultBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: LCD_SPACE.md,
    gap: LCD_SPACE.sm,
  },
  bigResult: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.lg,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
  },
  scoreSummary: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  timingBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: LCD_SPACE.md,
    gap: LCD_SPACE.md,
  },
  targetArrow: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
    marginBottom: -10,
  },
  beatTrack: {
    flexDirection: 'row',
    width: '100%',
    gap: 3,
    alignItems: 'center',
  },
  beatCell: {
    flex: 1,
    height: 26,
    backgroundColor: LCD.screenGhost,
    alignItems: 'center',
    justifyContent: 'center',
  },
  beatTarget: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    backgroundColor: LCD.screenBg,
  },
  beatPulse: {
    backgroundColor: LCD.screenInk,
  },
  beatHeart: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  beatHint: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
});
