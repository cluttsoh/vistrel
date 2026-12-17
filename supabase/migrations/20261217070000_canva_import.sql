-- Canva import.
--
-- Church staff connect their own Canva account and bring designs into the
-- library. Imported graphics are normal media rows (same approval and campus
-- rules as uploads); the canva_* columns remember where each one came from so
-- "Update from Canva" can re-pull the latest version in place.
--
-- canva_connections holds each person's Canva sign-in. The tokens are
-- encrypted by the app before they are stored, and only the server (service
-- role) can read or write the table: no client policies at all.

create table public.canva_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  canva_user_id text,
  display_name text,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  scopes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

revoke all on public.canva_connections from anon, authenticated;
grant all on public.canva_connections to service_role;
alter table public.canva_connections enable row level security;

comment on table public.canva_connections is
  'Per-person Canva sign-in (tokens encrypted by the app). Server only.';

alter table public.media
  add column canva_design_id text,
  add column canva_page integer check (canva_page is null or canva_page >= 1),
  add column canva_fit text check (canva_fit is null or canva_fit in ('fill', 'fit', 'original')),
  add column canva_synced_at timestamptz;

create index media_canva_design_idx on public.media (org_id, canva_design_id)
  where canva_design_id is not null;
