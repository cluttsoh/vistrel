-- Vistrel Cloud: the shared template library
--
-- Additive only. Vistrel staff publish template packs (Easter, VBS, a new
-- sermon series look...) that every church sees on Create, in its own brand
-- colours and sized for its screens. Built-in packs live in the app's code;
-- these tables hold the packs staff make in Admin, plus staff settings for the
-- built-in packs (hide one, or change its dates).
--
-- Pictures used by library designs live under "library/" in the media bucket
-- and are copied into a church's own folder when it uses the design.
-- Only the server (service role) reads or writes these tables; the app checks
-- the caller is Vistrel staff (to change them) or a church member (to read
-- published packs) first.

create table public.library_packs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  short_name text check (short_name is null or char_length(short_name) <= 30),
  blurb text check (blurb is null or char_length(blurb) <= 300),
  -- {"from":"MM-DD","to":"MM-DD"} or {"easter":[days before, days after]}; null = any time of year
  season jsonb,
  shelves text[] not null default array['church']::text[]
    check (shelves <@ array['church', 'school', 'business']::text[] and cardinality(shelves) >= 1),
  published boolean not null default false,
  sort integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.library_packs is 'Template packs Vistrel staff publish to every church. Service role only.';

create table public.library_items (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.library_packs (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null default 'events'
    check (category in ('wayfinding', 'welcome', 'seasonal', 'events', 'giving', 'menus')),
  -- the design as made, at its own size; pictures point under library/
  doc jsonb not null,
  -- the brand kit it was made in, so each church's colours can replace it
  source_brand jsonb,
  recolor boolean not null default true,
  -- where it came from (kept for the audit trail; the church may delete it later)
  source_org_id uuid references public.organizations (id) on delete set null,
  source_design_id uuid references public.designs (id) on delete set null,
  sort integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index library_items_pack_idx on public.library_items (pack_id, sort);
comment on table public.library_items is 'Designs in a library pack, stored once and made for each church on use. Service role only.';

create table public.library_pack_settings (
  pack_key text primary key check (char_length(pack_key) between 1 and 40),
  hidden boolean not null default false,
  season jsonb,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.library_pack_settings is 'Staff settings for the built-in packs (hide, or change dates). Service role only.';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.library_packs from anon, authenticated;
revoke all on public.library_items from anon, authenticated;
revoke all on public.library_pack_settings from anon, authenticated;
grant all on public.library_packs to service_role;
grant all on public.library_items to service_role;
grant all on public.library_pack_settings to service_role;
alter table public.library_packs enable row level security;
alter table public.library_items enable row level security;
alter table public.library_pack_settings enable row level security;
