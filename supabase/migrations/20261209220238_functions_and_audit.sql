-- Vistrel Cloud: sign-up hook and audit log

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
