-- Vistrel Cloud: panel product catalog
--
-- Additive only, so the app keeps working whether this runs before or after
-- the code that uses it is deployed.
--
-- panel_models: the Vistrel-branded products we sell (public name + short code,
--   e.g. "Vistrel Poster Pro P1.5" / VP-P15). This is what churches see.
-- panel_model_sources: staff only. Who builds each model for us: OEM vendor,
--   vendor model number, controller, cost and specs. A model can have several
--   sources over time; exactly one is "current" (used for new registrations).
--   When a supplier changes, add a new source and make it current: the Vistrel
--   name stays, and panels already in the field keep pointing at the source
--   they were actually built by.
-- panels.model_id / panels.model_source_id: which model (and which build of
--   it) a registered panel is. panels.model keeps the Vistrel name as text, so
--   the church screens that already show it need no change.
--
-- Both catalog tables are service-role only (RLS on, no policies, no grants),
-- like panel_vnnox. Staff pages read them after their own role check.

create table public.panel_models (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,23}$'),
  name text not null unique check (length(trim(name)) between 2 and 80),
  line text not null default 'poster',
  tier text,
  pitch_label text,
  summary text,
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.panel_models is
  'Vistrel-branded panel products (public name + code). Staff/service only; churches see the name via panels.model.';

create table public.panel_model_sources (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.panel_models (id) on delete cascade,
  vendor_name text not null,
  vendor_model text not null,
  controller_platform text not null default 'novastar'
    check (controller_platform in ('novastar', 'huidu')),
  controller_model text,
  pixel_pitch_mm numeric(5, 3) check (pixel_pitch_mm > 0),
  width_px integer check (width_px > 0 and width_px <= 20000),
  height_px integer check (height_px > 0 and height_px <= 20000),
  viewable_width_mm integer check (viewable_width_mm > 0),
  viewable_height_mm integer check (viewable_height_mm > 0),
  diagonal_in numeric(5, 1),
  brightness_nits text,
  max_power_w integer,
  weight_kg numeric(6, 1),
  surface text,
  unit_cost_usd numeric(10, 2) check (unit_cost_usd >= 0),
  cost_notes text,
  specs jsonb not null default '{}'::jsonb,
  notes text,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.panel_model_sources is
  'Staff only: OEM vendor, vendor model, controller, cost and specs behind each Vistrel model.';
create index panel_model_sources_model_idx on public.panel_model_sources (model_id);
create unique index panel_model_sources_one_current
  on public.panel_model_sources (model_id) where is_current;

alter table public.panel_models enable row level security;
alter table public.panel_model_sources enable row level security;
revoke all on public.panel_models from anon, authenticated;
revoke all on public.panel_model_sources from anon, authenticated;

alter table public.panels
  add column model_id uuid references public.panel_models (id) on delete set null,
  add column model_source_id uuid references public.panel_model_sources (id) on delete set null;
comment on column public.panels.model_id is 'Vistrel catalog model. panels.model holds its name as text.';
comment on column public.panels.model_source_id is 'Which OEM build of the model this panel is (staff only).';
create index panels_model_idx on public.panels (model_id);
