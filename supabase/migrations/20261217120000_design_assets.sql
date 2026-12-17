-- Vistrel Cloud: photos for the graphics editor
--
-- Additive only. One row per picture the editor fetched for a church: a free
-- stock photo (with the photographer's credit) or an AI-made background. AI
-- rows double as the job queue for the background function (queued ->
-- working -> ready | failed) and as the per-church monthly allowance.
-- Files live under "<org_id>/assets/" in the media bucket; designs that use
-- them are rendered into normal library graphics, which still go through
-- approval. Only the server (service role) reads or writes this table; the
-- app checks the caller's role first.

create table public.design_assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('stock', 'ai')),
  status text not null default 'ready' check (status in ('queued', 'working', 'ready', 'failed')),
  storage_path text check (storage_path is null or split_part(storage_path, '/', 1) = org_id::text),
  width_px integer,
  height_px integer,
  title text check (title is null or char_length(title) <= 200),
  credit text check (credit is null or char_length(credit) <= 200),
  credit_url text check (credit_url is null or char_length(credit_url) <= 500),
  source_id text check (source_id is null or char_length(source_id) <= 80),
  prompt text check (prompt is null or char_length(prompt) <= 600),
  input jsonb,
  error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index design_assets_org_idx on public.design_assets (org_id, created_at desc);
comment on table public.design_assets is 'Editor photos: stock photos with credit, AI backgrounds (also their job queue and allowance). Service role only.';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.design_assets from anon, authenticated;
grant all on public.design_assets to service_role;
alter table public.design_assets enable row level security;
