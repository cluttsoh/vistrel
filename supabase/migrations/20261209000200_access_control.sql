-- Vistrel Cloud: access helpers, grants and row-level security
--
-- Rules in plain words
--   * A tenant user sees only rows of organizations they belong to, and only
--     while that organization is active (suspended tenants are locked out).
--   * Owners and admins manage people, panels, groups and schedules.
--     Editors and contributors create media and playlists. (Contributor
--     approval gating arrives with the approvals feature.)
--   * Staff with support / platform_owner / read_only can read every tenant
--     ("view as"). Installers see organizations, campuses and panels only.
--   * Staff can only change tenant content while holding an open "assist"
--     support session for that tenant; every change is audited with it.
--   * VNNOX identifiers, raw VNNOX payloads and the call log are never granted
--     to client roles; the server reads them with the service role.

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------
create function private.staff_role()
returns public.staff_role
language sql stable security definer
set search_path = ''
as $$
  select role from public.platform_staff where user_id = (select auth.uid());
$$;

create function private.is_staff(variadic roles public.staff_role[] default null)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_staff s
    where s.user_id = (select auth.uid())
      and (roles is null or s.role = any (roles))
  );
$$;

-- Staff who may read tenant content (not installers).
create function private.can_read_all_tenants()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_staff('platform_owner', 'support', 'read_only');
$$;

-- The caller's open assist session for an organization, if any.
create function private.active_assist_session(target_org uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select ss.id
  from public.support_sessions ss
  join public.platform_staff ps on ps.user_id = ss.staff_user_id
  where ss.staff_user_id = (select auth.uid())
    and ss.org_id = target_org
    and ss.mode = 'assist'
    and ss.ended_at is null
    and ss.expires_at > now()
    and ps.role in ('platform_owner', 'support')
  order by ss.started_at desc
  limit 1;
$$;

-- True if the caller is an active member of the organization (any campus).
create function private.is_member(target_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.org_id = target_org
      and m.user_id = (select auth.uid())
      and o.status = 'active'
  );
$$;

-- True if the caller holds one of the roles in the organization (org-wide or
-- any campus), or is staff with an open assist session for it.
create function private.has_org_role(target_org uuid, variadic roles public.org_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.org_id = target_org
      and m.user_id = (select auth.uid())
      and m.role = any (roles)
      and o.status = 'active'
  )
  or private.active_assist_session(target_org) is not null;
$$;

-- Can the caller read this organization's data?
create function private.can_read_org(target_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_member(target_org) or private.can_read_all_tenants();
$$;

-- Parse a uuid without throwing (used on storage paths).
create function private.try_uuid(value text)
returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  return value::uuid;
exception when others then
  return null;
end;
$$;

grant usage on schema private to authenticated, service_role;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Grants. Start from nothing, then grant exactly what client roles need.
-- RLS policies below decide which rows.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select on public.platform_staff to authenticated;

grant select on public.organizations to authenticated;
grant update (name, time_zone) on public.organizations to authenticated;

grant select, insert, update, delete on public.campuses to authenticated;
grant select, insert, update, delete on public.memberships to authenticated;
grant select, insert, update, delete on public.invitations to authenticated;

-- Panels are created and assigned by staff functions; tenants may rename and
-- move a panel between their own campuses.
grant select on public.panels to authenticated;
grant update (friendly_name, campus_id) on public.panels to authenticated;

grant select, insert, update, delete on public.panel_groups to authenticated;
grant select, insert, update, delete on public.panel_group_members to authenticated;
grant select, insert, update, delete on public.media to authenticated;
grant select, insert, update, delete on public.playlists to authenticated;
grant select, insert, update, delete on public.playlist_items to authenticated;
grant select, insert, update, delete on public.schedules to authenticated;

-- Tenants see job status, never the VNNOX payload or raw response.
grant select (id, org_id, panel_id, kind, status, attempts, last_error, created_at, updated_at)
  on public.publish_jobs to authenticated;

grant select on public.support_sessions to authenticated;
grant select on public.audit_log to authenticated;

-- organization_vnnox, panel_vnnox, vnnox_call_log: no client grants at all.

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.platform_staff enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_vnnox enable row level security;
alter table public.campuses enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.panels enable row level security;
alter table public.panel_vnnox enable row level security;
alter table public.panel_groups enable row level security;
alter table public.panel_group_members enable row level security;
alter table public.media enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_items enable row level security;
alter table public.schedules enable row level security;
alter table public.publish_jobs enable row level security;
alter table public.vnnox_call_log enable row level security;
alter table public.support_sessions enable row level security;
alter table public.audit_log enable row level security;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

-- profiles: yourself, people who share an organization with you, and staff.
create policy profiles_select on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or private.can_read_all_tenants()
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.org_id = mine.org_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
  )
);
create policy profiles_update_self on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- platform_staff: staff see the staff list; everyone can see their own row.
create policy platform_staff_select on public.platform_staff for select to authenticated
using (user_id = (select auth.uid()) or private.is_staff());

