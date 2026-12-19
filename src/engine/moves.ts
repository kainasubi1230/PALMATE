import type {
  CharacterGenes,
  HandArchetype,
  MinigameId,
  MoveDef,
} from '../types/palmate';

/** Monochrome LCD geometric marks per archetype (never render as color emoji). */
export const TYPE_MARK: Record<HandArchetype, string> = {
  FIST: '■',
  BLADE: '◆',
  WAVE: '≈',
  CORE: '◎',
};

/**
 * 36 retro handheld moves (crisp katakana names + symbol-first mechanics):
 * 6 starter moves + 30 unlockable drops across all 7 mini-games.
 */
export const MOVE_LIST: MoveDef[] = [
  // ================= STARTERS (6) =================
  {
    id: 'tackle',
    name: 'タイアタリ',
    type: 'CORE',
    kind: 'ATK',
    power: 9,
    accuracy: 100,
    pp: 12,
    source: 'STARTER',
    minScore: 0,
    desc: 'P9 100%',
  },
  {
    id: 'kobushi',
    name: 'コブシ',
    type: 'FIST',
    kind: 'ATK',
    power: 11,
    accuracy: 95,
    pp: 10,
    source: 'STARTER',
    minScore: 0,
    desc: 'P11 95%',
  },
  {
    id: 'kirisaku',
    name: 'キリサク',
    type: 'BLADE',
    kind: 'ATK',
    power: 11,
    accuracy: 95,
    pp: 10,
    source: 'STARTER',
    minScore: 0,
    desc: 'P11 95%',
  },
  {
    id: 'shibuki',
    name: 'シブキ',
    type: 'WAVE',
    kind: 'ATK',
    power: 11,
    accuracy: 95,
    pp: 10,
    source: 'STARTER',
    minScore: 0,
    desc: 'P11 95%',
  },
  {
    id: 'katameru',
    name: 'カタメル',
    type: 'FIST',
    kind: 'BUFF',
    power: 0,
    accuracy: 100,
    pp: 8,
    statEffect: { target: 'self', stat: 'def', delta: 1 },
    source: 'STARTER',
    minScore: 0,
    desc: 'DEF↑',
  },
  {
    id: 'meisou',
    name: 'メイソウ',
    type: 'CORE',
    kind: 'HEAL',
    power: 0,
    accuracy: 100,
    pp: 5,
    healRatio: 0.34,
    source: 'STARTER',
    minScore: 0,
    desc: '+♥34%',
  },

  // ================= DROP CATCH (5) =================
  {
    id: 'mikawashi',
    name: 'ミカワシ',
    type: 'WAVE',
    kind: 'BUFF',
    power: 0,
    accuracy: 100,
    pp: 8,
    statEffect: { target: 'self', stat: 'spd', delta: 1 },
    source: 'CATCH',
    minScore: 3,
    desc: 'SPD↑',
  },
  {
    id: 'uzushio',
    name: 'ウズシオ',
    type: 'WAVE',
    kind: 'ATK',
    power: 13,
    accuracy: 90,
    pp: 7,
    statEffect: { target: 'enemy', stat: 'spd', delta: -1, chance: 0.45 },
    source: 'CATCH',
    minScore: 5,
    desc: 'P13 SPD↓',
  },
  {
    id: 'amagoi',
    name: 'アマゴイ',
    type: 'WAVE',
    kind: 'HEAL',
    power: 0,
    accuracy: 100,
    pp: 4,
    healRatio: 0.48,
    source: 'CATCH',
    minScore: 7,
    desc: '+♥48%',
  },
  {
    id: 'suiryuu',
    name: 'スイリュウ',
    type: 'WAVE',
    kind: 'ATK',
    power: 13,
    accuracy: 95,
    pp: 6,
    drainRatio: 0.5,
    source: 'CATCH',
    minScore: 9,
    desc: 'P13 +♥',
  },
  {
    id: 'shio_wave',
    name: 'オオナミ',
    type: 'WAVE',
    kind: 'ATK',
    power: 18,
    accuracy: 85,
    pp: 5,
    source: 'CATCH',
    minScore: 11,
    desc: 'P18 85%',
  },

  // ================= JUST STOP (5) =================
  {
    id: 'togisumasu',
    name: 'トギスマス',
    type: 'BLADE',
    kind: 'BUFF',
    power: 0,
    accuracy: 100,
    pp: 7,
    statEffect: { target: 'self', stat: 'atk', delta: 1 },
    source: 'STOP',
    minScore: 3,
    desc: 'ATK↑',
  },
  {
    id: 'tsubame',
    name: 'ツバメガエシ',
    type: 'BLADE',
    kind: 'ATK',
    power: 13,
    accuracy: 100,
    pp: 7,
    neverMiss: true,
    source: 'STOP',
    minScore: 5,
    desc: 'P13 ◎',
  },
  {
    id: 'tsujigiri',
    name: 'ツジギリ',
    type: 'BLADE',
    kind: 'ATK',
    power: 14,
    accuracy: 95,
    pp: 6,
    highCrit: true,
    source: 'STOP',
    minScore: 7,
    desc: 'P14★ 95%',
  },
  {
    id: 'kamaitachi',
    name: 'カマイタチ',
    type: 'BLADE',
    kind: 'ATK',
    power: 15,
    accuracy: 92,
    pp: 6,
    statEffect: { target: 'enemy', stat: 'def', delta: -1, chance: 0.35 },
    source: 'STOP',
    minScore: 9,
    desc: 'P15 DEF↓',
  },
  {
    id: 'issen',
    name: 'イッセン',
    type: 'BLADE',
    kind: 'ATK',
    power: 22,
    accuracy: 78,
    pp: 4,
    highCrit: true,
    source: 'STOP',
    minScore: 12,
    desc: 'P22★ 78%',
  },

  // ================= PULSE BEAT (5) =================
  {
    id: 'ganseki',
    name: 'ガンセキ',
    type: 'FIST',
    kind: 'DEBUFF',
    power: 0,
    accuracy: 95,
    pp: 7,
    statEffect: { target: 'enemy', stat: 'def', delta: -2 },
    source: 'BEAT',
    minScore: 3,
    desc: 'DEF↓↓',
  },
  {
    id: 'kodou',
    name: 'コドウ',
    type: 'CORE',
    kind: 'ATK',
    power: 12,
    accuracy: 98,
    pp: 6,
    scalesWithBpm: true,
    source: 'BEAT',
    minScore: 5,
    desc: 'P12♥ 98%',
  },
  {
    id: 'tekken',
    name: 'テッケン',
    type: 'FIST',
    kind: 'ATK',
    power: 17,
    accuracy: 88,
    pp: 5,
    source: 'BEAT',
    minScore: 7,
    desc: 'P17 88%',
  },
  {
    id: 'hibiki',
    name: 'タマノヒビキ',
    type: 'CORE',
    kind: 'HEAL',
    power: 0,
    accuracy: 100,
    pp: 4,
    healRatio: 0.36,
    statEffect: { target: 'self', stat: 'def', delta: 1 },
    source: 'BEAT',
    minScore: 9,
    desc: '+♥36% DEF↑',
  },
  {
    id: 'pulse_burst',
    name: 'パルスバースト',
    type: 'CORE',
    kind: 'ATK',
    power: 16,
    accuracy: 90,
    pp: 4,
    scalesWithBpm: true,
    drainRatio: 0.35,
    source: 'BEAT',
    minScore: 12,
    desc: 'P16♥ +♥',
  },

  // ================= DASH JUMP (4) =================
  {
    id: 'denkou',
    name: 'デンコウ',
    type: 'CORE',
    kind: 'ATK',
    power: 10,
    accuracy: 100,
    pp: 9,
    priority: 1,
    source: 'JUMP',
    minScore: 3,
    desc: 'P10 » 100%',
  },
  {
    id: 'hayagake',
    name: 'ハヤガケ',
    type: 'BLADE',
    kind: 'ATK',
    power: 12,
    accuracy: 98,
    pp: 7,
    priority: 1,
    source: 'JUMP',
    minScore: 6,
    desc: 'P12 » 98%',
  },
  {
    id: 'jet_wave',
    name: 'ジェットウェーブ',
    type: 'WAVE',
    kind: 'ATK',
    power: 12,
    accuracy: 98,
    pp: 7,
    priority: 1,
    source: 'JUMP',
    minScore: 8,
    desc: 'P12 » 98%',
  },
  {
    id: 'soraotoshi',
    name: 'ソラオトシ',
    type: 'BLADE',
    kind: 'ATK',
    power: 19,
    accuracy: 88,
    pp: 5,
    recoilRatio: 0.2,
    source: 'JUMP',
    minScore: 11,
    desc: 'P19 -♥',
  },

  // ================= FLASH MEMO (4) =================
  {
    id: 'mikiri',
    name: 'ミキリ',
    type: 'CORE',
    kind: 'DEBUFF',
    power: 0,
    accuracy: 95,
    pp: 7,
    statEffect: { target: 'enemy', stat: 'atk', delta: -2 },
    source: 'MEMO',
    minScore: 3,
    desc: 'ATK↓↓',
  },
  {
    id: 'psy_drain',
    name: 'サイコドレイン',
    type: 'CORE',
    kind: 'ATK',
    power: 13,
    accuracy: 95,
    pp: 6,
    drainRatio: 0.5,
    source: 'MEMO',
    minScore: 5,
    desc: 'P13 +♥',
  },
  {
    id: 'shinkyou',
    name: 'シンキョウ',
    type: 'CORE',
    kind: 'BUFF',
    power: 0,
    accuracy: 100,
    pp: 4,
    statEffect: { target: 'self', stat: 'atk', delta: 2 },
    source: 'MEMO',
    minScore: 8,
    desc: 'ATK↑↑',
  },
  {
    id: 'stardust',
    name: 'スターダスト',
    type: 'WAVE',
    kind: 'ATK',
    power: 7,
    accuracy: 95,
    pp: 6,
    hits: [2, 3],
    source: 'MEMO',
    minScore: 11,
    desc: 'P7×2-3',
  },

  // ================= RAPID RUSH (4) =================
  {
    id: 'renda',
    name: 'レンダ',
    type: 'FIST',
    kind: 'ATK',
    power: 6,
    accuracy: 95,
    pp: 7,
    hits: [2, 3],
    source: 'RUSH',
    minScore: 4,
    desc: 'P6×2-3',
  },
  {
    id: 'mach_punch',
    name: 'マッハパンチ',
    type: 'FIST',
    kind: 'ATK',
    power: 11,
    accuracy: 100,
    pp: 8,
    priority: 1,
    source: 'RUSH',
    minScore: 7,
    desc: 'P11 » 100%',
  },
  {
    id: 'sutemi',
    name: 'ステミタックル',
    type: 'CORE',
    kind: 'ATK',
    power: 20,
    accuracy: 92,
    pp: 5,
    recoilRatio: 0.25,
    source: 'RUSH',
    minScore: 10,
    desc: 'P20 -♥',
  },
  {
    id: 'gigapress',
    name: 'ギガプレス',
    type: 'FIST',
    kind: 'ATK',
    power: 24,
    accuracy: 85,
    pp: 4,
    recoilRatio: 0.25,
    source: 'RUSH',
    minScore: 13,
    desc: 'P24 -♥',
  },

  // ================= GUARD CLASH (3) =================
  {
    id: 'teppeki',
    name: 'テッペキ',
    type: 'FIST',
    kind: 'BUFF',
    power: 0,
    accuracy: 100,
    pp: 5,
    statEffect: { target: 'self', stat: 'def', delta: 2 },
    source: 'GUARD',
    minScore: 4,
    desc: 'DEF↑↑',
  },
  {
    id: 'midarezuki',
    name: 'ミダレヅキ',
    type: 'BLADE',
    kind: 'ATK',
    power: 6,
    accuracy: 95,
    pp: 7,
    hits: [2, 3],
    source: 'GUARD',
    minScore: 8,
    desc: 'P6×2-3',
  },
  {
    id: 'counter_blow',
    name: 'カウンターブロー',
    type: 'FIST',
    kind: 'ATK',
    power: 15,
    accuracy: 95,
    pp: 6,
    statEffect: { target: 'self', stat: 'def', delta: 1, chance: 0.45 },
    source: 'GUARD',
    minScore: 11,
    desc: 'P15 DEF↑',
  },
];

