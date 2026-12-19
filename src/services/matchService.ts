import { totalStats } from '../engine/characterGenerator';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import type { PalmateCharacter, RivalRecord } from '../types/palmate';

export type MatchMode = 'online' | 'room';
export type MatchRole = 'host' | 'guest';

export interface BattleRoomRow {
  id: string;
  room_code: string;
  mode: MatchMode;
  status: 'waiting' | 'active' | 'finished' | 'cancelled';
  turn: number;
  turn_seed: number;
  host_id: string;
  guest_id: string | null;
  host_snapshot: RivalRecord;
  guest_snapshot: RivalRecord | null;
  host_move: string | null;
  guest_move: string | null;
  winner_side: MatchRole | null;
  created_at: string;
  updated_at: string;
}

export interface OnlineMatchSession {
  roomId: string;
  roomCode: string;
  mode: MatchMode;
  role: MatchRole;
  opponent: RivalRecord;
  initialTurnSeed: number;
}

export type MatchStartResult =
  | { kind: 'matched'; session: OnlineMatchSession }
  | { kind: 'waiting'; roomId: string; roomCode: string; mode: MatchMode }
  | { kind: 'error'; message: string };

export function randomRoomPin(): string {
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function normalizeRoomPin(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function randomSeed(): number {
  return Math.max(1, Math.floor(Math.random() * 0x7fffffff));
}

/**
 * Packs a PalmateCharacter (with full stats, real palmSigil, and equipped 4 moves)
 * into a battle snapshot stored inside battle_rooms.
 */
export function characterToBattleSnapshot(player: PalmateCharacter): RivalRecord {
  const stats = totalStats(player);
  return {
    id: player.id,
    name: player.name,
    code: player.code,
    archetype: player.archetype,
    bodyStyle: player.bodyStyle,
    motionStyle: player.motionStyle,
    genes: player.genes,
    stats,
    traits: player.traits,
    bio: player.bio,
    palmSigil: player.palmSigil,
    equippedMoves: player.equippedMoves.slice(0, 4),
    palmPreview: player.palmPreview,
    scannedAt: Date.now(),
    source: 'db',
  };
}

/**
 * ONLINE MATCH (random matchmaking):
 * Joins any recent waiting 'online' room from another player, or creates one and waits.
 */
export async function startOnlineMatch(
  player: PalmateCharacter
): Promise<MatchStartResult> {
  if (!isSupabaseConfigured()) {
    return { kind: 'error', message: 'NO DB' };
  }
  const client = getSupabaseClient();
  if (!client) return { kind: 'error', message: 'NO DB' };

  const mySnap = characterToBattleSnapshot(player);
  const cutoffIso = new Date(Date.now() - 3 * 60 * 1000).toISOString();

  try {
    // 1. Search for an open waiting online room from someone else
    const { data: candidates } = await client
      .from('battle_rooms')
      .select('*')
      .eq('mode', 'online')
      .eq('status', 'waiting')
      .neq('host_id', player.id)
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: true })
      .limit(5);

    if (Array.isArray(candidates)) {
      for (const cand of candidates as BattleRoomRow[]) {
        const { data: claimed, error: claimErr } = await client
          .from('battle_rooms')
          .update({
            guest_id: player.id,
            guest_snapshot: mySnap,
            status: 'active',
          })
          .eq('id', cand.id)
          .eq('status', 'waiting')
          .select('*')
          .maybeSingle();

        if (!claimErr && claimed) {
          const row = claimed as BattleRoomRow;
          return {
            kind: 'matched',
            session: {
              roomId: row.id,
              roomCode: row.room_code,
              mode: 'online',
              role: 'guest',
              opponent: row.host_snapshot,
              initialTurnSeed: row.turn_seed,
            },
          };
        }
      }
    }

    // 2. Otherwise open a new waiting room as host
    const autoCode = `ON-${randomRoomPin()}`;
    const { data: created, error: createErr } = await client
      .from('battle_rooms')
      .insert({
        room_code: autoCode,
        mode: 'online',
        status: 'waiting',
        turn: 1,
        turn_seed: randomSeed(),
        host_id: player.id,
        host_snapshot: mySnap,
      })
      .select('*')
      .single();

    if (createErr || !created) {
      return { kind: 'error', message: 'MATCH ERR' };
    }
    const row = created as BattleRoomRow;
    return {
      kind: 'waiting',
      roomId: row.id,
      roomCode: row.room_code,
      mode: 'online',
    };
  } catch {
    return { kind: 'error', message: 'NET ERR' };
  }
}

/**
 * ROOM MATCH (4-digit PIN room):
 * If someone is already waiting in `pin`, joins as guest immediately.
 * Otherwise opens room `pin` as host and waits for your friend to enter the same PIN!
 */
