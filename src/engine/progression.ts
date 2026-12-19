export const MAX_LEVEL = 10;

/**
 * Steep, rewarding EXP thresholds for Lv.1 -> Lv.10 (total 5,960 EXP).
 * Index = current level (1..9). Level 10 returns 0 (MAX).
 */
const EXP_TABLE: Record<number, number> = {
  1: 100,
  2: 180,
  3: 280,
  4: 400,
  5: 550,
  6: 730,
  7: 950,
  8: 1220,
  9: 1550,
};

export function expToNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return EXP_TABLE[Math.max(1, Math.min(MAX_LEVEL - 1, level))] ?? 1550;
}

/**
 * Computes EXP earned from a single mini-game run (15 base + 4 per score point).
 */
export function calcMinigameExp(score: number): number {
  const cleanScore = Math.max(0, Math.round(score));
  return 15 + cleanScore * 4;
}

export interface ExpApplyResult {
  level: number;
  exp: number;
  statPoints: number;
  levelsGained: number;
}

/**
 * Adds EXP, handles level-ups up to MAX_LEVEL (10), and awards +1 stat point per level gained.
 */
export function applyExpGain(
  currentLevel: number,
  currentExp: number,
  currentStatPoints: number,
  gainedExp: number
): ExpApplyResult {
  let level = Math.max(1, Math.min(MAX_LEVEL, currentLevel));
  let exp = Math.max(0, currentExp);
  let statPoints = Math.max(0, currentStatPoints);
  let levelsGained = 0;

  if (level >= MAX_LEVEL) {
    return { level: MAX_LEVEL, exp: 0, statPoints, levelsGained: 0 };
  }

  exp += Math.max(0, Math.round(gainedExp));

  while (level < MAX_LEVEL) {
    const need = expToNextLevel(level);
    if (exp < need) break;
    exp -= need;
    level += 1;
    statPoints += 1;
    levelsGained += 1;
  }

  if (level >= MAX_LEVEL) {
    exp = 0;
  }

  return { level, exp, statPoints, levelsGained };
}
