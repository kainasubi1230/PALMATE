import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ARCHETYPES,
  bioFromGenes,
  BODY_STYLES,
  createStarterRivals,
  deriveTraitsFromGenes,
  generateMateId,
  MOTION_STYLES,
  statsFromGenes,
} from '../engine/characterGenerator';
import { getRivalMoves, getStarterMoves } from '../engine/moves';
import type {
  BioReadout,
  CharacterGenes,
  PalmateCharacter,
  RivalRecord,
} from '../types/palmate';

const STORAGE_KEY = 'palmate_state_v2';

export interface PersistedState {
  player: PalmateCharacter | null;
  rivals: RivalRecord[];
  bestCatch: number;
  bestTiming: number;
  bestBeat: number;
  bestJump: number;
  bestMemo: number;
  bestRush: number;
  bestGuard: number;
}

function normalizeGenes(raw: Partial<CharacterGenes> & Record<string, unknown>): CharacterGenes {
  const bodyShape =
    typeof raw.bodyShape === 'number'
      ? raw.bodyShape % 8
      : typeof raw.species === 'number'
        ? (raw.species as number) % 8
        : typeof raw.body === 'number'
          ? (raw.body as number) % 8
          : 0;
  return {
    bodyShape,
    crestDna:
      typeof raw.crestDna === 'number'
        ? raw.crestDna % 8
        : typeof raw.earType === 'number'
          ? (raw.earType as number) % 8
          : typeof raw.crest === 'number'
            ? (raw.crest as number) % 8
            : 0,
    asymQuirk: typeof raw.asymQuirk === 'number' ? raw.asymQuirk % 4 : 0,
    face: typeof raw.face === 'number' ? raw.face % 8 : 0,
    limbDna:
      typeof raw.limbDna === 'number'
        ? raw.limbDna % 8
        : typeof raw.tailItem === 'number'
          ? (raw.tailItem as number) % 8
          : typeof raw.limbs === 'number'
            ? (raw.limbs as number) % 8
            : 0,
    pattern:
      typeof raw.pattern === 'number'
        ? raw.pattern % 8
        : typeof raw.marking === 'number'
          ? (raw.marking as number) % 8
          : 0,
    motion: typeof raw.motion === 'number' ? raw.motion % 4 : 0,
    archetype: typeof raw.archetype === 'number' ? raw.archetype % 4 : 0,
    hpGene: typeof raw.hpGene === 'number' ? raw.hpGene % 8 : 4,
    atkGene: typeof raw.atkGene === 'number' ? raw.atkGene % 8 : 4,
    spdGene: typeof raw.spdGene === 'number' ? raw.spdGene % 8 : 4,
    defGene: typeof raw.defGene === 'number' ? raw.defGene % 8 : 4,
    vitGene: typeof raw.vitGene === 'number' ? raw.vitGene % 8 : 4,
    poise: typeof raw.poise === 'number' ? raw.poise % 4 : 1,
    morphSeed: typeof raw.morphSeed === 'number' ? raw.morphSeed % 32 : 7,
  };
}

function normalizeBio(raw: unknown, genes: CharacterGenes): BioReadout {
  if (!raw || typeof raw !== 'object') return bioFromGenes(genes);
  const b = raw as Partial<BioReadout>;
  const fallback = bioFromGenes(genes);
  return {
    bpm: typeof b.bpm === 'number' ? b.bpm : fallback.bpm,
    vitality: typeof b.vitality === 'number' ? b.vitality : fallback.vitality,
    steadiness: typeof b.steadiness === 'number' ? b.steadiness : fallback.steadiness,
    tremorHz: typeof b.tremorHz === 'number' ? b.tremorHz : fallback.tremorHz,
    opticalLock: typeof b.opticalLock === 'boolean' ? b.opticalLock : false,
    pulseWave:
      Array.isArray(b.pulseWave) && b.pulseWave.length >= 8
        ? b.pulseWave
        : fallback.pulseWave,
  };
}

