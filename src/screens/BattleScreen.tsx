import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LcdMatrix } from '../components/LcdMatrix';
import { LcdBar } from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import { totalStats } from '../engine/characterGenerator';
import {
  formatMoveSpec,
  getMoveById,
  getMoveEffectiveness,
  getRivalMoves,
  getStarterMoves,
  stageMultiplier,
  STRUGGLE_MOVE,
  TYPE_MARK,
} from '../engine/moves';
import { buildCharacterSprite, LCD_ICONS } from '../engine/spriteRenderer';
import { playSfx, type SfxName } from '../engine/soundEngine';
import {
  advanceOnlineTurn,
  finishOnlineRoom,
  submitTurnMove,
  subscribeToBattleRoom,
  type OnlineMatchSession,
} from '../services/matchService';
import {
  LCD,
  LCD_BORDER,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
  SPRITE_PX,
} from '../theme/lcd';
import type {
  HandArchetype,
  MoveDef,
  PalmateCharacter,
  PalmateStats,
  RivalRecord,
  SpritePose,
  StatKey,
} from '../types/palmate';

type BattlePhase = 'CHOOSE' | 'WAIT_FOE' | 'ANIMATE' | 'RESULT';

/** Deterministic seeded PRNG so Host & Guest compute 100% identical RNG rolls every turn. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface StatStages {
  atk: number;
  def: number;
  spd: number;
}

interface BattleStepFx {
  attacker?: 'PLAYER' | 'RIVAL';
  target?: 'PLAYER' | 'RIVAL';
  popup?: string;
  shake?: 'light' | 'heavy';
  blinkTarget?: boolean;
  icon?: 'burst' | 'heart' | 'star';
}

interface BattleStep {
  line1: string;
  line2: string;
  pHp: number;
  eHp: number;
  pStages: StatStages;
  eStages: StatStages;
  pPose: SpritePose;
  ePose: SpritePose;
  haptic?: 'light' | 'medium' | 'heavy' | 'warn';
  sfx?: SfxName;
  fx?: BattleStepFx;
  ko?: 'PLAYER' | 'RIVAL';
}

interface BattleScreenProps {
  player: PalmateCharacter;
  rival: RivalRecord;
  onlineSession?: OnlineMatchSession | null;
  onFinish: (won: boolean) => void;
  onExit: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

const ZERO_STAGES: StatStages = { atk: 0, def: 0, spd: 0 };
const STEP_MS = 860;

function clampStage(val: number): number {
  return Math.max(-2, Math.min(2, val));
}

function formatStages(s: StatStages): string {
  const parts: string[] = [];
  if (s.atk !== 0) parts.push(`A${s.atk > 0 ? `+${s.atk}` : s.atk}`);
  if (s.def !== 0) parts.push(`D${s.def > 0 ? `+${s.def}` : s.def}`);
  if (s.spd !== 0) parts.push(`S${s.spd > 0 ? `+${s.spd}` : s.spd}`);
  return parts.join(' ');
}

function statName(stat: StatKey): string {
  if (stat === 'atk') return 'ATK';
  if (stat === 'def') return 'DEF';
  return 'SPD';
}

function effectiveMovePower(move: MoveDef, bpm: number): number {
  if (!move.scalesWithBpm) return move.power;
  const bonus = Math.max(0, Math.min(8, Math.round((bpm - 60) * 0.14)));
  return move.power + bonus;
}

function pickRivalMoveIndex(
  moves: MoveDef[],
  pps: number[],
  rivalHp: number,
  rivalMaxHp: number,
  rivalArch: HandArchetype,
  playerArch: HandArchetype,
  eStages: StatStages,
  pStages: StatStages
): number {
  const available: number[] = [];
  for (let i = 0; i < moves.length; i++) {
    if ((pps[i] ?? 0) > 0) available.push(i);
  }
  if (available.length === 0) return -1;

  const hpRatio = rivalHp / Math.max(1, rivalMaxHp);
  let bestIdx = available[0];
  let bestScore = -999;

  for (const idx of available) {
    const m = moves[idx];
    let score = Math.random() * 6.5;

    if (m.kind === 'ATK') {
      const eff = getMoveEffectiveness(m.type, playerArch).mult;
      const stab = m.type === rivalArch ? 1.15 : 1.0;
      const avgHits = m.hits ? (m.hits[0] + m.hits[1]) * 0.5 : 1;
      const critBonus = m.highCrit ? 1.15 : 1.0;
      const prioBonus = m.priority && m.priority > 0 ? 1.1 : 1.0;
      const drainBonus = m.drainRatio && hpRatio < 0.65 ? 1.25 : 1.0;
      score += m.power * avgHits * eff * stab * critBonus * prioBonus * drainBonus * (m.accuracy / 100);
    } else if (m.kind === 'HEAL') {
      score += hpRatio < 0.45 ? 24 : hpRatio < 0.68 ? 11 : -18;
    } else if (m.kind === 'BUFF' && m.statEffect) {
      const cur = eStages[m.statEffect.stat];
      score += cur >= 2 ? -20 : cur === 1 ? 6 : 13;
    } else if (m.kind === 'DEBUFF' && m.statEffect) {
      const cur = pStages[m.statEffect.stat];
      score += cur <= -2 ? -20 : cur === -1 ? 6 : 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}

interface ActionContext {
  side: 'PLAYER' | 'RIVAL';
  move: MoveDef;
  actorName: string;
  targetName: string;
  actorStats: PalmateStats;
  targetStats: PalmateStats;
  actorArch: HandArchetype;
  targetArch: HandArchetype;
  actorBpm: number;
  actorVitGene: number;
}

interface TurnSimState {
  pHp: number;
  eHp: number;
  pStages: StatStages;
  eStages: StatStages;
}

function appendActionSteps(
  steps: BattleStep[],
  sim: TurnSimState,
  ctx: ActionContext,
  pMaxHp: number,
  eMaxHp: number,
  rng: () => number
) {
  const isPlayer = ctx.side === 'PLAYER';
  const actorStages = isPlayer ? sim.pStages : sim.eStages;
  const targetStages = isPlayer ? sim.eStages : sim.pStages;
  const header = `${ctx.actorName} ▶ ${ctx.move.name}`;

  // Accuracy check
  if (!ctx.move.neverMiss && rng() * 100 >= ctx.move.accuracy) {
    steps.push({
      line1: header,
      line2: '✕ MISS!',
      pHp: sim.pHp,
      eHp: sim.eHp,
      pStages: { ...sim.pStages },
      eStages: { ...sim.eStages },
      pPose: isPlayer ? 'attack' : 'idle2',
      ePose: isPlayer ? 'idle2' : 'attack',
      haptic: 'light',
      sfx: 'miss',
      fx: {
        attacker: ctx.side,
        target: isPlayer ? 'RIVAL' : 'PLAYER',
        popup: 'MISS',
      },
    });
    return;
  }

  // Attack resolution
  if (ctx.move.kind === 'ATK') {
    const basePower = effectiveMovePower(ctx.move, ctx.actorBpm);
    const atkVal = ctx.actorStats.atk * stageMultiplier(actorStages.atk);
    const defVal = ctx.targetStats.def * stageMultiplier(targetStages.def);
    const eff = getMoveEffectiveness(ctx.move.type, ctx.targetArch);
    const stab = ctx.move.type === ctx.actorArch ? 1.15 : 1.0;
    const baseCrit = 0.08 + (ctx.actorVitGene & 7) * 0.015;
    const critChance = ctx.move.highCrit ? Math.min(0.45, baseCrit * 2.5) : baseCrit;
    const hitCount = ctx.move.hits
      ? ctx.move.hits[0] +
        Math.floor(rng() * (ctx.move.hits[1] - ctx.move.hits[0] + 1))
      : 1;

    let dmg = 0;
    let anyCrit = false;
    for (let h = 0; h < hitCount; h++) {
      const crit = rng() < critChance;
      if (crit) anyCrit = true;
      const variance = 0.92 + rng() * 0.16;
      const raw =
        basePower *
        0.58 *
        ((atkVal + 4) / (defVal + 4)) *
        eff.mult *
        stab *
        (crit ? 1.4 : 1.0) *
        variance;
      dmg += Math.max(2, Math.round(raw));
    }

    if (isPlayer) {
      sim.eHp = Math.max(0, sim.eHp - dmg);
    } else {
      sim.pHp = Math.max(0, sim.pHp - dmg);
    }

    let detail = hitCount > 1 ? `×${hitCount} HIT!  -${dmg} HP` : `-${dmg} HP`;
    if (anyCrit) {
      detail = hitCount > 1 ? `★ ×${hitCount} CRIT! -${dmg}` : `★ CRIT!  -${dmg} HP`;
    } else if (eff.label === 'SUPER') {
      detail = hitCount > 1 ? `▲ ×${hitCount} SUPER! -${dmg}` : `▲ SUPER!  -${dmg} HP`;
    } else if (eff.label === 'RESIST') {
      detail = hitCount > 1 ? `▼ ×${hitCount} RESIST -${dmg}` : `▼ RESIST  -${dmg} HP`;
    }

    steps.push({
      line1: header,
      line2: detail,
      pHp: sim.pHp,
      eHp: sim.eHp,
      pStages: { ...sim.pStages },
      eStages: { ...sim.eStages },
      pPose: isPlayer ? 'attack' : 'hit',
      ePose: isPlayer ? 'hit' : 'attack',
      haptic: isPlayer ? (anyCrit || eff.label === 'SUPER' ? 'heavy' : 'medium') : 'warn',
      sfx: anyCrit || eff.label === 'SUPER' ? 'super' : 'hit',
      fx: {
        attacker: ctx.side,
        target: isPlayer ? 'RIVAL' : 'PLAYER',
        popup: anyCrit ? `★-${dmg}` : eff.label === 'SUPER' ? `▲-${dmg}` : `-${dmg}`,
        shake: anyCrit || eff.label === 'SUPER' ? 'heavy' : 'light',
        blinkTarget: true,
        icon: anyCrit ? 'star' : 'burst',
      },
    });

    // HP Drain recovery
    if (ctx.move.drainRatio && ctx.move.drainRatio > 0) {
      const maxHp = isPlayer ? pMaxHp : eMaxHp;
      const before = isPlayer ? sim.pHp : sim.eHp;
      const heal = Math.max(2, Math.round(dmg * ctx.move.drainRatio));
      const after = Math.min(maxHp, before + heal);
      const actual = after - before;
      if (actual > 0) {
        if (isPlayer) sim.pHp = after;
        else sim.eHp = after;
        steps.push({
          line1: `${ctx.actorName}  DRAIN`,
          line2: `+♥ ${actual} HP`,
          pHp: sim.pHp,
          eHp: sim.eHp,
          pStages: { ...sim.pStages },
          eStages: { ...sim.eStages },
          pPose: isPlayer ? 'happy' : 'idle1',
          ePose: isPlayer ? 'idle1' : 'happy',
          haptic: 'light',
          sfx: 'heal',
          fx: {
            target: ctx.side,
            popup: `+♥${actual}`,
            icon: 'heart',
          },
        });
      }
    }

    // Recoil damage
    if (ctx.move.recoilRatio && ctx.move.recoilRatio > 0) {
      const recoil = Math.max(2, Math.round(dmg * ctx.move.recoilRatio));
      if (isPlayer) {
        sim.pHp = Math.max(0, sim.pHp - recoil);
      } else {
        sim.eHp = Math.max(0, sim.eHp - recoil);
      }
      steps.push({
        line1: `${ctx.actorName}  RECOIL`,
        line2: `-${recoil} HP`,
        pHp: sim.pHp,
        eHp: sim.eHp,
        pStages: { ...sim.pStages },
        eStages: { ...sim.eStages },
        pPose: isPlayer ? 'hit' : 'idle1',
        ePose: isPlayer ? 'idle1' : 'hit',
        haptic: 'light',
        sfx: 'hit',
        fx: {
          target: ctx.side,
          popup: `-${recoil}`,
          shake: 'light',
          blinkTarget: true,
        },
      });
    }

    // Secondary stat effect on attack
    const targetAlive = isPlayer ? sim.eHp > 0 : sim.pHp > 0;
    const actorAlive = isPlayer ? sim.pHp > 0 : sim.eHp > 0;
    if (targetAlive && actorAlive && ctx.move.statEffect) {
      const chance = ctx.move.statEffect.chance ?? 1;
      if (rng() < chance) {
        applyStatEffectStep(steps, sim, ctx, ctx.move.statEffect, false);
      }
    }
    return;
  }

  // Heal resolution
  if (ctx.move.kind === 'HEAL') {
    const maxHp = isPlayer ? pMaxHp : eMaxHp;
    const before = isPlayer ? sim.pHp : sim.eHp;
    const ratio = ctx.move.healRatio ?? 0.35;
    const gain = Math.max(4, Math.round(maxHp * ratio));
    const after = Math.min(maxHp, before + gain);
    const actual = after - before;

    if (isPlayer) {
      sim.pHp = after;
    } else {
      sim.eHp = after;
    }

    steps.push({
      line1: header,
      line2: actual > 0 ? `+♥ ${actual} HP` : '♥ MAX!',
      pHp: sim.pHp,
      eHp: sim.eHp,
      pStages: { ...sim.pStages },
      eStages: { ...sim.eStages },
      pPose: isPlayer ? 'happy' : 'idle1',
      ePose: isPlayer ? 'idle1' : 'happy',
      haptic: 'light',
      sfx: 'heal',
      fx: {
        target: ctx.side,
        popup: actual > 0 ? `+♥${actual}` : 'MAX',
        icon: 'heart',
      },
    });

    if (ctx.move.statEffect) {
      applyStatEffectStep(steps, sim, ctx, ctx.move.statEffect, false);
    }
    return;
  }

  // Pure BUFF / DEBUFF resolution
  if (ctx.move.statEffect) {
    applyStatEffectStep(steps, sim, ctx, ctx.move.statEffect, true);
  }
}

function applyStatEffectStep(
  steps: BattleStep[],
  sim: TurnSimState,
  ctx: ActionContext,
  effect: NonNullable<MoveDef['statEffect']>,
  includeHeader: boolean
) {
  const isPlayer = ctx.side === 'PLAYER';
  const affectPlayer =
    (isPlayer && effect.target === 'self') ||
    (!isPlayer && effect.target === 'enemy');

  const bag = affectPlayer ? sim.pStages : sim.eStages;
  const before = bag[effect.stat];
  const after = clampStage(before + effect.delta);
  bag[effect.stat] = after;

  const targetLabel =
    effect.target === 'self' ? ctx.actorName : ctx.targetName;
  const sName = statName(effect.stat);
  let msg = '';
  if (after === before) {
    msg = `${targetLabel}  ${sName} LIMIT!`;
  } else if (effect.delta >= 2) {
    msg = `${targetLabel}  ${sName} ↑↑`;
  } else if (effect.delta === 1) {
    msg = `${targetLabel}  ${sName} ↑`;
  } else if (effect.delta <= -2) {
    msg = `${targetLabel}  ${sName} ↓↓`;
  } else {
    msg = `${targetLabel}  ${sName} ↓`;
  }

  steps.push({
    line1: includeHeader ? `${ctx.actorName} ▶ ${ctx.move.name}` : msg,
    line2: includeHeader ? msg : effect.delta > 0 ? '▲ UP!' : '▼ DOWN!',
    pHp: sim.pHp,
    eHp: sim.eHp,
    pStages: { ...sim.pStages },
    eStages: { ...sim.eStages },
    pPose: affectPlayer ? (effect.delta > 0 ? 'happy' : 'hit') : 'idle1',
    ePose: !affectPlayer ? (effect.delta > 0 ? 'happy' : 'hit') : 'idle1',
    haptic: 'light',
    sfx: effect.delta > 0 ? 'buff' : 'debuff',
    fx: {
      target: affectPlayer ? 'PLAYER' : 'RIVAL',
      popup:
        after === before
          ? 'LIMIT'
          : `${sName}${effect.delta >= 2 ? '↑↑' : effect.delta === 1 ? '↑' : effect.delta <= -2 ? '↓↓' : '↓'}`,
      icon: effect.delta > 0 ? 'star' : undefined,
    },
  });
}

export const BattleScreen: React.FC<BattleScreenProps> = ({
  player,
  rival,
  onlineSession = null,
  onFinish,
  onExit,
  onControlsChange,
}) => {
  const pStats = useMemo(() => totalStats(player), [player]);
  const eStats = rival.stats;

  const playerMoves = useMemo<MoveDef[]>(() => {
    const ids =
      player.equippedMoves && player.equippedMoves.length > 0
        ? player.equippedMoves
        : getStarterMoves(player.archetype);
    return ids.slice(0, 4).map(getMoveById);
  }, [player.archetype, player.equippedMoves]);

  const rivalMoves = useMemo<MoveDef[]>(() => {
    const ids =
      rival.equippedMoves && rival.equippedMoves.length > 0
        ? rival.equippedMoves
        : getRivalMoves(rival.archetype, rival.genes);
    return ids.slice(0, 4).map(getMoveById);
  }, [rival.archetype, rival.equippedMoves, rival.genes]);

  const [pHp, setPHp] = useState(pStats.hp);
  const [eHp, setEHp] = useState(eStats.hp);
  const [shownPHp, setShownPHp] = useState(pStats.hp);
  const [shownEHp, setShownEHp] = useState(eStats.hp);
  const [pStages, setPStages] = useState<StatStages>(ZERO_STAGES);
  const [eStages, setEStages] = useState<StatStages>(ZERO_STAGES);
  const [pPps, setPPps] = useState<number[]>(() => playerMoves.map((m) => m.pp));
  const [ePps, setEPps] = useState<number[]>(() => rivalMoves.map((m) => m.pp));

  // Battle animation juice states (lunge, hit blink, screen shake, floating popups)
  const [stageShake, setStageShake] = useState({ x: 0, y: 0 });
  const [pLunge, setPLunge] = useState({ x: 0, y: 0 });
  const [eLunge, setELunge] = useState({ x: 0, y: 0 });
  const [pBlinkHide, setPBlinkHide] = useState(false);
  const [eBlinkHide, setEBlinkHide] = useState(false);
  const [pPopup, setPPopup] = useState<{ text: string; icon?: 'burst' | 'heart' | 'star' } | null>(null);
  const [ePopup, setEPopup] = useState<{ text: string; icon?: 'burst' | 'heart' | 'star' } | null>(null);
  const fxTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const [phase, setPhase] = useState<BattlePhase>('CHOOSE');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [pPose, setPPose] = useState<SpritePose>('idle1');
  const [ePose, setEPose] = useState<SpritePose>('idle1');

  const [dialogue, setDialogue] = useState<{ line1: string; line2: string }>({
    line1: `VS ${rival.name}`,
    line2: 'SELECT WAZA',
  });
  const [winner, setWinner] = useState<'PLAYER' | 'RIVAL' | null>(null);

  const stepQueueRef = useRef<BattleStep[]>([]);
  const stepIdxRef = useRef(0);
  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportedRef = useRef(false);

  // Latest state refs for deterministic live online turn resolution
  const pHpRef = useRef(pHp);
  const eHpRef = useRef(eHp);
  const pStagesRef = useRef(pStages);
  const eStagesRef = useRef(eStages);
  const phaseRef = useRef(phase);
  pHpRef.current = pHp;
  eHpRef.current = eHp;
  pStagesRef.current = pStages;
  eStagesRef.current = eStages;
  phaseRef.current = phase;

  const onlineTurnRef = useRef(1);
  const resolvedTurnRef = useRef(0);

  const clearFxTimers = useCallback(() => {
    for (const t of fxTimersRef.current) clearTimeout(t);
    fxTimersRef.current = [];
    setStageShake({ x: 0, y: 0 });
    setPLunge({ x: 0, y: 0 });
    setELunge({ x: 0, y: 0 });
    setPBlinkHide(false);
    setEBlinkHide(false);
    setPPopup(null);
    setEPopup(null);
  }, []);

  const clearStepTimer = useCallback(() => {
    if (stepTimerRef.current) {
      clearTimeout(stepTimerRef.current);
      stepTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearStepTimer();
      clearFxTimers();
    };
  }, [clearFxTimers, clearStepTimer]);

  // Smooth GB-style HP bar drain / refill animation
  useEffect(() => {
    if (shownPHp === pHp && shownEHp === eHp) return;
    const id = setInterval(() => {
      setShownPHp((cur) => (cur === pHp ? cur : cur > pHp ? cur - 1 : cur + 1));
      setShownEHp((cur) => (cur === eHp ? cur : cur > eHp ? cur - 1 : cur + 1));
    }, 22);
    return () => clearInterval(id);
  }, [eHp, pHp, shownEHp, shownPHp]);

  const triggerStepFx = useCallback(
    (fx?: BattleStepFx) => {
      clearFxTimers();
      if (!fx) return;

      const schedule = (fn: () => void, ms: number) => {
        const id = setTimeout(fn, ms);
        fxTimersRef.current.push(id);
      };

      // Attacker forward lunge
      if (fx.attacker === 'PLAYER') {
        setPLunge({ x: 14, y: -4 });
        schedule(() => setPLunge({ x: 0, y: 0 }), 210);
      } else if (fx.attacker === 'RIVAL') {
        setELunge({ x: -14, y: 4 });
        schedule(() => setELunge({ x: 0, y: 0 }), 210);
      }

      // Stage impact shake
      if (fx.shake) {
        const seq =
          fx.shake === 'heavy'
            ? [
                { x: -8, y: 3 },
                { x: 8, y: -3 },
                { x: -6, y: 2 },
                { x: 6, y: -2 },
                { x: -3, y: 1 },
                { x: 0, y: 0 },
              ]
            : [
                { x: -4, y: 1 },
                { x: 4, y: -1 },
                { x: -2, y: 0 },
                { x: 0, y: 0 },
              ];
        seq.forEach((pt, idx) => schedule(() => setStageShake(pt), idx * 45));
      }

      // Classic Game Boy 3-flash hit blink on defender
      if (fx.blinkTarget && fx.target) {
        const setBlink = fx.target === 'PLAYER' ? setPBlinkHide : setEBlinkHide;
        [0, 120, 240].forEach((t) => {
          schedule(() => setBlink(true), t);
          schedule(() => setBlink(false), t + 65);
        });
      }

      // Floating damage / heal / buff popup badge
      if (fx.popup && fx.target) {
        const setPop = fx.target === 'PLAYER' ? setPPopup : setEPopup;
        setPop({ text: fx.popup, icon: fx.icon });
        schedule(() => setPop(null), 680);
      }
    },
    [clearFxTimers]
  );

  // Idle sprite breathing during CHOOSE & WAIT_FOE
  useEffect(() => {
    if (phase !== 'CHOOSE' && phase !== 'WAIT_FOE') return;
    const beatMs = Math.max(
      360,
      Math.min(640, Math.round(30000 / Math.max(52, player.bio.bpm)))
    );
    const id = setInterval(() => {
      setPPose((p) => (p === 'idle1' ? 'idle2' : 'idle1'));
      setEPose((p) => (p === 'idle1' ? 'idle2' : 'idle1'));
    }, beatMs);
    return () => clearInterval(id);
  }, [phase, player.bio.bpm]);

  const applyStepAndScheduleNext = useCallback(
    (index: number) => {
      clearStepTimer();
      const queue = stepQueueRef.current;

      if (index >= queue.length) {
        setPPose('idle1');
        setEPose('idle1');
        if (onlineSession) {
          const finishedTurn = resolvedTurnRef.current;
          onlineTurnRef.current = finishedTurn + 1;
          if (onlineSession.role === 'host') {
            advanceOnlineTurn(onlineSession.roomId, finishedTurn);
          }
        }
        setPhase('CHOOSE');
        return;
      }

      stepIdxRef.current = index;
      const step = queue[index];

      setPHp(step.pHp);
      setEHp(step.eHp);
      setPStages(step.pStages);
      setEStages(step.eStages);
      setPPose(step.pPose);
      setEPose(step.ePose);
      setDialogue({ line1: step.line1, line2: step.line2 });
      triggerStepFx(step.fx);

      if (step.sfx) {
        playSfx(step.sfx);
      }

      if (step.haptic === 'heavy') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      } else if (step.haptic === 'medium') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      } else if (step.haptic === 'warn') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      } else if (step.haptic === 'light') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      if (step.ko) {
        const playerWon = step.ko === 'RIVAL';
        setWinner(playerWon ? 'PLAYER' : 'RIVAL');
        setPhase('RESULT');
        if (onlineSession && onlineSession.role === 'host') {
          const winSide = playerWon ? 'host' : 'guest';
          finishOnlineRoom(onlineSession.roomId, winSide);
        }
        if (!reportedRef.current) {
          reportedRef.current = true;
          onFinish(playerWon);
        }
        return;
      }

      stepTimerRef.current = setTimeout(() => {
        applyStepAndScheduleNext(index + 1);
      }, STEP_MS);
    },
    [clearStepTimer, onFinish, onlineSession, triggerStepFx]
  );

  const advanceStepNow = useCallback(() => {
    if (phase !== 'ANIMATE') return;
    applyStepAndScheduleNext(stepIdxRef.current + 1);
  }, [applyStepAndScheduleNext, phase]);

  const resolveTurnMoves = useCallback(
    (pMove: MoveDef, eMove: MoveDef, rng: () => number, isHostCanonical?: boolean) => {
      const curPHp = pHpRef.current;
      const curEHp = eHpRef.current;
      const curPStages = pStagesRef.current;
      const curEStages = eStagesRef.current;

      const pPrio = pMove.priority ?? 0;
      const ePrio = eMove.priority ?? 0;
      const pEffSpd = pStats.spd * stageMultiplier(curPStages.spd);
      const eEffSpd = eStats.spd * stageMultiplier(curEStages.spd);

      // Canonical Host-first RNG coin-flip on speed ties guarantees 100% identical turn order on both devices!
      let playerFirst: boolean;
      if (pPrio !== ePrio) {
        playerFirst = pPrio > ePrio;
      } else if (pEffSpd !== eEffSpd) {
        playerFirst = pEffSpd > eEffSpd;
      } else {
        const coin = rng() < 0.5;
        playerFirst = isHostCanonical === undefined ? coin : isHostCanonical ? coin : !coin;
      }

      const pCtx: ActionContext = {
        side: 'PLAYER',
        move: pMove,
        actorName: player.name,
        targetName: rival.name,
        actorStats: pStats,
        targetStats: eStats,
        actorArch: player.archetype,
        targetArch: rival.archetype,
        actorBpm: player.bio.bpm,
        actorVitGene: player.genes.vitGene,
      };
      const eCtx: ActionContext = {
        side: 'RIVAL',
        move: eMove,
        actorName: rival.name,
        targetName: player.name,
        actorStats: eStats,
        targetStats: pStats,
        actorArch: rival.archetype,
        targetArch: player.archetype,
        actorBpm: rival.bio.bpm,
        actorVitGene: rival.genes.vitGene,
      };

      const sim: TurnSimState = {
        pHp: curPHp,
        eHp: curEHp,
        pStages: { ...curPStages },
        eStages: { ...curEStages },
      };

      const steps: BattleStep[] = [];
      const order = playerFirst ? [pCtx, eCtx] : [eCtx, pCtx];

      for (const actor of order) {
        const actorAlive = actor.side === 'PLAYER' ? sim.pHp > 0 : sim.eHp > 0;
        const targetAlive = actor.side === 'PLAYER' ? sim.eHp > 0 : sim.pHp > 0;
        if (!actorAlive || !targetAlive) break;

        appendActionSteps(steps, sim, actor, pStats.hp, eStats.hp, rng);

        if (sim.eHp <= 0) {
          steps.push({
            line1: `${rival.name}  K.O.!`,
            line2: '★ WIN!  +1',
            pHp: sim.pHp,
            eHp: 0,
            pStages: { ...sim.pStages },
            eStages: { ...sim.eStages },
            pPose: 'happy',
            ePose: 'hit',
            haptic: 'heavy',
            sfx: 'get',
            ko: 'RIVAL',
          });
          break;
        }
        if (sim.pHp <= 0) {
          steps.push({
            line1: `${player.name}  K.O.!`,
            line2: '✕ LOSE...',
            pHp: 0,
            eHp: sim.eHp,
            pStages: { ...sim.pStages },
            eStages: { ...sim.eStages },
            pPose: 'hit',
            ePose: 'happy',
            haptic: 'warn',
            sfx: 'lose',
            ko: 'PLAYER',
          });
          break;
        }
      }

      stepQueueRef.current = steps;
      setPhase('ANIMATE');
      applyStepAndScheduleNext(0);
    },
    [
      applyStepAndScheduleNext,
      eStats,
      pStats,
      player.archetype,
      player.bio.bpm,
      player.genes.vitGene,
      player.name,
      rival.archetype,
      rival.bio.bpm,
      rival.genes.vitGene,
      rival.name,
    ]
  );

  // Live Supabase Realtime subscription for ONLINE / ROOM battles
  useEffect(() => {
    if (!onlineSession) return;
    const isHost = onlineSession.role === 'host';
    const resolveMoveById = (id: string) =>
      id === STRUGGLE_MOVE.id ? STRUGGLE_MOVE : getMoveById(id);

    return subscribeToBattleRoom(onlineSession.roomId, (room) => {
      if (room.status === 'finished' && phaseRef.current !== 'ANIMATE' && phaseRef.current !== 'RESULT') {
        const iWon = room.winner_side === onlineSession.role;
        setWinner(iWon ? 'PLAYER' : 'RIVAL');
        setPPose(iWon ? 'happy' : 'hit');
        setEPose(iWon ? 'hit' : 'happy');
        setDialogue({
          line1: iWon ? 'FOE RAN!' : 'MATCH END',
          line2: iWon ? '★ WIN!  +1' : '✕ LOSE...',
        });
        playSfx(iWon ? 'get' : 'lose');
        setPhase('RESULT');
        if (!reportedRef.current) {
          reportedRef.current = true;
          onFinish(iWon);
        }
        return;
      }

      if (
        room.status === 'active' &&
        room.host_move &&
        room.guest_move &&
        room.turn > resolvedTurnRef.current
      ) {
        resolvedTurnRef.current = room.turn;
        onlineTurnRef.current = room.turn;
        const myMove = resolveMoveById(isHost ? room.host_move : room.guest_move);
        const foeMove = resolveMoveById(isHost ? room.guest_move : room.host_move);
        const rng = mulberry32(room.turn_seed ^ Math.imul(room.turn, 2654435761));
        resolveTurnMoves(myMove, foeMove, rng, isHost);
      }
    });
  }, [onFinish, onlineSession, resolveTurnMoves]);

  const hasAnyPlayerPp = pPps.some((pp) => pp > 0);

  const executeMove = useCallback(
    (slotIndex: number) => {
      if (phase !== 'CHOOSE') return;

      let pMove: MoveDef;
      const nextPPps = [...pPps];
      if (!hasAnyPlayerPp) {
        pMove = STRUGGLE_MOVE;
      } else {
        const move = playerMoves[slotIndex];
        if (!move || (nextPPps[slotIndex] ?? 0) <= 0) return;
        pMove = move;
        nextPPps[slotIndex] = Math.max(0, nextPPps[slotIndex] - 1);
      }

      setPPps(nextPPps);

      // Live online / room match: submit move and wait for opponent's move
      if (onlineSession) {
        setDialogue({
          line1: `${player.name} ▶ ${pMove.name}`,
          line2: 'WAIT FOE...',
        });
        setPhase('WAIT_FOE');
        submitTurnMove(
          onlineSession.roomId,
          onlineSession.role,
          onlineTurnRef.current,
          pMove.id
        );
        return;
      }

      // Local CPU battle
      const rivalIdx = pickRivalMoveIndex(
        rivalMoves,
        ePps,
        eHp,
        eStats.hp,
        rival.archetype,
        player.archetype,
        eStages,
        pStages
      );
      const nextEPps = [...ePps];
      let eMove: MoveDef;
      if (rivalIdx < 0) {
        eMove = STRUGGLE_MOVE;
      } else {
        eMove = rivalMoves[rivalIdx];
        nextEPps[rivalIdx] = Math.max(0, nextEPps[rivalIdx] - 1);
      }
      setEPps(nextEPps);
      resolveTurnMoves(pMove, eMove, Math.random);
    },
    [
      eHp,
      ePps,
      eStages,
      eStats.hp,
      hasAnyPlayerPp,
      onlineSession,
      pPps,
      pStages,
      phase,
      player.archetype,
      player.name,
      playerMoves,
      resolveTurnMoves,
      rival.archetype,
      rivalMoves,
    ]
  );

  const handleExitOrRun = useCallback(() => {
    if (onlineSession && phase !== 'RESULT') {
      const otherSide = onlineSession.role === 'host' ? 'guest' : 'host';
      finishOnlineRoom(onlineSession.roomId, otherSide);
    }
    onExit();
  }, [onExit, onlineSession, phase]);

  const cycleMove = useCallback(() => {
    if (phase !== 'CHOOSE' || !hasAnyPlayerPp) return;
    setSelectedIdx((prev) => (prev + 1) % playerMoves.length);
  }, [hasAnyPlayerPp, phase, playerMoves.length]);

  const handleTilePress = useCallback(
    (idx: number) => {
      if (phase !== 'CHOOSE') return;
      if (!hasAnyPlayerPp) {
        executeMove(0);
        return;
      }
      if ((pPps[idx] ?? 0) <= 0) {
        setSelectedIdx(idx);
        return;
      }
      if (selectedIdx === idx) {
        playSfx('confirm');
        executeMove(idx);
      } else {
        playSfx('btn');
        setSelectedIdx(idx);
      }
    },
    [executeMove, hasAnyPlayerPp, pPps, phase, selectedIdx]
  );

  const restartBattle = useCallback(() => {
    clearStepTimer();
    clearFxTimers();
    reportedRef.current = false;
    setPHp(pStats.hp);
    setEHp(eStats.hp);
    setShownPHp(pStats.hp);
    setShownEHp(eStats.hp);
    setPStages(ZERO_STAGES);
    setEStages(ZERO_STAGES);
    setPPps(playerMoves.map((m) => m.pp));
    setEPps(rivalMoves.map((m) => m.pp));
    setSelectedIdx(0);
    setWinner(null);
    setPPose('idle1');
    setEPose('idle1');
    setDialogue({
      line1: `VS ${rival.name}`,
      line2: 'REMATCH!',
    });
    setPhase('CHOOSE');
  }, [clearFxTimers, clearStepTimer, eStats.hp, pStats.hp, playerMoves, rival.name, rivalMoves]);

  // Auto-advance cursor away from 0-PP move when entering CHOOSE
  useEffect(() => {
    if (phase !== 'CHOOSE' || !hasAnyPlayerPp) return;
    if ((pPps[selectedIdx] ?? 0) <= 0) {
      const next = pPps.findIndex((pp) => pp > 0);
      if (next >= 0) setSelectedIdx(next);
    }
  }, [hasAnyPlayerPp, pPps, phase, selectedIdx]);

  useEffect(() => {
    if (phase === 'CHOOSE') {
      const canUse = !hasAnyPlayerPp || (pPps[selectedIdx] ?? 0) > 0;
      onControlsChange({
        leftLabel: hasAnyPlayerPp ? 'NEXT' : '',
        centerLabel: 'USE',
        rightLabel: 'RUN',
        onLeft: hasAnyPlayerPp ? cycleMove : undefined,
        onCenter: canUse ? () => executeMove(selectedIdx) : undefined,
        centerDisabled: !canUse,
        onRight: handleExitOrRun,
      });
    } else if (phase === 'WAIT_FOE') {
      onControlsChange({
        leftLabel: '',
        centerLabel: '...',
        rightLabel: 'RUN',
        onRight: handleExitOrRun,
      });
    } else if (phase === 'ANIMATE') {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'NEXT',
        rightLabel: '',
        onCenter: advanceStepNow,
      });
    } else if (onlineSession) {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'EXIT',
        rightLabel: '',
        onCenter: onExit,
      });
    } else {
      onControlsChange({
        leftLabel: '',
        centerLabel: 'RETRY',
        rightLabel: 'EXIT',
        onCenter: restartBattle,
        onRight: onExit,
      });
    }
  }, [
    advanceStepNow,
    cycleMove,
    executeMove,
    handleExitOrRun,
    hasAnyPlayerPp,
    onControlsChange,
    onExit,
    onlineSession,
    pPps,
    phase,
    restartBattle,
    selectedIdx,
  ]);

  const pSprite = useMemo(
    () => buildCharacterSprite(player.genes, pPose, player.palmSigil),
    [player.genes, player.palmSigil, pPose]
  );
  const eSprite = useMemo(
    () => buildCharacterSprite(rival.genes, ePose, rival.palmSigil),
    [rival.genes, rival.palmSigil, ePose]
  );

  const activeMove = hasAnyPlayerPp
    ? playerMoves[selectedIdx] ?? playerMoves[0]
    : STRUGGLE_MOVE;
  const activeEff =
    activeMove.kind === 'ATK'
      ? getMoveEffectiveness(activeMove.type, rival.archetype)
      : null;

  const pStageStr = formatStages(pStages);
  const eStageStr = formatStages(eStages);

  return (
    <View style={styles.root}>
      {/* Upper Battle Stage: GB Pokémon diagonal layout with shake/lunge/blink FX */}
      <View
        style={[
          styles.stage,
          { transform: [{ translateX: stageShake.x }, { translateY: stageShake.y }] },
        ]}
      >
        {/* Opponent Row: HUD Left, Sprite Right */}
        <View style={styles.enemyRow}>
          <View style={styles.enemyHud}>
            <View style={styles.hudTitleRow}>
              <Text style={styles.hudName} numberOfLines={1}>
                {rival.name}
              </Text>
              <Text style={styles.hudType}>
                {TYPE_MARK[rival.archetype]} {rival.archetype}
              </Text>
            </View>
            <View style={styles.hpBarRow}>
              <Text style={styles.hpTag}>HP</Text>
              <View style={styles.hpBarWrap}>
                <LcdBar value={shownEHp} max={eStats.hp} segments={10} height={7} />
              </View>
            </View>
            <View style={styles.hudSubRow}>
              <Text style={styles.stageText}>
                {eStageStr || (onlineSession ? '● LIVE' : '')}
              </Text>
              <Text style={styles.hpNums}>
                {shownEHp}/{eStats.hp}
              </Text>
            </View>
          </View>

          <View style={styles.spriteSpot}>
            {ePopup ? (
              <View style={styles.popupBadge}>
                {ePopup.icon ? (
                  <LcdMatrix
                    grid={LCD_ICONS[ePopup.icon]}
                    pixelSize={1.5}
                    gap={0}
                    inkColor={LCD.screenBg}
                    midColor={LCD.screenBg}
                  />
                ) : null}
                <Text style={styles.popupText}>{ePopup.text}</Text>
              </View>
            ) : null}
            <View
              style={{
                opacity: eBlinkHide ? 0.12 : 1,
                transform: [{ translateX: eLunge.x }, { translateY: eLunge.y }],
              }}
            >
              <LcdMatrix grid={eSprite} pixelSize={SPRITE_PX.card} gap={0.4} flipX />
            </View>
            <View style={styles.groundLine} />
          </View>
        </View>

        {/* Player Row: Sprite Left, HUD Right */}
        <View style={styles.playerRow}>
          <View style={styles.spriteSpot}>
            {pPopup ? (
              <View style={styles.popupBadge}>
                {pPopup.icon ? (
                  <LcdMatrix
                    grid={LCD_ICONS[pPopup.icon]}
                    pixelSize={1.5}
                    gap={0}
                    inkColor={LCD.screenBg}
                    midColor={LCD.screenBg}
                  />
                ) : null}
                <Text style={styles.popupText}>{pPopup.text}</Text>
              </View>
            ) : null}
            <View
              style={{
                opacity: pBlinkHide ? 0.12 : 1,
                transform: [{ translateX: pLunge.x }, { translateY: pLunge.y }],
              }}
            >
              <LcdMatrix grid={pSprite} pixelSize={SPRITE_PX.card} gap={0.4} />
            </View>
            <View style={styles.groundLine} />
          </View>

          <View style={styles.playerHud}>
            <View style={styles.hudTitleRow}>
              <Text style={styles.hudName} numberOfLines={1}>
                {player.name}
              </Text>
              <Text style={styles.hudType}>
                {TYPE_MARK[player.archetype]} {player.archetype}
              </Text>
            </View>
            <View style={styles.hpBarRow}>
              <Text style={styles.hpTag}>HP</Text>
              <View style={styles.hpBarWrap}>
                <LcdBar value={shownPHp} max={pStats.hp} segments={10} height={7} />
              </View>
            </View>
            <View style={styles.hudSubRow}>
              <Text style={styles.stageText}>{pStageStr}</Text>
              <Text style={styles.hpNums}>
                {shownPHp}/{pStats.hp}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Bottom GB Command / Dialogue Frame */}
      <View style={styles.bottomBox}>
        {phase === 'CHOOSE' ? (
          <View style={styles.chooseWrap}>
            {!hasAnyPlayerPp ? (
              <Pressable
                style={[styles.moveCell, styles.moveCellActive, styles.struggleCell]}
                onPress={() => executeMove(0)}
              >
                <Text style={[styles.moveName, styles.moveTextActive]}>
                  ▸ {STRUGGLE_MOVE.name}
                </Text>
                <Text style={[styles.moveMeta, styles.moveTextActive]}>
                  PP --
                </Text>
              </Pressable>
            ) : (
              <View style={styles.moveGrid}>
                {[0, 1, 2, 3].map((idx) => {
                  const m = playerMoves[idx];
                  if (!m) {
                    return (
                      <View key={`empty-${idx}`} style={[styles.moveCell, styles.moveCellEmpty]}>
                        <Text style={styles.emptyDash}>---</Text>
                      </View>
                    );
                  }
                  const pp = pPps[idx] ?? 0;
                  const active = selectedIdx === idx;
                  const empty = pp <= 0;
                  return (
                    <Pressable
                      key={m.id}
                      style={[
                        styles.moveCell,
                        active && styles.moveCellActive,
                        empty && !active && styles.moveCellMuted,
                      ]}
                      onPress={() => handleTilePress(idx)}
                    >
                      <Text
                        style={[
                          styles.moveName,
                          active && styles.moveTextActive,
                          empty && !active && styles.moveTextMuted,
                        ]}
                        numberOfLines={1}
                      >
                        {active ? '▸' : ' '}
                        {m.name}
                      </Text>
                      <Text
                        style={[
                          styles.moveMeta,
                          active && styles.moveTextActive,
                          empty && !active && styles.moveTextMuted,
                        ]}
                      >
                        {TYPE_MARK[m.type]} {pp}/{m.pp}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <View style={styles.infoStrip}>
              <Text style={styles.infoText} numberOfLines={1}>
                {formatMoveSpec(activeMove, player.bio.bpm)}
              </Text>
              {activeEff && activeEff.label !== 'NORMAL' ? (
                <Text style={styles.effBadge}>
                  {activeEff.label === 'SUPER' ? '▲ SUPER' : '▼ RESIST'}
                </Text>
              ) : null}
            </View>
          </View>
        ) : (
          <Pressable
            style={styles.dialogueBox}
            onPress={phase === 'ANIMATE' ? advanceStepNow : undefined}
          >
            <Text style={styles.dialogueLine1} numberOfLines={1}>
              {dialogue.line1}
            </Text>
            <View style={styles.dialogueRow2}>
              <Text style={styles.dialogueLine2} numberOfLines={1}>
                {dialogue.line2}
              </Text>
              <Text style={styles.dialogueCaret}>
                {phase === 'ANIMATE' ? '▾' : winner === 'PLAYER' ? '★' : '…'}
              </Text>
            </View>
          </Pressable>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  stage: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: LCD_SPACE.sm,
  },
  enemyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: LCD_SPACE.sm,
  },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: LCD_SPACE.sm,
  },
  enemyHud: {
    flex: 1,
    borderLeftWidth: LCD_BORDER,
    borderBottomWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingLeft: 6,
    paddingBottom: 4,
    paddingTop: 2,
    gap: 3,
  },
  playerHud: {
    flex: 1,
    borderRightWidth: LCD_BORDER,
    borderBottomWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingRight: 6,
    paddingBottom: 4,
    paddingTop: 2,
    gap: 3,
  },
  hudTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 4,
  },
  hudName: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  hudType: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  hpBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  hpTag: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  hpBarWrap: {
    flex: 1,
  },
  hudSubRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stageText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  hpNums: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  spriteSpot: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 2,
    position: 'relative',
  },
  popupBadge: {
    position: 'absolute',
    top: -12,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: LCD.screenInk,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  popupText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenBg,
  },
  groundLine: {
    width: 88,
    height: LCD_BORDER,
    backgroundColor: LCD.screenInk,
    marginTop: 2,
  },
  bottomBox: {
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
    height: 112,
    paddingHorizontal: LCD_SPACE.sm,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  chooseWrap: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  moveGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 4,
  },
  moveCell: {
    width: '49%',
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: 5,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
  },
  struggleCell: {
    width: '100%',
    paddingVertical: 12,
  },
  moveCellActive: {
    backgroundColor: LCD.screenInk,
  },
  moveCellEmpty: {
    borderColor: LCD.screenMid,
    justifyContent: 'center',
  },
  moveCellMuted: {
    borderColor: LCD.screenMid,
  },
  moveName: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  moveMeta: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  moveTextActive: {
    color: LCD.screenBg,
  },
  moveTextMuted: {
    color: LCD.screenMid,
  },
  emptyDash: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  infoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  infoText: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  effBadge: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    backgroundColor: LCD.screenInk,
    color: LCD.screenBg,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  dialogueBox: {
    flex: 1,
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.md,
    paddingVertical: LCD_SPACE.sm,
    justifyContent: 'space-between',
  },
  dialogueLine1: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
  dialogueRow2: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  dialogueLine2: {
    flex: 1,
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    color: LCD.screenMid,
  },
  dialogueCaret: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    color: LCD.screenInk,
  },
});
