-- Vistrel Cloud: core multi-tenant schema
--
-- Tenancy model
--   organizations   = the tenant root (a church today; a school or business later)
--   memberships     = which users belong to which organization, with what role
--   platform_staff  = Vistrel / Worship Tech staff, who sit outside every tenant
--
-- Every tenant-owned row carries org_id. Row-level security (next migration)
-- only returns rows whose org_id matches one of the caller's memberships, so a
-- bug in app code can never leak one organization's data to another.
--
-- NovaStar / VNNOX identifiers live in separate staff-only tables
-- (organization_vnnox, panel_vnnox) so tenants never see player IDs.

create extension if not exists pgcrypto with schema extensions;

-- Helper functions live here. The private schema is not exposed by the Data API.
create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.org_kind as enum ('church', 'school', 'business', 'other');
create type public.org_status as enum ('active', 'suspended', 'disconnected');
create type public.org_role as enum ('owner', 'admin', 'editor', 'contributor');
create type public.staff_role as enum ('platform_owner', 'support', 'installer', 'read_only');
create type public.panel_status as enum ('unknown', 'online', 'offline');
create type public.media_kind as enum ('image', 'video');
create type public.transition_kind as enum ('cut', 'fade');
create type public.schedule_kind as enum ('default', 'weekly', 'date_range');
create type public.publish_kind as enum ('program', 'emergency', 'control', 'screenshot');
create type public.publish_status as enum ('queued', 'sending', 'succeeded', 'failed', 'cancelled');
create type public.support_mode as enum ('view', 'assist');

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'One row per auth user. Created automatically on sign-up.';

create table public.platform_staff (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role public.staff_role not null,
  created_at timestamptz not null default now()
);
comment on table public.platform_staff is 'Vistrel staff. Managed with the service role only.';

-- ---------------------------------------------------------------------------
-- Tenants
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind public.org_kind not null default 'church',
  status public.org_status not null default 'active',
  time_zone text not null default 'America/New_York',
  plan text not null default 'pilot',
  status_reason text,
  status_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.organizations is 'Tenant root. kind drives UI wording (church, school, business).';

create table public.organization_vnnox (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  workgroup_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.organization_vnnox is 'Staff/service only: the VNNOX workgroup behind each tenant.';

create table public.campuses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  address text,
  time_zone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name),
  unique (id, org_id)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  campus_id uuid,
  role public.org_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete cascade,
  unique nulls not distinct (org_id, user_id, campus_id)
);
comment on column public.memberships.campus_id is 'Null = role applies to the whole organization.';

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(email)),
  role public.org_role not null,
  campus_id uuid,
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete cascade
);
create unique index invitations_open_unique
  on public.invitations (org_id, email) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Panels (LED poster players)
-- ---------------------------------------------------------------------------
create table public.panels (
  id uuid primary key default gen_random_uuid(),
  -- Null while a panel sits in the registry before it is assigned to a tenant.
  org_id uuid references public.organizations (id) on delete set null,
  campus_id uuid,
  serial_number text not null unique,
  friendly_name text,
  model text,
  width_px integer check (width_px > 0),
  height_px integer check (height_px > 0),
  firmware_version text,
  status public.panel_status not null default 'unknown',
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete set null (campus_id),
  check (campus_id is null or org_id is not null),
  unique (id, org_id)
);
create index panels_org_idx on public.panels (org_id);

create table public.panel_vnnox (
  panel_id uuid primary key references public.panels (id) on delete cascade,
  player_id text unique,
  license_status text,
  registered_at timestamptz,
  raw jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.panel_vnnox is 'Staff/service only: VNNOX player ID and licence per panel.';

create table public.panel_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campus_id uuid,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete set null (campus_id),
  unique (org_id, name),
  unique (id, org_id)
);

create table public.panel_group_members (
  group_id uuid not null,
  org_id uuid not null,
  panel_id uuid not null,
  position smallint not null check (position >= 0),
  primary key (group_id, panel_id),
  unique (group_id, position),
  foreign key (group_id, org_id) references public.panel_groups (id, org_id) on delete cascade,
  -- A group can only contain the tenant's own panels. Moving a panel to another
  -- tenant is blocked until its groups and schedules are cleared (admin_assign_panel
  -- does that). Deferred so deleting a whole tenant can cascade in any order.
  foreign key (panel_id, org_id) references public.panels (id, org_id) on delete cascade
    deferrable initially deferred
);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
create table public.media (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campus_id uuid,
  storage_path text not null unique,
  kind public.media_kind not null,
  mime_type text not null,
  width_px integer,
  height_px integer,
  duration_ms integer,
  bytes bigint,
  md5 text,
  title text,
  shared_across_campuses boolean not null default false,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete set null (campus_id),
  unique (id, org_id),
  -- Files must live under the tenant's own folder in storage.
  check (split_part(storage_path, '/', 1) = org_id::text)
);
create index media_org_idx on public.media (org_id);

