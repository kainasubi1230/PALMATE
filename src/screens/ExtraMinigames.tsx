import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LcdMatrix } from '../components/LcdMatrix';
import { LcdBar, LcdFooter, LcdHeader } from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { formatMoveSpec } from '../engine/moves';
import { MAX_LEVEL } from '../engine/progression';
import { buildCharacterSprite, LCD_ICONS } from '../engine/spriteRenderer';
import { playSfx, type SfxName } from '../engine/soundEngine';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type { MinigameReward, MoveDef, PalmateCharacter, SpritePose } from '../types/palmate';

interface CommonGameProps {
  character: PalmateCharacter;
  bestScore: number;
  onComplete: (score: number) => MinigameReward;
  onExit: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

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

const DropBanner: React.FC<{ move: MoveDef | null }> = ({ move }) => {
  if (!move) return null;
  return (
    <View style={styles.dropBox}>
      <Text style={styles.dropTitle}>★ GET! {move.name}</Text>
      <Text style={styles.dropSub}>{formatMoveSpec(move)}</Text>
    </View>
  );
};

/* ============================================================================
 * GAME 4: DASH JUMP (Side-Scrolling LCD Obstacle Runner -> Priority / Aerial)
 * ========================================================================== */

interface RunnerObj {
  id: number;
  col: number;
  row: 0 | 1; // 0 = air, 1 = ground
  kind: 'spike' | 'star';
}

const RUN_COLS = 7;
const PLAYER_COL = 1;
const RUN_MAX_TICKS = 26;

export const DashJumpGame: React.FC<CommonGameProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [airTicks, setAirTicks] = useState(0);
  const [objs, setObjs] = useState<RunnerObj[]>([]);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [tickCount, setTickCount] = useState(0);
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const airRef = useRef(0);
  const objsRef = useRef<RunnerObj[]>([]);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const ticksRef = useRef(0);
  const nextIdRef = useRef(1);
  const cooldownRef = useRef(1);
  const reportedRef = useRef(false);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const finish = useCallback(() => {
    setOver(true);
    if (!reportedRef.current) {
      reportedRef.current = true;
      const res = onComplete(scoreRef.current);
      setReward(res);
      playSfx(res.move || res.leveledUp ? 'get' : livesRef.current > 0 ? 'confirm' : 'lose');
    }
  }, [onComplete]);