export const STRUGGLE_MOVE: MoveDef = {
  id: 'struggle',
  name: 'ワルアガキ',
  type: 'CORE',
  kind: 'ATK',
  power: 7,
  accuracy: 100,
  pp: 99,
  recoilRatio: 0.3,
  source: 'STARTER',
  minScore: 0,
  desc: 'P7 -♥',
};

const MOVE_MAP = new Map<string, MoveDef>(MOVE_LIST.map((m) => [m.id, m]));

export function getMoveById(id: string): MoveDef {
  return MOVE_MAP.get(id) ?? MOVE_LIST[0];
}

export function getMovesBySource(source: MinigameId): MoveDef[] {
  return MOVE_LIST.filter((m) => m.source === source);
}

/**
 * Compact symbol-first spec string for a move:
 *   ■ = FIST, ◆ = BLADE, ≈ = WAVE, ◎ = CORE
 *   » = Priority (+1), ★ = High Crit, ◎ = Never Miss,
 *   ×2-3 = Multi-hit, +♥ = Drain/Heal, -♥ = Recoil, ♥ = BPM scale
 */
export function formatMoveSpec(move: MoveDef, bpm?: number): string {
  const mark = TYPE_MARK[move.type];
  if (move.kind === 'ATK') {
    const pwr =
      move.scalesWithBpm && bpm !== undefined
        ? move.power + Math.max(0, Math.min(8, Math.round((bpm - 60) * 0.14)))
        : move.power;
    const parts: string[] = [mark];
    let pStr = `P${pwr}`;
    if (move.scalesWithBpm) pStr += '♥';
    if (move.hits) pStr += `×${move.hits[0]}-${move.hits[1]}`;
    if (move.highCrit) pStr += '★';
    parts.push(pStr);

    if (move.priority && move.priority > 0) parts.push('»');
    parts.push(move.neverMiss ? '◎' : `${move.accuracy}%`);
    if (move.drainRatio) parts.push('+♥');
    if (move.recoilRatio) parts.push('-♥');
    if (move.statEffect) {
      const s = move.statEffect.stat.toUpperCase();
      parts.push(`${s}${move.statEffect.delta > 0 ? '↑' : '↓'}`);
    }
    return parts.join(' ');
  }
  if (move.kind === 'HEAL') {
    const pct = Math.round((move.healRatio ?? 0.35) * 100);
    const fx = move.statEffect
      ? ` ${move.statEffect.stat.toUpperCase()}${move.statEffect.delta > 0 ? '↑' : '↓'}`
      : '';
    return `${mark} +♥${pct}%${fx}`;
  }
  if (move.statEffect) {
    const s = move.statEffect.stat.toUpperCase();
    const d = move.statEffect.delta;
    const arrows = d >= 2 ? '↑↑' : d === 1 ? '↑' : d <= -2 ? '↓↓' : '↓';
    const who = move.statEffect.target === 'self' ? 'SELF' : 'FOE';
    return `${mark} ${who} ${s}${arrows}`;
  }
  return `${mark} ${move.desc}`;
}