function normalizeCharacter(raw: unknown): PalmateCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.genes || typeof r.genes !== 'object') return null;
  const genes = normalizeGenes(r.genes as Partial<CharacterGenes> & Record<string, unknown>);
  const archetype = ARCHETYPES[genes.archetype];
  const starters = getStarterMoves(archetype);
  const unlockedMoves =
    Array.isArray(r.unlockedMoves) && r.unlockedMoves.length > 0
      ? (r.unlockedMoves as string[])
      : [...starters];
  const equippedMoves =
    Array.isArray(r.equippedMoves) && r.equippedMoves.length > 0
      ? (r.equippedMoves as string[]).slice(0, 4)
      : unlockedMoves.slice(0, 4);

  return {
    id: typeof r.id === 'string' ? r.id : `pm_${Date.now()}`,
    name: typeof r.name === 'string' ? r.name : 'パルト',
    code:
      typeof r.code === 'string' && r.code.replace(/[^A-Za-z0-9]/g, '').length === 6
        ? r.code
        : generateMateId(),
    archetype,
    bodyStyle: BODY_STYLES[genes.bodyShape],
    motionStyle: MOTION_STYLES[genes.motion],
    genes,
    baseStats: statsFromGenes(genes),
    bonusStats:
      r.bonusStats && typeof r.bonusStats === 'object'
        ? (r.bonusStats as PalmateCharacter['bonusStats'])
        : { hp: 0, atk: 0, spd: 0, def: 0 },
    traits: deriveTraitsFromGenes(genes),
    bio: normalizeBio(r.bio, genes),
    palmSigil: Array.isArray(r.palmSigil) ? (r.palmSigil as number[][]) : undefined,
    unlockedMoves,
    equippedMoves,
    level: typeof r.level === 'number' ? Math.max(1, Math.min(10, r.level)) : 1,
    exp: typeof r.exp === 'number' ? Math.max(0, r.exp) : 0,
    statPoints: typeof r.statPoints === 'number' ? Math.max(0, r.statPoints) : 0,
    mood: typeof r.mood === 'number' ? r.mood : 3,
    wins: typeof r.wins === 'number' ? r.wins : 0,
    losses: typeof r.losses === 'number' ? r.losses : 0,
    gamesPlayed: typeof r.gamesPlayed === 'number' ? r.gamesPlayed : 0,
    palmPreview: Array.isArray(r.palmPreview) ? (r.palmPreview as number[][]) : undefined,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  };
}

function normalizeRival(raw: unknown): RivalRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.genes || typeof r.genes !== 'object') return null;
  const genes = normalizeGenes(r.genes as Partial<CharacterGenes> & Record<string, unknown>);
  return {
    id: typeof r.id === 'string' ? r.id : `rv_${Date.now()}`,
    name: typeof r.name === 'string' ? r.name : 'ノラテ',
    code:
      typeof r.code === 'string' && r.code.replace(/[^A-Za-z0-9]/g, '').length === 6
        ? r.code
        : generateMateId(),
    archetype: ARCHETYPES[genes.archetype],
    bodyStyle: BODY_STYLES[genes.bodyShape],
    motionStyle: MOTION_STYLES[genes.motion],
    genes,
    stats: statsFromGenes(genes),
    traits: deriveTraitsFromGenes(genes),
    bio: normalizeBio(r.bio, genes),
    palmSigil: Array.isArray(r.palmSigil) ? (r.palmSigil as number[][]) : undefined,
    equippedMoves:
      Array.isArray(r.equippedMoves) && r.equippedMoves.length > 0
        ? (r.equippedMoves as string[]).slice(0, 4)
        : getRivalMoves(ARCHETYPES[genes.archetype], genes),
    palmPreview: Array.isArray(r.palmPreview) ? (r.palmPreview as number[][]) : undefined,
    scannedAt: typeof r.scannedAt === 'number' ? r.scannedAt : 0,
    source:
      r.source === 'scan' ||
      r.source === 'code' ||
      r.source === 'stray' ||
      r.source === 'db'
        ? r.source
        : 'stray',
  };
}

export async function loadPalmateState(): Promise<PersistedState> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        player: null,
        rivals: createStarterRivals(),
        bestCatch: 0,
        bestTiming: 0,
        bestBeat: 0,
        bestJump: 0,
        bestMemo: 0,
        bestRush: 0,
        bestGuard: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const rivals = Array.isArray(parsed.rivals)
      ? parsed.rivals.map(normalizeRival).filter((x): x is RivalRecord => x !== null)
      : [];
    return {
      player: normalizeCharacter(parsed.player),
      rivals: rivals.length > 0 ? rivals : createStarterRivals(),
      bestCatch: typeof parsed.bestCatch === 'number' ? parsed.bestCatch : 0,
      bestTiming: typeof parsed.bestTiming === 'number' ? parsed.bestTiming : 0,
      bestBeat: typeof parsed.bestBeat === 'number' ? parsed.bestBeat : 0,
      bestJump: typeof parsed.bestJump === 'number' ? parsed.bestJump : 0,
      bestMemo: typeof parsed.bestMemo === 'number' ? parsed.bestMemo : 0,
      bestRush: typeof parsed.bestRush === 'number' ? parsed.bestRush : 0,
      bestGuard: typeof parsed.bestGuard === 'number' ? parsed.bestGuard : 0,
    };
  } catch {
    return {
      player: null,
      rivals: createStarterRivals(),
      bestCatch: 0,
      bestTiming: 0,
      bestBeat: 0,
      bestJump: 0,
      bestMemo: 0,
      bestRush: 0,
      bestGuard: 0,
    };
  }
}

export async function savePalmateState(state: PersistedState): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Non-fatal
  }
}