  const triggerJump = useCallback(() => {
    if (over || airRef.current > 0) return;
    airRef.current = 2;
    setAirTicks(2);
    playSfx('jump');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [over]);

  useEffect(() => {
    if (over) return;
    const stepMs = Math.max(220, 340 - Math.floor(scoreRef.current * 4));
    const timer = setInterval(() => {
      ticksRef.current += 1;
      setTickCount(ticksRef.current);

      const playerRow: 0 | 1 = airRef.current > 0 ? 0 : 1;

      const prev = objsRef.current;
      const next: RunnerObj[] = [];
      let gained = 0;
      let hit = false;

      for (const o of prev) {
        const nc = o.col - 1;
        if (nc === PLAYER_COL) {
          if (o.row === playerRow) {
            if (o.kind === 'star') gained += 2;
            else hit = true;
          } else if (o.kind === 'spike') {
            // Cleared spike cleanly!
            gained += 1;
          }
        } else if (nc >= 0) {
          next.push({ ...o, col: nc });
        }
      }

      if (gained > 0) {
        scoreRef.current += gained;
        setScore(scoreRef.current);
        playSfx('coin');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      if (hit) {
        livesRef.current = Math.max(0, livesRef.current - 1);
        setLives(livesRef.current);
        playSfx('hit');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }

      // Spawn next obstacle with fair spacing
      if (cooldownRef.current > 0) {
        cooldownRef.current -= 1;
      } else if (ticksRef.current < RUN_MAX_TICKS - 3) {
        const r = Math.random();
        if (r < 0.52) {
          next.push({ id: nextIdRef.current++, col: RUN_COLS - 1, row: 1, kind: 'spike' });
          cooldownRef.current = 2;
        } else if (r < 0.82) {
          next.push({ id: nextIdRef.current++, col: RUN_COLS - 1, row: 0, kind: 'star' });
          cooldownRef.current = 1;
        }
      }

      objsRef.current = next;
      setObjs(next);

      if (airRef.current > 0) {
        airRef.current -= 1;
        setAirTicks(airRef.current);
      }

      if (livesRef.current <= 0 || ticksRef.current >= RUN_MAX_TICKS) {
        clearInterval(timer);
        finish();
      }
    }, stepMs);

    return () => clearInterval(timer);
  }, [finish, over]);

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
        centerLabel: 'JUMP',
        rightLabel: '',
        onCenter: triggerJump,
        instantTrigger: true,
      });
    }
  }, [exitReady, onControlsChange, over, safeExit, triggerJump]);

  const pose: SpritePose = over
    ? lives > 0 || reward?.move || reward?.leveledUp
      ? 'happy'
      : 'hit'
    : airTicks > 0
      ? 'happy'
      : tickCount % 2 === 0
        ? 'idle1'
        : 'idle2';
  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`JUMP ${String(score).padStart(2, '0')}`}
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
            <Text style={styles.bigResult}>{lives > 0 ? 'CLEAR!' : 'FINISH'}</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score} / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <Pressable style={styles.runnerStage} onPressIn={triggerJump}>
          <View style={styles.runnerProgress}>
            <LcdBar value={tickCount} max={RUN_MAX_TICKS} segments={12} height={6} />
          </View>

          <View style={styles.runnerGrid}>
            {[0, 1].map((row) => (
              <View key={row} style={styles.runnerRow}>
                {Array.from({ length: RUN_COLS }).map((_, col) => {
                  const isPlayer =
                    col === PLAYER_COL && (airTicks > 0 ? row === 0 : row === 1);
                  const found = objs.find((o) => o.col === col && o.row === row);
                  return (
                    <View key={col} style={styles.runnerCell}>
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
            <View style={styles.runnerGround} />
          </View>
        </Pressable>
      )}
    </View>
  );
};

/* ============================================================================
 * GAME 5: FLASH MEMO (3-Panel Simon Memory -> Tactical / Drain / Buff moves)
 * ========================================================================== */

const MEMO_ROUNDS = 5;
const PANEL_SYMS = ['◀', '●', '▶'] as const;

export const FlashMemoGame: React.FC<CommonGameProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [round, setRound] = useState(1);
  const [seq, setSeq] = useState<number[]>(() => [
    Math.floor(Math.random() * 3),
    Math.floor(Math.random() * 3),
  ]);
  const [mode, setMode] = useState<'SHOW' | 'INPUT' | 'PAUSE'>('SHOW');
  const [litPanel, setLitPanel] = useState<number | null>(null);
  const [inputIdx, setInputIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [banner, setBanner] = useState('WATCH');
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const scoreRef = useRef(0);
  const reportedRef = useRef(false);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const finish = useCallback(() => {
    clearTimers();
    setOver(true);
    if (!reportedRef.current) {
      reportedRef.current = true;
      const res = onComplete(scoreRef.current);
      setReward(res);
      playSfx(res.move || res.leveledUp ? 'get' : scoreRef.current >= 8 ? 'confirm' : 'lose');
    }
  }, [clearTimers, onComplete]);

  // Play back the flash sequence whenever entering SHOW
  useEffect(() => {
    if (over || mode !== 'SHOW') return;
    clearTimers();
    setBanner('WATCH');
    setLitPanel(null);

    const stepGap = Math.max(420, 620 - round * 35);
    const onDur = Math.max(240, 360 - round * 20);
    const memoSfx: SfxName[] = ['memo0', 'memo1', 'memo2'];

    seq.forEach((panel, i) => {
      const tOn = setTimeout(() => {
        setLitPanel(panel);
        playSfx(memoSfx[panel] ?? 'memo0');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }, 360 + i * stepGap);
      const tOff = setTimeout(() => {
        setLitPanel(null);
      }, 360 + i * stepGap + onDur);
      timersRef.current.push(tOn, tOff);
    });

    const tDone = setTimeout(() => {
      setLitPanel(null);
      setInputIdx(0);
      setBanner('INPUT!');
      setMode('INPUT');
    }, 360 + seq.length * stepGap + 120);
    timersRef.current.push(tDone);

    return clearTimers;
  }, [clearTimers, mode, over, round, seq]);

  const handlePressPanel = useCallback(
    (panel: number) => {
      if (over || mode !== 'INPUT') return;
      setLitPanel(panel);
      const tOff = setTimeout(() => setLitPanel(null), 160);
      timersRef.current.push(tOff);

      if (seq[inputIdx] === panel) {
        scoreRef.current += 1;
        setScore(scoreRef.current);
        const memoSfx: SfxName[] = ['memo0', 'memo1', 'memo2'];
        playSfx(memoSfx[panel] ?? 'memo0');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

        if (inputIdx + 1 >= seq.length) {
          setMode('PAUSE');
          setBanner('★ OK!');
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          const tNext = setTimeout(() => {
            if (round >= MEMO_ROUNDS) {
              finish();
            } else {
              playSfx('coin');
              const nextRound = round + 1;
              setRound(nextRound);
              setSeq((prev) => [...prev, Math.floor(Math.random() * 3)]);
              setMode('SHOW');
            }
          }, 560);
          timersRef.current.push(tNext);
        } else {
          setInputIdx((i) => i + 1);
        }
      } else {
        setMode('PAUSE');
        setBanner('✕ MISS!');
        playSfx('miss');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        const tEnd = setTimeout(finish, 600);
        timersRef.current.push(tEnd);
      }
    },
    [finish, inputIdx, mode, over, round, seq]
  );

  useEffect(() => {
    if (over) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'HOME',
        rightLabel: '',
        centerDisabled: !exitReady,
        onCenter: safeExit,
      });
    } else if (mode === 'INPUT') {
      onControlsChange({
        leftLabel: '◀',
        centerLabel: '●',
        rightLabel: '▶',
        onLeft: () => handlePressPanel(0),
        onCenter: () => handlePressPanel(1),
        onRight: () => handlePressPanel(2),
        instantTrigger: true,
      });
    } else {
      onControlsChange({
        leftLabel: '◀',
        centerLabel: '●',
        rightLabel: '▶',
        leftDisabled: true,
        centerDisabled: true,
        rightDisabled: true,
        instantTrigger: true,
      });
    }
  }, [exitReady, handlePressPanel, mode, onControlsChange, over, safeExit]);

  const pose: SpritePose = over
    ? score >= 8 || reward?.move || reward?.leveledUp
      ? 'happy'
      : 'idle1'
    : banner.includes('OK')
      ? 'happy'
      : banner.includes('MISS')
        ? 'hit'
        : 'idle1';
  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`MEMO ${round}/${MEMO_ROUNDS}`}
        right={`SC ${String(score).padStart(2, '0')}`}
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>{round >= MEMO_ROUNDS && score >= 15 ? 'PERFECT!' : 'FINISH'}</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score} / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <View style={styles.centerBody}>
          <Text style={styles.bigResult}>{banner}</Text>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />

          <View style={styles.panelRow}>
            {[0, 1, 2].map((idx) => {
              const lit = litPanel === idx;
              return (
                <Pressable
                  key={idx}
                  style={[styles.memoPanel, lit && styles.memoPanelLit]}
                  onPressIn={() => handlePressPanel(idx)}
                >
                  <Text style={[styles.memoSym, lit && styles.inv]}>
                    {PANEL_SYMS[idx]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.symbolHint}>
            {mode === 'INPUT' ? `${inputIdx}/${seq.length}` : `●×${seq.length}`}
          </Text>
        </View>
      )}
    </View>
  );
};