/**
 * Starter move set (3-4 moves) granted when a character is born from a hand scan.
 */
export function getStarterMoves(archetype: HandArchetype): string[] {
  if (archetype === 'FIST') return ['kobushi', 'katameru', 'tackle'];
  if (archetype === 'BLADE') return ['kirisaku', 'tackle', 'meisou'];
  if (archetype === 'WAVE') return ['shibuki', 'meisou', 'tackle'];
  return ['tackle', 'kobushi', 'meisou', 'katameru'];
}

/**
 * Deterministically builds a 4-move loadout for any rival directly from archetype + genes.
 */
export function getRivalMoves(archetype: HandArchetype, genes: CharacterGenes): string[] {
  const pool = MOVE_LIST.filter((m) => m.type === archetype || m.type === 'CORE');
  const starter = getStarterMoves(archetype);
  const out = [...starter];
  let idx = (genes.morphSeed * 3 + genes.atkGene * 5 + genes.vitGene * 7) % pool.length;

  let guard = 0;
  while (out.length < 4 && guard < 40) {
    const candidate = pool[idx % pool.length].id;
    if (!out.includes(candidate)) out.push(candidate);
    idx += 3;
    guard++;
  }
  return out.slice(0, 4);
}

/**
 * Rolls an unlockable move drop after finishing a minigame.
 * Prioritizes moves the player has not unlocked yet whose minScore <= score.
 */
