-- Vistrel Cloud: emergency takeover and screens side by side
--
--   * panel_groups.wiring: how a group of screens hung side by side gets its
--     pictures. 'separate' = each screen has its own player (default, and how
--     groups worked before). 'chained' = the screens are daisy-chained over
--     HDMI and the first screen's player drives the whole wall as one wide
--     canvas, so only that player is sent programs and alerts.
--   * emergency_alerts: one-tap alerts (severe weather, lockdown, lost child,
--     evacuate, or a custom message) that take over every or selected screens
--     ahead of any schedule, until ended or until ends_at. At most one open
--     alert per organization: starting a new one ends the old one.
--     start_emergency() / end_emergency() do the checks and the audit entry;
--     the app then queues high-priority publish jobs for the players.

alter table public.panel_groups
  add column wiring text not null default 'separate' check (wiring in ('separate', 'chained'));

-- A screen hangs in one place: it can belong to only one group. (Skipped,
-- with a notice, if existing data already has a screen in two groups; the app
-- enforces it too.)
do $$
begin
  if exists (select 1 from public.panel_group_members group by panel_id having count(*) > 1) then
    raise notice 'a screen is in more than one group; panel_group_members_one_group not created';
  else
    create unique index panel_group_members_one_group on public.panel_group_members (panel_id);
  end if;
end;
$$;

create table public.emergency_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  preset text not null check (preset in ('weather', 'lockdown', 'lost', 'evacuate', 'custom')),
  headline text not null check (length(trim(headline)) between 1 and 60),
  message text not null default '' check (length(message) <= 240),
  all_screens boolean not null,
  -- Every screen the alert covers (all screens of a chained wall included).
  panel_ids uuid[] not null check (cardinality(panel_ids) between 1 and 500),
  -- The players it was sent to (a chained wall's first screen stands for the wall).
  sent_to uuid[] not null check (cardinality(sent_to) between 1 and 500),
  -- One picture per screen size: {"1080x1920": {"path", "md5", "bytes", "width", "height"}}.
  images jsonb not null check (jsonb_typeof(images) = 'object'),
  started_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  -- Null = until someone ends it (players still stop after 24 hours).
  ends_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references public.profiles (id) on delete set null,
  unique (id, org_id),
  check (ends_at is null or ends_at > started_at)
);
create unique index emergency_alerts_one_open on public.emergency_alerts (org_id) where ended_at is null;
create index emergency_alerts_org_idx on public.emergency_alerts (org_id, started_at desc);
comment on table public.emergency_alerts is 'Emergency takeovers. Written only through start_emergency / end_emergency.';

grant select on public.emergency_alerts to authenticated;
alter table public.emergency_alerts enable row level security;
create policy emergency_alerts_select on public.emergency_alerts for select to authenticated
using (private.can_read_org(org_id));

-- Starts an alert (ending any open one first). Editors and up, or staff assisting.
create function public.start_emergency(
  target_org uuid,
  preset text,
  headline text,
  message text,
  all_screens boolean,
  panel_ids uuid[],
  sent_to uuid[],
  images jsonb,
  minutes integer
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  new_id uuid;
  bad integer;
  img record;
begin
  if not private.has_org_role(target_org, 'owner', 'admin', 'editor') then
    raise exception 'only editors can start an emergency message' using errcode = '42501';
  end if;
  if minutes is not null and (minutes < 1 or minutes > 1440) then
    raise exception 'an emergency message lasts 1 minute to 24 hours';
  end if;

  -- Every screen must be this organization's own.
  select count(*) into bad
  from unnest(panel_ids || sent_to) as t(pid)
  where not exists (select 1 from public.panels p where p.id = t.pid and p.org_id = target_org);
  if bad > 0 then
    raise exception 'unknown screen' using errcode = '42501';
  end if;
  if not (sent_to <@ panel_ids) then
    raise exception 'players must be among the screens';
  end if;

  -- Pictures must live in the organization's own storage folder.
  for img in select value from jsonb_each(images) loop
    if jsonb_typeof(img.value) <> 'object'
       or split_part(img.value ->> 'path', '/', 1) <> target_org::text
       or (img.value ->> 'path') like '%..%' then
      raise exception 'emergency pictures must be in your own library folder' using errcode = '42501';
    end if;
  end loop;

  update public.emergency_alerts
     set ended_at = now(), ended_by = (select auth.uid())
   where org_id = target_org and ended_at is null;

  insert into public.emergency_alerts
    (org_id, preset, headline, message, all_screens, panel_ids, sent_to, images, started_by, ends_at)
  values
    (target_org, preset, left(trim(headline), 60), left(coalesce(message, ''), 240), all_screens,
     panel_ids, sent_to, images, (select auth.uid()),
     case when minutes is null then null else now() + make_interval(mins => minutes) end)
  returning id into new_id;

  perform private.write_audit(target_org, 'emergency.started', 'emergency_alerts', new_id::text,
    jsonb_build_object('preset', preset, 'headline', left(trim(headline), 60), 'screens', cardinality(panel_ids),
                       'minutes', minutes));
  return new_id;
end;
$$;

-- Ends an alert. Returns false if it had already ended.
create function public.end_emergency(target_alert uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  org uuid;
  open_alert boolean;
begin
  select org_id, ended_at is null into org, open_alert from public.emergency_alerts where id = target_alert for update;
  if org is null then
    raise exception 'alert not found' using errcode = 'P0002';
  end if;
  if not private.has_org_role(org, 'owner', 'admin', 'editor') then
    raise exception 'only editors can end an emergency message' using errcode = '42501';
  end if;
  if not open_alert then
    return false;
  end if;
  update public.emergency_alerts set ended_at = now(), ended_by = (select auth.uid()) where id = target_alert;
  perform private.write_audit(org, 'emergency.ended', 'emergency_alerts', target_alert::text, '{}'::jsonb);
  return true;
end;
$$;

revoke execute on function public.start_emergency(uuid, text, text, text, boolean, uuid[], uuid[], jsonb, integer) from public, anon;
grant execute on function public.start_emergency(uuid, text, text, text, boolean, uuid[], uuid[], jsonb, integer) to authenticated;
revoke execute on function public.end_emergency(uuid) from public, anon;
grant execute on function public.end_emergency(uuid) to authenticated;
