-- Vistrel Cloud: auth hooks, staff/admin RPCs, support sessions, audit, queue

-- ---------------------------------------------------------------------------
-- Profiles are created for every new auth user.
-- ---------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create function private.write_audit(
  target_org uuid,
  action text,
  entity_type text,
  entity_id text,
  details jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  -- While a whole tenant is being deleted its rows cascade away; skip their audit.
  if target_org is not null and not exists (select 1 from public.organizations where id = target_org) then
    return;
  end if;
  insert into public.audit_log (org_id, actor_id, actor_is_staff, support_session_id,
                                action, entity_type, entity_id, details)
  values (
    target_org,
    actor,
    actor is not null and exists (select 1 from public.platform_staff where user_id = actor),
    case when target_org is null then null else private.active_assist_session(target_org) end,
    action, entity_type, entity_id, coalesce(details, '{}'::jsonb)
  );
end;
$$;

-- Generic row trigger: records who changed which tenant row.
create function private.audit_row()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
  changed jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb) into changed
    from jsonb_each(to_jsonb(new)) n
    where n.key not in ('updated_at')
      and n.value is distinct from (to_jsonb(old) -> n.key);
    if changed = '{}'::jsonb then
      return new;
    end if;
  end if;

  perform private.write_audit(
    private.try_uuid(rec ->> 'org_id'),
    lower(tg_op),
    tg_table_name,
    coalesce(rec ->> 'id', rec ->> 'panel_id', rec ->> 'group_id'),
    case tg_op when 'UPDATE' then jsonb_build_object('changed', changed) else '{}'::jsonb end
  );
  return coalesce(new, old);
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'campuses', 'memberships', 'invitations', 'panels', 'panel_groups',
    'panel_group_members', 'media', 'playlists', 'schedules'
  ] loop
    execute format(
      'create trigger audit_row after insert or update or delete on public.%I
         for each row execute function private.audit_row()', t);
  end loop;
end;
$$;

-- Organizations use org id = row id.
create function private.audit_organization()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at' then
    perform private.write_audit(new.id, 'update', 'organizations', new.id::text,
      jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)));
  end if;
  return new;
end;
$$;
create trigger audit_organization after update on public.organizations
  for each row execute function private.audit_organization();

-- ---------------------------------------------------------------------------
-- Tenant-facing RPCs
-- ---------------------------------------------------------------------------

-- Accept every open invitation addressed to the caller's email.
-- Returns the organizations joined.
create function public.accept_pending_invitations()
returns setof uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_email text;
  inv record;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select lower(email) into my_email from auth.users where id = me;

  for inv in
    select * from public.invitations
    where email = my_email and accepted_at is null and expires_at > now()
    for update
  loop
    insert into public.memberships (org_id, user_id, campus_id, role)
    values (inv.org_id, me, inv.campus_id, inv.role)
    on conflict (org_id, user_id, campus_id) do update set role = excluded.role;
    update public.invitations set accepted_at = now() where id = inv.id;
    return next inv.org_id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff RPCs. Each checks the caller's staff role and writes the audit log.
-- ---------------------------------------------------------------------------