export function rollMinigameMoveDrop(
  game: MinigameId,
  score: number,
  unlockedMoves: string[]
): MoveDef | null {
  const owned = new Set(unlockedMoves);
  const eligible = MOVE_LIST.filter(
    (m) => m.source === game && m.minScore <= score && !owned.has(m.id)
  );
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => b.minScore - a.minScore);
  const topPool = eligible.slice(0, Math.min(2, eligible.length));
  return topPool[Math.floor(Math.random() * topPool.length)];
}

/**
 * Count how many moves remain locked for a given minigame.
 */
export function countRemainingMoves(game: MinigameId, unlockedMoves: string[]): number {
  const owned = new Set(unlockedMoves);
  return MOVE_LIST.filter((m) => m.source === game && !owned.has(m.id)).length;
}

/**
 * Classic stat stage multiplier (-2 .. +2).
 */
export function stageMultiplier(stage: number): number {
  const clamped = Math.max(-2, Math.min(2, stage));
  if (clamped >= 0) return 1 + clamped * 0.25;
  return 1 / (1 + Math.abs(clamped) * 0.25);
}

/**
 * Pokémon-style type matchup for move type vs defender archetype.
 */
export function getMoveEffectiveness(
  moveType: HandArchetype,
  defenderType: HandArchetype
): { mult: number; label: 'SUPER' | 'RESIST' | 'NORMAL' } {
  if (
    (moveType === 'FIST' && defenderType === 'WAVE') ||
    (moveType === 'WAVE' && defenderType === 'BLADE') ||
    (moveType === 'BLADE' && defenderType === 'FIST')
  ) {
    return { mult: 1.35, label: 'SUPER' };
  }
  if (
    (defenderType === 'FIST' && moveType === 'WAVE') ||
    (defenderType === 'WAVE' && moveType === 'BLADE') ||
    (defenderType === 'BLADE' && moveType === 'FIST')
  ) {
    return { mult: 0.72, label: 'RESIST' };
  }
  return { mult: 1.0, label: 'NORMAL' };
}
