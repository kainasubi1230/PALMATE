import type { CharacterGenes, SpritePose } from '../types/palmate';
import {
  synthesizeOriginalCreature,
  type PixelGrid,
} from './proceduralCreature';

export type { PixelGrid };

function parsePattern(rows: string[]): PixelGrid {
  return rows.map((row) =>
    row.split('').map((ch) => (ch === '#' ? 2 : ch === '+' ? 1 : 0))
  );
}

/**
 * Generates a 100% original 24x24 pixel creature using Smooth-Min SDF metaballs,
 * 5-finger Bezier appendages, Cellular Automata smoothing, Bayer halftone shading,
 * and real Frangi palm-line belly etching.
 */
export function buildCharacterSprite(
  genes: CharacterGenes,
  pose: SpritePose = 'idle1',
  palmSigil?: number[][]
): PixelGrid {
  return synthesizeOriginalCreature(genes, pose, palmSigil);
}

/**
 * Compact 8x8 monochrome LCD UI icons.
 */
export const LCD_ICONS: Record<string, PixelGrid> = {
  heart: parsePattern([
    '........',
    '.##..##.',
    '########',
    '########',
    '.######.',
    '..####..',
    '...##...',
    '........',
  ]),
  heartEmpty: parsePattern([
    '........',
    '.##..##.',
    '#..##..#',
    '#......#',
    '.#....#.',
    '..#..#..',
    '...##...',
    '........',
  ]),
  sword: parsePattern([
    '......##',
    '.....###',
    '....###.',
    '...###..',
    '.#.###..',
    '..###...',
    '.##.#...',
    '##......',
  ]),
  shield: parsePattern([
    '.######.',
    '#......#',
    '#..##..#',
    '#..##..#',
    '#......#',
    '.#....#.',
    '..#..#..',
    '...##...',
  ]),
  burst: parsePattern([
    '...##...',
    '...##...',
    '.#.##.#.',
    '..####..',
    '########',
    '..####..',
    '.#....#.',
    '#......#',
  ]),
  game: parsePattern([
    '........',
    '.######.',
    '#.#....#',
    '####..##',
    '#.#..#.#',
    '#......#',
    '.######.',
    '........',
  ]),
  hand: parsePattern([
    '..#.#.#.',
    '..#.#.#.',
    '.##.#.##',
    '.#######',
    '.#######',
    '..#####.',
    '..#####.',
    '...###..',
  ]),
  info: parsePattern([
    '..####..',
    '.#....#.',
    '#..##..#',
    '#......#',
    '#..##..#',
    '#..##..#',
    '.#....#.',
    '..####..',
  ]),
  star: parsePattern([
    '...##...',
    '...##...',
    '.######.',
    '..####..',
    '..####..',
    '.##..##.',
    '.#....#.',
    '........',
  ]),
  spike: parsePattern([
    '#......#',
    '.#.##.#.',
    '..####..',
    '.######.',
    '.######.',
    '..####..',
    '.#.##.#.',
    '#......#',
  ]),
  trophy: parsePattern([
    '.######.',
    '########',
    '#.####.#',
    '..####..',
    '...##...',
    '...##...',
    '..####..',
    '.######.',
  ]),
  code: parsePattern([
    '###..###',
    '#.#..#.#',
    '###..###',
    '........',
    '###..#.#',
    '#.#..###',
    '###..#.#',
    '........',
  ]),
  home: parsePattern([
    '...##...',
    '..####..',
    '.######.',
    '########',
    '.#.##.#.',
    '.#.##.#.',
    '.######.',
    '........',
  ]),
};
