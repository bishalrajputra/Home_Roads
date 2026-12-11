-- Home Roads: social world database (run once in Supabase → SQL Editor → New query → Run)
-- Safe to run again: it only creates what is missing.

-- 1. Player profiles (one per account)
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  gender text not null default 'male' check (gender in ('male','female')),
  status text default '' check (char_length(status) <= 140),
  contact text default '' check (char_length(contact) <= 60),
  share_contact boolean not null default false,
  share_location boolean not null default false,   -- off until the player turns it on
  lat double precision,                            -- stored rounded to about 1 km
  lon double precision,
  last_seen timestamptz default now(),
  created_at timestamptz default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own profile read" on public.profiles;
drop policy if exists "own profile write" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read" on public.profiles for select using (auth.uid() = id);
create policy "own profile write" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);

-- What other players may see: contact and location only when the owner shares them
create or replace view public.public_profiles as
  select id, name, gender, status,
         case when share_contact then contact end as contact,
         case when share_location then round(lat::numeric, 2)::float8 end as lat,
         case when share_location then round(lon::numeric, 2)::float8 end as lon,
         last_seen
  from public.profiles;
revoke all on public.public_profiles from anon;
grant select on public.public_profiles to authenticated;

-- 2. Saved contacts and blocks
create table if not exists public.contacts (
  owner uuid references auth.users on delete cascade,
  other uuid references auth.users on delete cascade,
  created_at timestamptz default now(),
  primary key (owner, other)
);
alter table public.contacts enable row level security;
drop policy if exists "own contacts" on public.contacts;
create policy "own contacts" on public.contacts for all using (auth.uid() = owner) with check (auth.uid() = owner);

create table if not exists public.blocks (
  owner uuid references auth.users on delete cascade,
  other uuid references auth.users on delete cascade,
  primary key (owner, other)
);
alter table public.blocks enable row level security;
drop policy if exists "own blocks" on public.blocks;
create policy "own blocks" on public.blocks for all using (auth.uid() = owner) with check (auth.uid() = owner);

-- 3. Private messages
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references auth.users on delete cascade default auth.uid(),
  to_id uuid not null references auth.users on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz default now()
);
create index if not exists messages_pair on public.messages (to_id, from_id, created_at);
alter table public.messages enable row level security;
drop policy if exists "read my messages" on public.messages;
drop policy if exists "send messages" on public.messages;
create policy "read my messages" on public.messages for select using (auth.uid() in (from_id, to_id));
create policy "send messages" on public.messages for insert with check (
  auth.uid() = from_id
  and not exists (select 1 from public.blocks b where b.owner = to_id and b.other = auth.uid())
);

-- 4. Live updates for new messages
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
