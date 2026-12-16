-- Vistrel Cloud: screen health, alerts, snapshots, and power/brightness schedules
--
-- Additive only, so the app keeps working whether this runs before or after
-- the code that uses it is deployed.
--
--   * panels: health columns the publish worker keeps up to date (offline_since,
--     health_checked_at) and the last brightness / screen state we set.
--   * panel_vnnox.simulate_offline: staff switch for mock mode, so the offline
--     alert flow can be tried before real panels are live.
--   * panel_power_rules: "turn off at 10 pm", "dim to 40% at 6 pm" per screen,
--     in the screen's local time. Sent to the player itself (VNNOX scheduled
--     control), so they keep working when the internet is down.
--   * panel_alerts: one row per outage. In-app banners read these; the worker
--     emails the church's owners and admins (and anyone who opted in).
--   * alert_preferences: per person, per organization email opt-in / opt-out.
--   * panel_screenshots: "what's on the screen right now" requests. VNNOX
--     answers at an unsigned callback, so each request carries a random token
--     (only its hash is stored, and clients never see it).

-- ---------------------------------------------------------------------------
-- Health columns
-- ---------------------------------------------------------------------------
alter table public.panels
  add column offline_since timestamptz,
  add column health_checked_at timestamptz,
  add column brightness smallint check (brightness between 0 and 100),
  add column screen_on boolean;
comment on column public.panels.offline_since is 'When the player was first seen offline in the current outage. Null while online.';
comment on column public.panels.brightness is 'Last brightness Vistrel set (percent), not a reading from the panel.';
comment on column public.panels.screen_on is 'Last screen on/off Vistrel set (false = black screen).';

alter table public.panel_vnnox
  add column simulate_offline boolean not null default false;
comment on column public.panel_vnnox.simulate_offline is 'Mock mode only: health checks report this panel offline.';

create index panels_health_idx on public.panels (health_checked_at nulls first) where org_id is not null;

-- ---------------------------------------------------------------------------
-- Power and brightness schedules
-- ---------------------------------------------------------------------------
create table public.panel_power_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid not null,
  action text not null check (action in ('on', 'off', 'brightness')),
  percent smallint check (percent between 0 and 100),
  -- 0 = Sunday.
  weekdays smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  at_time time not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (panel_id, org_id) references public.panels (id, org_id) on delete cascade,
  check ((action = 'brightness') = (percent is not null))
);
create index panel_power_rules_panel_idx on public.panel_power_rules (panel_id, at_time);
comment on table public.panel_power_rules is 'Screen on/off and brightness times per screen, in the organization''s time zone.';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.panel_power_rules from anon, authenticated;
grant all on public.panel_power_rules to service_role;
grant select, insert, update, delete on public.panel_power_rules to authenticated;
alter table public.panel_power_rules enable row level security;
create policy panel_power_rules_select on public.panel_power_rules for select to authenticated
using (private.can_read_org(org_id));
create policy panel_power_rules_write on public.panel_power_rules for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin'))
with check (private.has_org_role(org_id, 'owner', 'admin'));
create trigger audit_row after insert or update or delete on public.panel_power_rules
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- Alerts
-- ---------------------------------------------------------------------------
create table public.panel_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid not null references public.panels (id) on delete cascade,
  kind text not null default 'offline' check (kind in ('offline')),
  -- When the screen went offline (opened_at is when we raised the alert).
  started_at timestamptz not null,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  emailed_at timestamptz,
  email_error text,
  resolved_emailed_at timestamptz
);
create unique index panel_alerts_one_open on public.panel_alerts (panel_id, kind) where resolved_at is null;
create index panel_alerts_org_idx on public.panel_alerts (org_id, opened_at desc);
comment on table public.panel_alerts is 'Screen outages. Written only by the publish worker (service role).';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.panel_alerts from anon, authenticated;
grant all on public.panel_alerts to service_role;
grant select on public.panel_alerts to authenticated;
alter table public.panel_alerts enable row level security;
create policy panel_alerts_select on public.panel_alerts for select to authenticated
using (private.can_read_org(org_id));

-- ---------------------------------------------------------------------------
-- Who gets alert emails. No row = the default: owners and admins yes, others no.
-- ---------------------------------------------------------------------------
create table public.alert_preferences (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  email_offline boolean not null,
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.alert_preferences from anon, authenticated;
grant all on public.alert_preferences to service_role;
grant select, insert, update, delete on public.alert_preferences to authenticated;
alter table public.alert_preferences enable row level security;
create policy alert_preferences_select on public.alert_preferences for select to authenticated
using (user_id = (select auth.uid()) or private.has_org_role(org_id, 'owner', 'admin') or private.is_staff());
create policy alert_preferences_write on public.alert_preferences for all to authenticated
using (user_id = (select auth.uid()) and private.is_member(org_id))
with check (user_id = (select auth.uid()) and private.is_member(org_id));

-- ---------------------------------------------------------------------------
-- Snapshots of what a screen is showing
-- ---------------------------------------------------------------------------
create table public.panel_screenshots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid not null references public.panels (id) on delete cascade,
  -- sha256 of the callback token. Service only.
  token_hash text not null unique,
  status text not null default 'waiting'
    check (status in ('waiting', 'received', 'ready', 'simulated', 'failed')),
  requested_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  -- VNNOX's picture link (expires after 2 hours). Service only.
  source_url text,
  -- Our copy in the media bucket: <org_id>/screenshots/<panel_id>/<id>.jpg
  path text,
  player_time text,
  received_at timestamptz,
  error text
);
create index panel_screenshots_panel_idx on public.panel_screenshots (panel_id, requested_at desc);
create index panel_screenshots_pending_idx on public.panel_screenshots (status) where status = 'received';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.panel_screenshots from anon, authenticated;
grant all on public.panel_screenshots to service_role;
grant select (id, org_id, panel_id, status, requested_by, requested_at, path, player_time, received_at, error)
  on public.panel_screenshots to authenticated;
alter table public.panel_screenshots enable row level security;
create policy panel_screenshots_select on public.panel_screenshots for select to authenticated
using (private.can_read_org(org_id));