/* ============================================================================
 * GAME 6: RAPID RUSH (7-Second Power Mash Charge -> Multi-Hit / Heavy Recoil)
 * ========================================================================== */

const RUSH_DURATION_MS = 7000;
const RUSH_MAX_TAPS = 44;

export const RapidRushGame: React.FC<CommonGameProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [taps, setTaps] = useState(0);
  const [remainMs, setRemainMs] = useState(RUSH_DURATION_MS);
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const tapsRef = useRef(0);
  const reportedRef = useRef(false);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const computeScore = (n: number) => Math.min(16, Math.floor(n / 2.6));

  useEffect(() => {
    if (over) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const left = Math.max(0, RUSH_DURATION_MS - (Date.now() - start));
      setRemainMs(left);
      if (left <= 0) {
        clearInterval(timer);
        setOver(true);
        if (!reportedRef.current) {
          reportedRef.current = true;
          const finalSc = computeScore(tapsRef.current);
          const res = onComplete(finalSc);
          setReward(res);
          playSfx(res.move || res.leveledUp ? 'get' : finalSc >= 8 ? 'confirm' : 'lose');
        }
      }
    }, 60);
    return () => clearInterval(timer);
  }, [onComplete, over]);

  const mash = useCallback(() => {
    if (over) return;
    tapsRef.current += 1;
    setTaps(tapsRef.current);
    if (tapsRef.current % 2 === 1) {
      playSfx('btn');
    }
    if (tapsRef.current % 4 === 0) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
        leftLabel: 'RUSH',
        centerLabel: 'RUSH!',
        rightLabel: 'RUSH',
        onLeft: mash,
        onCenter: mash,
        onRight: mash,
        instantTrigger: true,
      });
    }
  }, [exitReady, mash, onControlsChange, over, safeExit]);

  const score = computeScore(taps);
  const pose: SpritePose = over
    ? score >= 8 || reward?.move || reward?.leveledUp
      ? 'happy'
      : 'idle1'
    : taps % 2 === 1
      ? 'attack'
      : 'idle2';
  const sprite = buildCharacterSprite(character.genes, pose, character.palmSigil);

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`RUSH ${(remainMs / 1000).toFixed(1)}S`}
        right={`×${String(taps).padStart(2, '0')}`}
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>{score >= 12 ? 'MAX POWER!' : 'FINISH'}</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score}/16 / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <Pressable style={styles.centerBody} onPressIn={mash}>
          <Text style={styles.bigResult}>TAP!! ×{taps}</Text>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.battle} gap={0.5} />
          <View style={styles.rushMeterWrap}>
            <LcdBar
              label="PWR"
              value={Math.min(RUSH_MAX_TAPS, taps)}
              max={RUSH_MAX_TAPS}
              segments={14}
              height={12}
            />
          </View>
        </Pressable>
      )}
    </View>
  );
};

