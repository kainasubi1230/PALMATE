-- ============================================================================
-- PALMATE Supabase Postgres Schema
-- Stores 100% of each hand creature's individuality without lossy bit-packing:
-- custom name, real 8x6 Frangi palm sigil, 32x32 PALM MAP, full genes,
-- real rPPG/IMU bio readout, unlocked/equipped 4-move loadout, bonus stats & wins.
-- ============================================================================

create table if not exists public.mates (
  id text primary key,
  share_code text unique not null,
  device_id text not null,
  name text not null,
  archetype text not null,
  body_style text not null,
  motion_style text not null,
  genes jsonb not null,
  base_stats jsonb not null,
  bonus_stats jsonb not null default '{"hp":0,"atk":0,"spd":0,"def":0}'::jsonb,
  traits jsonb not null default '[]'::jsonb,
  bio jsonb not null,
  palm_sigil jsonb,
  palm_preview jsonb,
  hand_signature jsonb,
  unlocked_moves jsonb not null default '[]'::jsonb,
  equipped_moves jsonb not null default '[]'::jsonb,
  level integer not null default 1 check (level between 1 and 10),
  exp integer not null default 0 check (exp >= 0),
  stat_points integer not null default 0 check (stat_points >= 0),
  mood integer not null default 3,
  wins integer not null default 0,
  losses integer not null default 0,
  games_played integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_mates_device_id on public.mates (device_id);
create index if not exists idx_mates_updated_at on public.mates (updated_at desc);

create or replace function public.set_mates_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_mates_updated_at on public.mates;
create trigger trg_mates_updated_at
  before update on public.mates
  for each row
  execute function public.set_mates_updated_at();

grant usage on schema public to anon, authenticated;
grant select, insert, update on public.mates to anon, authenticated;

alter table public.mates enable row level security;

drop policy if exists "mates_public_read" on public.mates;
create policy "mates_public_read"
  on public.mates
  for select
  to anon, authenticated
  using (true);

drop policy if exists "mates_public_insert" on public.mates;
create policy "mates_public_insert"
  on public.mates
  for insert
  to anon, authenticated
  with check (char_length(name) between 1 and 16 and char_length(device_id) >= 4);

drop policy if exists "mates_public_update" on public.mates;
create policy "mates_public_update"
  on public.mates
  for update
  to anon, authenticated
  using (char_length(device_id) >= 4)
  with check (char_length(name) between 1 and 16 and char_length(device_id) >= 4);

-- ============================================================================
-- Real-time Online Match & 4-Digit Room Match (Supabase Realtime)
-- ============================================================================
create table if not exists public.battle_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  mode text not null check (mode in ('online', 'room')),
  status text not null default 'waiting' check (status in ('waiting', 'active', 'finished', 'cancelled')),
  turn integer not null default 1 check (turn >= 1),
  turn_seed integer not null default 1,
  host_id text not null,
  guest_id text,
  host_snapshot jsonb not null,
  guest_snapshot jsonb,
  host_move text,
  guest_move text,
  winner_side text check (winner_side in ('host', 'guest')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_battle_rooms_match on public.battle_rooms (mode, status, room_code, created_at desc);

create or replace function public.set_battle_rooms_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_battle_rooms_updated_at on public.battle_rooms;
create trigger trg_battle_rooms_updated_at
  before update on public.battle_rooms
  for each row
  execute function public.set_battle_rooms_updated_at();

grant usage on schema public to anon, authenticated;
grant select, insert, update on public.battle_rooms to anon, authenticated;

alter table public.battle_rooms enable row level security;

drop policy if exists "battle_rooms_read" on public.battle_rooms;
create policy "battle_rooms_read"
  on public.battle_rooms
  for select
  to anon, authenticated
  using (true);

drop policy if exists "battle_rooms_insert" on public.battle_rooms;
create policy "battle_rooms_insert"
  on public.battle_rooms
  for insert
  to anon, authenticated
  with check (char_length(host_id) >= 4 and char_length(room_code) between 2 and 16);

drop policy if exists "battle_rooms_update" on public.battle_rooms;
create policy "battle_rooms_update"
  on public.battle_rooms
  for update
  to anon, authenticated
  using (char_length(host_id) >= 4)
  with check (char_length(host_id) >= 4 and char_length(room_code) between 2 and 16);