create function public.admin_create_organization(
  org_name text,
  org_slug text,
  owner_email text,
  org_kind public.org_kind default 'church',
  org_time_zone text default 'America/New_York',
  org_plan text default 'pilot'
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not private.is_staff('platform_owner', 'support') then
    raise exception 'staff only' using errcode = '42501';
  end if;

  insert into public.organizations (name, slug, kind, time_zone, plan)
  values (org_name, org_slug, org_kind, org_time_zone, org_plan)
  returning id into new_id;

  insert into public.organization_vnnox (org_id) values (new_id);

  insert into public.invitations (org_id, email, role, invited_by)
  values (new_id, lower(trim(owner_email)), 'owner', auth.uid());

  perform private.write_audit(new_id, 'organization.create', 'organizations', new_id::text,
    jsonb_build_object('owner_email', lower(trim(owner_email)), 'kind', org_kind));
  return new_id;
end;
$$;

-- Suspend, reactivate or disconnect a tenant.
create function public.admin_set_organization_status(
  target_org uuid,
  new_status public.org_status,
  reason text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_staff('platform_owner', 'support') then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if new_status = 'disconnected' and not private.is_staff('platform_owner') then
    raise exception 'only a platform owner can disconnect an organization' using errcode = '42501';
  end if;
  if length(trim(coalesce(reason, ''))) = 0 then
    raise exception 'a reason is required';
  end if;

  update public.organizations
  set status = new_status, status_reason = reason, status_changed_at = now()
  where id = target_org;
  if not found then
    raise exception 'organization not found';
  end if;

  perform private.write_audit(target_org, 'organization.status', 'organizations', target_org::text,
    jsonb_build_object('status', new_status, 'reason', reason));
end;
$$;

-- Add panels to the registry by serial number (unassigned or straight to a tenant).
create function public.admin_register_panels(
  serials text[],
  target_org uuid default null,
  target_campus uuid default null,
  panel_model text default null,
  panel_width integer default null,
  panel_height integer default null
)
returns setof public.panels
language plpgsql security definer
set search_path = ''
as $$
declare
  s text;
  p public.panels;
begin
  if not private.is_staff('platform_owner', 'support', 'installer') then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if coalesce(array_length(serials, 1), 0) = 0 or array_length(serials, 1) > 100 then
    raise exception 'register between 1 and 100 serial numbers at a time';
  end if;

  foreach s in array serials loop
    insert into public.panels (serial_number, org_id, campus_id, model, width_px, height_px)
    values (upper(trim(s)), target_org, target_campus, panel_model, panel_width, panel_height)
    returning * into p;
    insert into public.panel_vnnox (panel_id) values (p.id);
    return next p;
  end loop;
end;
$$;

-- Assign (or move) a panel to a tenant. Clears the old tenant's groups and
-- schedules for that panel so no cross-tenant reference survives the move.
create function public.admin_assign_panel(
  target_panel uuid,
  target_org uuid,
  target_campus uuid default null,
  new_friendly_name text default null
)
returns public.panels
language plpgsql security definer
set search_path = ''
as $$
declare
  old_org uuid;
  p public.panels;
begin
  if not private.is_staff('platform_owner', 'support', 'installer') then
    raise exception 'staff only' using errcode = '42501';
  end if;

  select org_id into old_org from public.panels where id = target_panel for update;
  if not found then
    raise exception 'panel not found';
  end if;

  if old_org is distinct from target_org and old_org is not null then
    delete from public.panel_group_members where panel_id = target_panel;
    delete from public.schedules where panel_id = target_panel;
  end if;

  update public.panels
  set org_id = target_org,
      campus_id = target_campus,
      friendly_name = coalesce(new_friendly_name, case when old_org is distinct from target_org then null else friendly_name end)
  where id = target_panel
  returning * into p;

  if old_org is not null and old_org is distinct from target_org then
    perform private.write_audit(old_org, 'panel.unassigned', 'panels', target_panel::text,
      jsonb_build_object('to_org', target_org));
  end if;
  return p;
end;
$$;

-- Start a "view as" session. mode 'assist' lets the staff member make changes,
-- requires a reason, and every change made is tagged with this session.
create function public.start_support_session(
  target_org uuid,
  session_mode public.support_mode default 'view',
  session_reason text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if session_mode = 'assist' and not private.is_staff('platform_owner', 'support') then
    raise exception 'only support staff can make changes for a tenant' using errcode = '42501';
  end if;
  if session_mode = 'view' and not private.can_read_all_tenants() then
    raise exception 'staff only' using errcode = '42501';
  end if;

  -- One open session per staff member per tenant.
  update public.support_sessions set ended_at = now()
  where staff_user_id = auth.uid() and org_id = target_org and ended_at is null;

  insert into public.support_sessions (staff_user_id, org_id, mode, reason)
  values (auth.uid(), target_org, session_mode, session_reason)
  returning id into new_id;

  perform private.write_audit(target_org, 'support.' || session_mode || '.start', 'support_sessions',
    new_id::text, jsonb_build_object('reason', session_reason));
  return new_id;
end;
$$;

create function public.end_support_session(target_org uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.support_sessions set ended_at = now()
  where staff_user_id = auth.uid() and org_id = target_org and ended_at is null;
  if found then
    perform private.write_audit(target_org, 'support.end', 'support_sessions', null, '{}'::jsonb);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Publish queue (service role only). Claims due jobs without double-sending
-- when several workers run at once.
-- ---------------------------------------------------------------------------
create function public.claim_publish_jobs(max_jobs integer default 10)
returns setof public.publish_jobs
language sql
set search_path = ''
as $$
  update public.publish_jobs j
  set status = 'sending', attempts = j.attempts + 1, updated_at = now()
  where j.id in (
    select id from public.publish_jobs
    where status = 'queued' and run_after <= now()
    order by priority desc, run_after
    limit max_jobs
    for update skip locked
  )
  returning j.*;
$$;

-- Function privileges: nothing for anon; staff/tenant RPCs for signed-in users
-- (each checks roles itself); the queue for the service role only.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.accept_pending_invitations() to authenticated;
grant execute on function public.admin_create_organization(text, text, text, public.org_kind, text, text) to authenticated;
grant execute on function public.admin_set_organization_status(uuid, public.org_status, text) to authenticated;
grant execute on function public.admin_register_panels(text[], uuid, uuid, text, integer, integer) to authenticated;
grant execute on function public.admin_assign_panel(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.start_support_session(uuid, public.support_mode, text) to authenticated;
grant execute on function public.end_support_session(uuid) to authenticated;
grant execute on function public.claim_publish_jobs(integer) to service_role;

revoke execute on all functions in schema private from public, anon;