/* ============================================================================
 * GAME 7: GUARD CLASH (8-Round Directional Parry -> Fortress / Counter moves)
 * ========================================================================== */

const GUARD_ROUNDS = 8;
const GUARD_DIRS = ['◀', '▼', '▶'] as const;

export const GuardClashGame: React.FC<CommonGameProps> = ({
  character,
  bestScore,
  onComplete,
  onExit,
  onControlsChange,
}) => {
  const [round, setRound] = useState(1);
  const [targetDir, setTargetDir] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [feedback, setFeedback] = useState('READY');
  const [pose, setPose] = useState<SpritePose>('idle1');
  const [over, setOver] = useState(false);
  const [reward, setReward] = useState<MinigameReward | null>(null);

  const scoreRef = useRef(0);
  const activeDirRef = useRef<number | null>(null);
  const lockedRef = useRef(true);
  const reportedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitReady = useResultExitReady(over);

  const safeExit = useCallback(() => {
    if (exitReady) onExit();
  }, [exitReady, onExit]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const advanceRound = useCallback(
    (curRound: number) => {
      if (curRound >= GUARD_ROUNDS) {
        setOver(true);
        if (!reportedRef.current) {
          reportedRef.current = true;
          const res = onComplete(scoreRef.current);
          setReward(res);
          playSfx(res.move || res.leveledUp ? 'get' : scoreRef.current >= 8 ? 'confirm' : 'lose');
        }
      } else {
        setRound(curRound + 1);
      }
    },
    [onComplete]
  );

  // Schedule telegraph + parry window for each round
  useEffect(() => {
    if (over) return;
    clearTimer();
    lockedRef.current = true;
    activeDirRef.current = null;
    setTargetDir(null);
    setPose('idle1');
    setFeedback('...');

    const delay = 420 + Math.floor(Math.random() * 480);
    const windowMs = Math.max(540, 860 - round * 38);

    timerRef.current = setTimeout(() => {
      const dir = Math.floor(Math.random() * 3);
      activeDirRef.current = dir;
      lockedRef.current = false;
      setTargetDir(dir);
      setFeedback('GUARD!');
      playSfx('pulse');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

      timerRef.current = setTimeout(() => {
        if (!lockedRef.current) {
          lockedRef.current = true;
          activeDirRef.current = null;
          setTargetDir(null);
          setFeedback('✕ HIT!');
          setPose('hit');
          playSfx('hit');
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          timerRef.current = setTimeout(() => advanceRound(round), 460);
        }
      }, windowMs);
    }, delay);

    return clearTimer;
  }, [advanceRound, clearTimer, over, round]);

  const parry = useCallback(
    (dir: number) => {
      if (over || lockedRef.current) return;
      lockedRef.current = true;
      clearTimer();

      const expected = activeDirRef.current;
      activeDirRef.current = null;
      setTargetDir(null);

      if (dir === expected) {
        scoreRef.current += 2;
        setScore(scoreRef.current);
        setFeedback('★ PARRY! +2');
        setPose('attack');
        playSfx('super');
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      } else {
        setFeedback('✕ MISS!');
        setPose('hit');
        playSfx('miss');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }

      timerRef.current = setTimeout(() => advanceRound(round), 460);
    },
    [advanceRound, clearTimer, over, round]
  );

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
        centerLabel: '▼',
        rightLabel: '▶',
        onLeft: () => parry(0),
        onCenter: () => parry(1),
        onRight: () => parry(2),
        instantTrigger: true,
      });
    }
  }, [exitReady, onControlsChange, over, parry, safeExit]);

  const sprite = buildCharacterSprite(
    character.genes,
    over ? (score >= 8 || reward?.move || reward?.leveledUp ? 'happy' : 'idle1') : pose,
    character.palmSigil
  );

  return (
    <View style={styles.root}>
      <LcdHeader
        left={`GUARD ${round}/${GUARD_ROUNDS}`}
        right={`SC ${String(score).padStart(2, '0')}`}
      />

      {over ? (
        <>
          <Pressable style={styles.resultBox} onPress={safeExit}>
            <Text style={styles.bigResult}>{score >= 12 ? 'IRON WALL!' : 'FINISH'}</Text>
            <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />
            <Text style={styles.scoreSummary}>
              SC {score}/16 / HI {Math.max(bestScore, score)}
            </Text>
            <DropBanner move={reward?.move ?? null} />
          </Pressable>
          <RewardFooter reward={reward} />
        </>
      ) : (
        <View style={styles.centerBody}>
          <Text style={styles.bigResult}>{feedback}</Text>
          <LcdMatrix grid={sprite} pixelSize={SPRITE_PX.card} gap={0.5} />

          <View style={styles.panelRow}>
            {[0, 1, 2].map((idx) => {
              const danger = targetDir === idx;
              return (
                <Pressable
                  key={idx}
                  style={[styles.memoPanel, danger && styles.memoPanelLit]}
                  onPressIn={() => parry(idx)}
                >
                  <Text style={[styles.memoSym, danger && styles.inv]}>
                    {danger ? `! ${GUARD_DIRS[idx]} !` : GUARD_DIRS[idx]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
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
  runnerStage: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: LCD_SPACE.md,
  },
  runnerProgress: {
    width: '100%',
  },
  runnerGrid: {
    width: '100%',
    gap: 8,
  },
  runnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
  },
  runnerCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  runnerGround: {
    height: LCD_BORDER,
    backgroundColor: LCD.screenInk,
  },
  cellDot: {
    width: 3,
    height: 3,
    backgroundColor: LCD.screenGhost,
  },
  centerBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: LCD_SPACE.md,
  },
  panelRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 8,
  },
  memoPanel: {
    flex: 1,
    height: 54,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memoPanelLit: {
    backgroundColor: LCD.screenInk,
  },
  memoSym: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  rushMeterWrap: {
    width: '100%',
  },
  symbolHint: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenMid,
    textAlign: 'center',
  },
  inv: {
    color: LCD.screenBg,
  },
});