-- organizations
create policy organizations_select on public.organizations for select to authenticated
using (private.is_member(id) or private.is_staff());
create policy organizations_update on public.organizations for update to authenticated
using (private.has_org_role(id, 'owner'))
with check (private.has_org_role(id, 'owner'));

-- campuses
create policy campuses_select on public.campuses for select to authenticated
using (private.can_read_org(org_id) or private.is_staff('installer'));
create policy campuses_write on public.campuses for all to authenticated
using (private.has_org_role(org_id, 'owner'))
with check (private.has_org_role(org_id, 'owner'));

-- memberships: members see their org's team. Owners manage everyone;
-- admins manage editors and contributors.
create policy memberships_select on public.memberships for select to authenticated
using (user_id = (select auth.uid()) or private.can_read_org(org_id));
create policy memberships_insert on public.memberships for insert to authenticated
with check (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
);
create policy memberships_update on public.memberships for update to authenticated
using (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
)
with check (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
);
create policy memberships_delete on public.memberships for delete to authenticated
using (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
);

-- invitations: same rule as memberships.
create policy invitations_select on public.invitations for select to authenticated
using (private.has_org_role(org_id, 'owner', 'admin') or private.can_read_all_tenants());
create policy invitations_write on public.invitations for all to authenticated
using (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
)
with check (
  private.has_org_role(org_id, 'owner')
  or (private.has_org_role(org_id, 'admin') and role in ('editor', 'contributor'))
);

-- panels: members read; owners/admins rename. Installers see the registry.
create policy panels_select on public.panels for select to authenticated
using (
  (org_id is not null and private.can_read_org(org_id))
  or private.is_staff('platform_owner', 'support', 'installer', 'read_only')
);
create policy panels_update on public.panels for update to authenticated
using (org_id is not null and private.has_org_role(org_id, 'owner', 'admin'))
with check (org_id is not null and private.has_org_role(org_id, 'owner', 'admin'));

-- panel groups
create policy panel_groups_select on public.panel_groups for select to authenticated
using (private.can_read_org(org_id));
create policy panel_groups_write on public.panel_groups for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin'))
with check (private.has_org_role(org_id, 'owner', 'admin'));

create policy panel_group_members_select on public.panel_group_members for select to authenticated
using (private.can_read_org(org_id));
create policy panel_group_members_write on public.panel_group_members for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin'))
with check (private.has_org_role(org_id, 'owner', 'admin'));

-- media: everyone in the org can read and upload; editors+ can change or
-- delete anything, contributors only their own uploads.
create policy media_select on public.media for select to authenticated
using (private.can_read_org(org_id));
create policy media_insert on public.media for insert to authenticated
with check (
  private.has_org_role(org_id, 'owner', 'admin', 'editor', 'contributor')
  and (uploaded_by = (select auth.uid()) or private.active_assist_session(org_id) is not null)
);
create policy media_update on public.media for update to authenticated
using (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and uploaded_by = (select auth.uid()))
)
with check (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and uploaded_by = (select auth.uid()))
);
create policy media_delete on public.media for delete to authenticated
using (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and uploaded_by = (select auth.uid()))
);

-- playlists and items: editors and up.
create policy playlists_select on public.playlists for select to authenticated
using (private.can_read_org(org_id));
create policy playlists_write on public.playlists for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin', 'editor'))
with check (private.has_org_role(org_id, 'owner', 'admin', 'editor'));

create policy playlist_items_select on public.playlist_items for select to authenticated
using (private.can_read_org(org_id));
create policy playlist_items_write on public.playlist_items for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin', 'editor'))
with check (private.has_org_role(org_id, 'owner', 'admin', 'editor'));

-- schedules: editors and up (spec: editors publish directly).
create policy schedules_select on public.schedules for select to authenticated
using (private.can_read_org(org_id));
create policy schedules_write on public.schedules for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin', 'editor'))
with check (private.has_org_role(org_id, 'owner', 'admin', 'editor'));

-- publish jobs: read-only for clients; created by the server.
create policy publish_jobs_select on public.publish_jobs for select to authenticated
using (private.can_read_org(org_id));

-- support sessions: staff see all; the tenant owner sees sessions on their org.
create policy support_sessions_select on public.support_sessions for select to authenticated
using (private.is_staff() or private.has_org_role(org_id, 'owner'));

-- audit log: tenant owners and admins see their own; staff see everything.
create policy audit_log_select on public.audit_log for select to authenticated
using (
  private.can_read_all_tenants()
  or (org_id is not null and private.has_org_role(org_id, 'owner', 'admin'))
);

-- organization_vnnox, panel_vnnox, vnnox_call_log: RLS on, no policies,
-- no grants. Only the service role (server code) can touch them.