create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index playlists_org_idx on public.playlists (org_id);

create table public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null,
  org_id uuid not null,
  position integer not null check (position >= 0),
  media_id uuid not null,
  duration_seconds integer not null default 10 check (duration_seconds between 1 and 86400),
  transition public.transition_kind not null default 'fade',
  created_at timestamptz not null default now(),
  foreign key (playlist_id, org_id) references public.playlists (id, org_id) on delete cascade,
  -- Composite key guarantees a playlist can only reference its own tenant's media.
  foreign key (media_id, org_id) references public.media (id, org_id) on delete cascade,
  unique (playlist_id, position) deferrable initially deferred
);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  playlist_id uuid not null,
  panel_id uuid,
  panel_group_id uuid,
  kind public.schedule_kind not null,
  name text,
  days_of_week smallint[] check (days_of_week <@ array[0,1,2,3,4,5,6]::smallint[]),
  start_time time,
  end_time time,
  start_date date,
  end_date date,
  priority integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (playlist_id, org_id) references public.playlists (id, org_id) on delete cascade,
  foreign key (panel_group_id, org_id) references public.panel_groups (id, org_id) on delete cascade,
  foreign key (panel_id, org_id) references public.panels (id, org_id) on delete cascade
    deferrable initially deferred,
  check (num_nonnulls(panel_id, panel_group_id) = 1),
  check (kind <> 'weekly' or (days_of_week is not null and start_time is not null and end_time is not null)),
  check (kind <> 'date_range' or (start_date is not null and end_date is not null and end_date >= start_date))
);
create index schedules_org_idx on public.schedules (org_id);

-- ---------------------------------------------------------------------------
-- Delivery to NovaStar
-- ---------------------------------------------------------------------------
create table public.publish_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid references public.panels (id) on delete cascade,
  kind public.publish_kind not null,
  status public.publish_status not null default 'queued',
  -- Higher runs first. Emergency messages jump the queue.
  priority integer not null default 0,
  attempts integer not null default 0,
  run_after timestamptz not null default now(),
  -- Staff/service-only columns (see column grants): VNNOX payload and raw reply.
  payload jsonb not null default '{}'::jsonb,
  vnnox_response jsonb,
  last_error text,
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index publish_jobs_queue_idx on public.publish_jobs (status, priority desc, run_after)
  where status = 'queued';
create index publish_jobs_org_idx on public.publish_jobs (org_id, created_at desc);

create table public.vnnox_call_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete set null,
  publish_job_id uuid references public.publish_jobs (id) on delete set null,
  method text not null,
  endpoint text not null,
  status_code integer,
  vnnox_code text,
  duration_ms integer,
  request_id text,
  response jsonb,
  created_at timestamptz not null default now()
);
create index vnnox_call_log_created_idx on public.vnnox_call_log (created_at desc);
comment on table public.vnnox_call_log is 'Service only: every VNNOX call, for rate-limit and success dashboards.';

-- ---------------------------------------------------------------------------
-- Support access and audit
-- ---------------------------------------------------------------------------
create table public.support_sessions (
  id uuid primary key default gen_random_uuid(),
  staff_user_id uuid not null references public.profiles (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  mode public.support_mode not null,
  reason text,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours',
  ended_at timestamptz,
  check (mode = 'view' or length(trim(coalesce(reason, ''))) > 0)
);
create index support_sessions_active_idx on public.support_sessions (staff_user_id, org_id)
  where ended_at is null;

create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_is_staff boolean not null default false,
  support_session_id uuid references public.support_sessions (id) on delete set null,
  action text not null,
  entity_type text,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log (org_id, created_at desc);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'organizations', 'organization_vnnox', 'campuses', 'memberships',
    'panels', 'panel_vnnox', 'panel_groups', 'media', 'playlists', 'schedules', 'publish_jobs'
  ] loop
    execute format(
      'create trigger touch_updated_at before update on public.%I
         for each row execute function private.touch_updated_at()', t);
  end loop;
end;
$$;