export async function enterRoomMatch(
  player: PalmateCharacter,
  rawPin: string
): Promise<MatchStartResult> {
  if (!isSupabaseConfigured()) {
    return { kind: 'error', message: 'NO DB' };
  }
  const client = getSupabaseClient();
  if (!client) return { kind: 'error', message: 'NO DB' };

  const pin = normalizeRoomPin(rawPin);
  if (pin.length < 2) {
    return { kind: 'error', message: '4-DIGIT PIN' };
  }

  const mySnap = characterToBattleSnapshot(player);
  const cutoffIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  try {
    // 1. Check if a friend already opened this PIN room
    const { data: waitingRooms } = await client
      .from('battle_rooms')
      .select('*')
      .eq('mode', 'room')
      .eq('status', 'waiting')
      .eq('room_code', pin)
      .neq('host_id', player.id)
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .limit(3);

    if (Array.isArray(waitingRooms)) {
      for (const cand of waitingRooms as BattleRoomRow[]) {
        const { data: claimed, error: claimErr } = await client
          .from('battle_rooms')
          .update({
            guest_id: player.id,
            guest_snapshot: mySnap,
            status: 'active',
          })
          .eq('id', cand.id)
          .eq('status', 'waiting')
          .select('*')
          .maybeSingle();

        if (!claimErr && claimed) {
          const row = claimed as BattleRoomRow;
          return {
            kind: 'matched',
            session: {
              roomId: row.id,
              roomCode: row.room_code,
              mode: 'room',
              role: 'guest',
              opponent: row.host_snapshot,
              initialTurnSeed: row.turn_seed,
            },
          };
        }
      }
    }

    // 2. Cancel any stale waiting room by the same host with same PIN before creating fresh
    await client
      .from('battle_rooms')
      .update({ status: 'cancelled' })
      .eq('mode', 'room')
      .eq('status', 'waiting')
      .eq('room_code', pin)
      .eq('host_id', player.id);

    const { data: created, error: createErr } = await client
      .from('battle_rooms')
      .insert({
        room_code: pin,
        mode: 'room',
        status: 'waiting',
        turn: 1,
        turn_seed: randomSeed(),
        host_id: player.id,
        host_snapshot: mySnap,
      })
      .select('*')
      .single();

    if (createErr || !created) {
      return { kind: 'error', message: 'ROOM ERR' };
    }
    const row = created as BattleRoomRow;
    return {
      kind: 'waiting',
      roomId: row.id,
      roomCode: row.room_code,
      mode: 'room',
    };
  } catch {
    return { kind: 'error', message: 'NET ERR' };
  }
}

export async function cancelWaitingRoom(roomId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client
      .from('battle_rooms')
      .update({ status: 'cancelled' })
      .eq('id', roomId)
      .eq('status', 'waiting');
  } catch {
    // Non-fatal
  }
}

/**
 * Subscribes to live battle_rooms updates via Supabase Realtime + 1.5s poll fallback
 * so matches and turns never stall on mobile networks.
 */
export function subscribeToBattleRoom(
  roomId: string,
  onUpdate: (row: BattleRoomRow) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  let active = true;
  let lastSig = '';

  const emitIfChanged = (row: BattleRoomRow | null) => {
    if (!active || !row) return;
    const sig = `${row.status}:${row.turn}:${row.host_move ?? ''}:${row.guest_move ?? ''}:${row.winner_side ?? ''}:${row.guest_id ?? ''}`;
    if (sig === lastSig) return;
    lastSig = sig;
    onUpdate(row);
  };

  const channel = client
    .channel(`battle_room_${roomId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'battle_rooms',
        filter: `id=eq.${roomId}`,
      },
      (payload) => {
        emitIfChanged(payload.new as BattleRoomRow);
      }
    )
    .subscribe();

  const pollOnce = async () => {
    try {
      const { data } = await client
        .from('battle_rooms')
        .select('*')
        .eq('id', roomId)
        .maybeSingle();
      if (data) emitIfChanged(data as BattleRoomRow);
    } catch {
      // Non-fatal
    }
  };

  pollOnce();
  const pollId = setInterval(pollOnce, 1500);

  return () => {
    active = false;
    clearInterval(pollId);
    client.removeChannel(channel);
  };
}

export async function submitTurnMove(
  roomId: string,
  role: MatchRole,
  turn: number,
  moveId: string
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  try {
    const patch = role === 'host' ? { host_move: moveId } : { guest_move: moveId };
    const { error } = await client
      .from('battle_rooms')
      .update(patch)
      .eq('id', roomId)
      .eq('turn', turn)
      .eq('status', 'active');
    return !error;
  } catch {
    return false;
  }
}

export async function advanceOnlineTurn(
  roomId: string,
  currentTurn: number
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client
      .from('battle_rooms')
      .update({
        turn: currentTurn + 1,
        turn_seed: randomSeed(),
        host_move: null,
        guest_move: null,
      })
      .eq('id', roomId)
      .eq('turn', currentTurn)
      .eq('status', 'active');
  } catch {
    // Non-fatal
  }
}

export async function finishOnlineRoom(
  roomId: string,
  winnerSide: MatchRole
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client
      .from('battle_rooms')
      .update({
        status: 'finished',
        winner_side: winnerSide,
      })
      .eq('id', roomId)
      .neq('status', 'finished');
  } catch {
    // Non-fatal
  }
}
