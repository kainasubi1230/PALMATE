import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { rankHandMatches, type HandMatchCandidate } from '../engine/handSignature';
import type {
  BioReadout,
  BodyStyle,
  CharacterGenes,
  HandArchetype,
  HandSignature,
  MotionStyle,
  PalmateCharacter,
  PalmateStats,
  RivalRecord,
} from '../types/palmate';

const DEVICE_ID_KEY = 'palmate_device_id_v1';
const SHARE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export type DbSyncState = 'OFFLINE' | 'SYNCING' | 'SYNCED' | 'ERROR';

export interface MateRow {
  id: string;
  share_code: string;
  device_id: string;
  name: string;
  archetype: HandArchetype;
  body_style: BodyStyle;
  motion_style: MotionStyle;
  genes: CharacterGenes;
  base_stats: PalmateStats;
  bonus_stats: PalmateStats;
  traits: [string, string, string];
  bio: BioReadout;
  palm_sigil: number[][] | null;
  palm_preview: number[][] | null;
  hand_signature?: HandSignature | null;
  unlocked_moves: string[];
  equipped_moves: string[];
  level: number;
  exp: number;
  stat_points: number;
  mood: number;
  wins: number;
  losses: number;
  games_played: number;
  created_at?: string;
  updated_at?: string;
}

let cachedDeviceId: string | null = null;

/**
 * Generates a short, human-friendly 6-char DB share ID (XXX-XXX) for new characters.
 */
