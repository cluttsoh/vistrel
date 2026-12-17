-- Vistrel Cloud: campus-scoped management
--
-- Follows 20261217010000 (content by campus). A membership tied to a campus
-- now also limits who may manage screens, screen groups, screen times,
-- people and emergency messages:
--   * Screens: rename or move a screen, and set its on/off and brightness
--     times, only with an owner/admin role church-wide or at the screen's
--     campus. Moving a screen to another campus needs a role at both.
--   * Groups (screens side by side): a group's campus is its owner. A
--     church-wide group (no campus) needs a church-wide role, and every
--     screen in a group must be one the caller manages.
--   * People: owners manage everyone where they hold the role; admins manage
--     editors and contributors. A campus admin therefore manages only people
--     invited to their campus, never church-wide memberships.
--   * Emergencies: a campus editor can start one only on their campus's
--     screens, and end one only if they could manage every screen it covers.
--     Starting one still replaces the open alert, but not if that alert
--     covers screens the caller can't manage (another campus's emergency
--     stays on); the app explains that case.
-- Church-wide roles keep church-wide control. Reads are unchanged, and every
-- rule still requires membership in the organization.

-- ---------------------------------------------------------------------------
-- Screens
-- ---------------------------------------------------------------------------
drop policy panels_update on public.panels;
create policy panels_update on public.panels for update to authenticated
using (org_id is not null and private.has_campus_role(org_id, campus_id, 'owner', 'admin'))
with check (org_id is not null and private.has_campus_role(org_id, campus_id, 'owner', 'admin'));

drop policy panel_power_rules_write on public.panel_power_rules;
create policy panel_power_rules_write on public.panel_power_rules for all to authenticated
using (private.has_campus_role(org_id, private.target_campus(panel_id, null), 'owner', 'admin'))
with check (private.has_campus_role(org_id, private.target_campus(panel_id, null), 'owner', 'admin'));

-- ---------------------------------------------------------------------------
-- Groups of screens
-- ---------------------------------------------------------------------------
drop policy panel_groups_write on public.panel_groups;
create policy panel_groups_write on public.panel_groups for all to authenticated
using (private.has_campus_role(org_id, campus_id, 'owner', 'admin'))
with check (private.has_campus_role(org_id, campus_id, 'owner', 'admin'));

drop policy panel_group_members_write on public.panel_group_members;
create policy panel_group_members_write on public.panel_group_members for all to authenticated
using (
  private.has_campus_role(org_id, private.target_campus(null, group_id), 'owner', 'admin')
  and private.has_campus_role(org_id, private.target_campus(panel_id, null), 'owner', 'admin')
)
with check (
  private.has_campus_role(org_id, private.target_campus(null, group_id), 'owner', 'admin')
  and private.has_campus_role(org_id, private.target_campus(panel_id, null), 'owner', 'admin')
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
drop policy memberships_insert on public.memberships;
drop policy memberships_update on public.memberships;
drop policy memberships_delete on public.memberships;
create policy memberships_insert on public.memberships for insert to authenticated
with check (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
);
create policy memberships_update on public.memberships for update to authenticated
using (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
)
with check (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
);
create policy memberships_delete on public.memberships for delete to authenticated
using (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
);

drop policy invitations_select on public.invitations;
drop policy invitations_write on public.invitations;
create policy invitations_select on public.invitations for select to authenticated
using (private.has_campus_role(org_id, campus_id, 'owner', 'admin') or private.can_read_all_tenants());
create policy invitations_write on public.invitations for all to authenticated
using (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
)
with check (
  private.has_campus_role(org_id, campus_id, 'owner')
  or (private.has_campus_role(org_id, campus_id, 'admin') and role in ('editor', 'contributor'))
);

-- ---------------------------------------------------------------------------
-- Emergencies
-- ---------------------------------------------------------------------------

-- True if the caller holds one of the roles for every listed screen's campus.
create function private.covers_screens(target_org uuid, screens uuid[], variadic roles public.org_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from unnest(screens) as t(pid)
    join public.panels p on p.id = t.pid and p.org_id = target_org
    -- Screens since moved to another organization no longer count.
    where not private.has_campus_role(target_org, p.campus_id, variadic roles)
  );
$$;
grant execute on function private.covers_screens(uuid, uuid[], public.org_role[]) to authenticated, service_role;

create or replace function public.start_emergency(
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
  open_screens uuid[];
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
  -- ...and at a campus where the caller may send emergencies.
  if not private.covers_screens(target_org, panel_ids, 'owner', 'admin', 'editor') then
    raise exception 'you can send emergency messages only to your own campus''s screens' using errcode = '42501';
  end if;

  -- Pictures must live in the organization's own storage folder.
  for img in select value from jsonb_each(images) loop
    if jsonb_typeof(img.value) <> 'object'
       or split_part(img.value ->> 'path', '/', 1) <> target_org::text
       or (img.value ->> 'path') like '%..%' then
      raise exception 'emergency pictures must be in your own library folder' using errcode = '42501';
    end if;
  end loop;

  -- One open alert per organization. Never end another campus's emergency.
  select a.panel_ids into open_screens
  from public.emergency_alerts a
  where a.org_id = target_org and a.ended_at is null
    and (a.ends_at is null or a.ends_at > now())
  for update;
  if open_screens is not null
     and not private.covers_screens(target_org, open_screens, 'owner', 'admin', 'editor') then
    raise exception 'another campus has an emergency message on' using errcode = '55006';
  end if;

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

create or replace function public.end_emergency(target_alert uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  org uuid;
  open_alert boolean;
  screens uuid[];
begin
  select org_id, ended_at is null, panel_ids into org, open_alert, screens
  from public.emergency_alerts where id = target_alert for update;
  if org is null then
    raise exception 'alert not found' using errcode = 'P0002';
  end if;
  if not private.has_org_role(org, 'owner', 'admin', 'editor')
     or not private.covers_screens(org, screens, 'owner', 'admin', 'editor') then
    raise exception 'only editors for every screen it covers can end this emergency message' using errcode = '42501';
  end if;
  if not open_alert then
    return false;
  end if;
  update public.emergency_alerts set ended_at = now(), ended_by = (select auth.uid()) where id = target_alert;
  perform private.write_audit(org, 'emergency.ended', 'emergency_alerts', target_alert::text, '{}'::jsonb);
  return true;
end;
$$;