export function generateShareCode(): string {
  let raw = '';
  for (let i = 0; i < 6; i++) {
    raw += SHARE_ALPHABET[Math.floor(Math.random() * SHARE_ALPHABET.length)];
  }
  return `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;
}

export function normalizeShareCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 6) return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
  return clean;
}

export async function getOrCreateDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing) {
      cachedDeviceId = existing;
      return existing;
    }
  } catch {
    // Non-fatal
  }
  const fresh = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  cachedDeviceId = fresh;
  AsyncStorage.setItem(DEVICE_ID_KEY, fresh).catch(() => {});
  return fresh;
}

function characterToRow(char: PalmateCharacter, deviceId: string): MateRow {
  return {
    id: char.id,
    share_code: normalizeShareCode(char.code),
    device_id: deviceId,
    name: char.name,
    archetype: char.archetype,
    body_style: char.bodyStyle,
    motion_style: char.motionStyle,
    genes: char.genes,
    base_stats: char.baseStats,
    bonus_stats: char.bonusStats,
    traits: char.traits,
    bio: char.bio,
    palm_sigil: char.palmSigil ?? null,
    palm_preview: char.palmPreview ?? null,
    hand_signature: char.handSignature ?? null,
    unlocked_moves: char.unlockedMoves,
    equipped_moves: char.equippedMoves,
    level: char.level,
    exp: char.exp,
    stat_points: char.statPoints,
    mood: char.mood,
    wins: char.wins,
    losses: char.losses,
    games_played: char.gamesPlayed,
  };
}

function rowToCharacter(row: MateRow): PalmateCharacter {
  return {
    id: row.id,
    name: row.name,
    code: row.share_code,
    archetype: row.archetype,
    bodyStyle: row.body_style,
    motionStyle: row.motion_style,
    genes: row.genes,
    baseStats: row.base_stats,
    bonusStats: row.bonus_stats ?? { hp: 0, atk: 0, spd: 0, def: 0 },
    traits: Array.isArray(row.traits) && row.traits.length === 3
      ? row.traits
      : ['---', '---', '---'],
    bio: row.bio,
    palmSigil: row.palm_sigil ?? undefined,
    palmPreview: row.palm_preview ?? undefined,
    handSignature: row.hand_signature ?? undefined,
    unlockedMoves: Array.isArray(row.unlocked_moves) ? row.unlocked_moves : [],
    equippedMoves: Array.isArray(row.equipped_moves) ? row.equipped_moves : [],
    level: typeof row.level === 'number' ? Math.max(1, Math.min(10, row.level)) : 1,
    exp: typeof row.exp === 'number' ? Math.max(0, row.exp) : 0,
    statPoints: typeof row.stat_points === 'number' ? Math.max(0, row.stat_points) : 0,
    mood: typeof row.mood === 'number' ? row.mood : 3,
    wins: typeof row.wins === 'number' ? row.wins : 0,
    losses: typeof row.losses === 'number' ? row.losses : 0,
    gamesPlayed: typeof row.games_played === 'number' ? row.games_played : 0,
    createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
  };
}

function rowToRival(row: MateRow): RivalRecord {
  const base = row.base_stats;
  const bonus = row.bonus_stats ?? { hp: 0, atk: 0, spd: 0, def: 0 };
  return {
    id: `db_${row.id}`,
    name: row.name,
    code: row.share_code,
    archetype: row.archetype,
    bodyStyle: row.body_style,
    motionStyle: row.motion_style,
    genes: row.genes,
    stats: {
      hp: base.hp + (bonus.hp ?? 0),
      atk: base.atk + (bonus.atk ?? 0),
      spd: base.spd + (bonus.spd ?? 0),
      def: base.def + (bonus.def ?? 0),
    },
    traits: Array.isArray(row.traits) && row.traits.length === 3
      ? row.traits
      : ['---', '---', '---'],
    bio: row.bio,
    palmSigil: row.palm_sigil ?? undefined,
    equippedMoves:
      Array.isArray(row.equipped_moves) && row.equipped_moves.length > 0
        ? row.equipped_moves.slice(0, 4)
        : undefined,
    palmPreview: row.palm_preview ?? undefined,
    scannedAt: row.updated_at ? Date.parse(row.updated_at) : Date.now(),
    source: 'db',
  };
}

/**
 * Upserts the player's complete character (including real palmSigil, custom name,
 * customized 4-move loadout, bonus stats, and bio) into Supabase Postgres.
 */
export async function syncPlayerMateToDb(
  player: PalmateCharacter
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'NOT_CONFIGURED' };
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'NOT_CONFIGURED' };

  try {
    const deviceId = await getOrCreateDeviceId();
    const row = characterToRow(player, deviceId);
    const { error } = await client
      .from('mates')
      .upsert(row, { onConflict: 'id' });

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SYNC_ERR' };
  }
}

/**
 * Fetches this device's latest character from Supabase (useful for cloud restore).
 */
export async function fetchLatestPlayerMateFromDb(): Promise<PalmateCharacter | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const deviceId = await getOrCreateDeviceId();
    const { data, error } = await client
      .from('mates')
      .select('*')
      .eq('device_id', deviceId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return rowToCharacter(data as MateRow);
  } catch {
    return null;
  }
}

/**
 * Looks up any character in Supabase by its short share_code (XXX-XXX or legacy 9-char).
 * Returns the FULL character (custom name, real palmSigil, equipped moves, bonus stats).
 */
export async function fetchMateByIdFromDb(
  rawCode: string
): Promise<RivalRecord | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const formatted = normalizeShareCode(rawCode);
  if (formatted.length < 6) return null;

  try {
    const { data, error } = await client
      .from('mates')
      .select('*')
      .eq('share_code', formatted)
      .maybeSingle();

    if (error || !data) return null;
    return rowToRival(data as MateRow);
  } catch {
    return null;
  }
}

/**
 * Fetches recently synced hand creatures from Supabase so players can battle
 * real people's full creatures directly without typing any code!
 */
export async function fetchOnlineMatesFromDb(
  excludePlayerId?: string,
  limit = 20
): Promise<RivalRecord[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  try {
    let query = client
      .from('mates')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(limit);

    if (excludePlayerId) {
      query = query.neq('id', excludePlayerId);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return (data as MateRow[]).map(rowToRival);
  } catch {
    return [];
  }
}

/**
 * Biometric Hand Login lookup: compares a freshly scanned HandSignature
 * (+ palmSigil) against mates stored in Supabase and returns top matches.
 */
export async function findMatchingMatesInDb(
  probeSig: HandSignature,
  probeSigil?: number[][],
  minPct = 58,
  limit = 3
): Promise<HandMatchCandidate[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client
      .from('mates')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(80);

    if (error || !Array.isArray(data) || data.length === 0) return [];
    const mates = (data as MateRow[]).map(rowToCharacter);
    return rankHandMatches(probeSig, probeSigil, mates, minPct, limit);
  } catch {
    return [];
  }
}
