-- Vistrel Cloud: roles + approval, and a library shared across campuses
--
-- Approval
--   * Owners, admins and editors publish directly. They are the approvers.
--   * A contributor's new graphic waits as "pending" until an approver at its
--     campus (or church-wide) approves it. Only approved graphics reach screens.
--     If a contributor replaces an approved graphic's picture (re-saving a
--     design), it goes back to pending.
--   * A contributor proposes playlist changes (or a new playlist) as a
--     content_request. Approving it applies the change in one transaction and
--     approves the pending graphics it uses.
--   * Emergency messages never wait: start_emergency is unchanged.
--
-- Campuses (multisite churches; single-site churches see no difference)
--   * media.campus_id / playlists.campus_id: null = the church's shared
--     library; set = that campus's own. shared_across_campuses lets a campus
--     offer its own item to every campus without giving up ownership.
--   * A membership with campus_id null works church-wide; one with a campus
--     works at that campus. Editing content needs a role church-wide or at
--     the item's campus. Planning a screen needs a role at the screen's campus.
--   * A playlist may only use graphics it can see from its campus, and a
--     screen may only play playlists usable at its campus.
--   * Reading stays church-wide, exactly as before. Isolation between
--     churches is unchanged: every rule here also requires membership.

create type public.approval_status as enum ('approved', 'pending', 'rejected');
create type public.request_status as enum ('pending', 'approved', 'rejected', 'withdrawn');

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.media
  add column approval_status public.approval_status not null default 'approved',
  add column reviewed_by uuid references public.profiles (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_note text check (length(review_note) <= 500);
create index media_pending_idx on public.media (org_id) where approval_status = 'pending';

alter table public.playlists
  add column campus_id uuid,
  add column shared_across_campuses boolean not null default false,
  add constraint playlists_campus_fkey foreign key (campus_id, org_id)
    references public.campuses (id, org_id) on delete set null (campus_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True if the caller holds one of the roles church-wide, or at this campus
-- (null campus = the shared library, which needs a church-wide role), or is
-- staff with an open assist session.
create function private.has_campus_role(target_org uuid, target_campus uuid, variadic roles public.org_role[])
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
      and (m.campus_id is null or m.campus_id = target_campus)
  )
  or private.active_assist_session(target_org) is not null;
$$;

-- Approvers: anyone who may publish directly at that campus.
create function private.can_approve(target_org uuid, target_campus uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.has_campus_role(target_org, target_campus, 'owner', 'admin', 'editor');
$$;

-- Can an item owned by item_campus be used from target_campus?
create function private.usable_at(item_campus uuid, item_shared boolean, target_campus uuid)
returns boolean
language sql immutable
set search_path = ''
as $$
  select item_campus is null or coalesce(item_shared, false) or coalesce(item_campus = target_campus, false);
$$;

create function private.can_edit_playlist(target_playlist uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select private.has_campus_role(p.org_id, p.campus_id, 'owner', 'admin', 'editor')
    from public.playlists p where p.id = target_playlist
  ), false);
$$;

-- The campus a schedule aims at: its screen's, or its group's.
create function private.target_campus(target_panel uuid, target_group uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select case
    when target_panel is not null then (select campus_id from public.panels where id = target_panel)
    else (select campus_id from public.panel_groups where id = target_group)
  end;
$$;

grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Approval state on graphics, kept honest by a trigger
-- ---------------------------------------------------------------------------
create function private.media_approval()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  -- Server jobs (service role) set whatever they need.
  if me is null then
    return new;
  end if;

  if private.can_approve(new.org_id, new.campus_id) then
    if tg_op = 'INSERT' then
      new.approval_status := 'approved';
      new.reviewed_by := me;
      new.reviewed_at := now();
    elsif new.approval_status is distinct from old.approval_status then
      new.reviewed_by := me;
      new.reviewed_at := now();
    end if;
    return new;
  end if;

  -- Contributors: everything they add waits for approval; they cannot
  -- approve, share across campuses or clear a review.
  if tg_op = 'INSERT' then
    new.approval_status := 'pending';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
    new.shared_across_campuses := false;
  else
    new.approval_status := old.approval_status;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    new.review_note := old.review_note;
    new.shared_across_campuses := old.shared_across_campuses;
    if new.storage_path is distinct from old.storage_path or new.md5 is distinct from old.md5 then
      new.approval_status := 'pending';
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.review_note := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger media_approval before insert or update on public.media
  for each row execute function private.media_approval();

-- ---------------------------------------------------------------------------
-- Campus consistency
-- ---------------------------------------------------------------------------

-- A slide's graphic must be usable from the playlist's campus.
create function private.check_playlist_item()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  pc uuid;
  mc uuid;
  ms boolean;
begin
  select campus_id into pc from public.playlists where id = new.playlist_id and org_id = new.org_id;
  select campus_id, shared_across_campuses into mc, ms from public.media where id = new.media_id and org_id = new.org_id;
  if not found then
    return new; -- the composite foreign keys report it
  end if;
  if not private.usable_at(mc, ms, pc) then
    raise exception 'That graphic belongs to another campus and is not shared.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_playlist_item before insert or update on public.playlist_items
  for each row execute function private.check_playlist_item();

-- A screen can only play playlists usable at its campus.
create function private.check_schedule_campus()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  pc uuid;
  ps boolean;
begin
  select campus_id, shared_across_campuses into pc, ps
  from public.playlists where id = new.playlist_id and org_id = new.org_id;
  if not found then
    return new;
  end if;
  if not private.usable_at(pc, ps, private.target_campus(new.panel_id, new.panel_group_id)) then
    raise exception 'That playlist belongs to another campus and is not shared.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_schedule_campus before insert or update on public.schedules
  for each row execute function private.check_schedule_campus();

-- Moving or un-sharing a graphic can't strand it in another campus's playlist.
create function private.check_media_campus_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (new.campus_id is distinct from old.campus_id or new.shared_across_campuses is distinct from old.shared_across_campuses)
     and exists (
       select 1 from public.playlist_items i
       join public.playlists p on p.id = i.playlist_id
       where i.media_id = new.id
         and not private.usable_at(new.campus_id, new.shared_across_campuses, p.campus_id)
     ) then
    raise exception 'This graphic is in playlists at other campuses. Take it off those first.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_media_campus_change before update on public.media
  for each row execute function private.check_media_campus_change();

-- Same for playlists: its slides and the screens that play it must still fit.
create function private.check_playlist_campus_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.campus_id is distinct from old.campus_id or new.shared_across_campuses is distinct from old.shared_across_campuses then
    if exists (
      select 1 from public.playlist_items i
      join public.media m on m.id = i.media_id
      where i.playlist_id = new.id
        and not private.usable_at(m.campus_id, m.shared_across_campuses, new.campus_id)
    ) then
      raise exception 'This playlist uses graphics from another campus.' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.schedules s
      where s.playlist_id = new.id
        and not private.usable_at(new.campus_id, new.shared_across_campuses, private.target_campus(s.panel_id, s.panel_group_id))
    ) then
      raise exception 'Screens at other campuses play this playlist. Change their plans first.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger check_playlist_campus_change before update on public.playlists
  for each row execute function private.check_playlist_campus_change();

-- ---------------------------------------------------------------------------
-- Policies: content writes follow campus roles
-- ---------------------------------------------------------------------------
drop policy media_insert on public.media;
drop policy media_update on public.media;
drop policy media_delete on public.media;
create policy media_insert on public.media for insert to authenticated
with check (
  private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor', 'contributor')
  and (uploaded_by = (select auth.uid()) or private.active_assist_session(org_id) is not null)
);
create policy media_update on public.media for update to authenticated
using (
  private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor')
  or (private.has_campus_role(org_id, campus_id, 'contributor') and uploaded_by = (select auth.uid()))
)
with check (
  private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor')
  or (private.has_campus_role(org_id, campus_id, 'contributor') and uploaded_by = (select auth.uid()))
);
create policy media_delete on public.media for delete to authenticated
using (
  private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor')
  or (private.has_campus_role(org_id, campus_id, 'contributor') and uploaded_by = (select auth.uid()))
);

drop policy playlists_write on public.playlists;
create policy playlists_write on public.playlists for all to authenticated
using (private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor'))
with check (private.has_campus_role(org_id, campus_id, 'owner', 'admin', 'editor'));

drop policy playlist_items_write on public.playlist_items;
create policy playlist_items_write on public.playlist_items for all to authenticated
using (private.can_edit_playlist(playlist_id))
with check (private.can_edit_playlist(playlist_id));

drop policy schedules_write on public.schedules;
create policy schedules_write on public.schedules for all to authenticated
using (private.has_campus_role(org_id, private.target_campus(panel_id, panel_group_id), 'owner', 'admin', 'editor'))
with check (private.has_campus_role(org_id, private.target_campus(panel_id, panel_group_id), 'owner', 'admin', 'editor'));

-- ---------------------------------------------------------------------------
-- Playlist saves (shared by editors' saves and approved requests)
-- ---------------------------------------------------------------------------
create function private.apply_playlist_items(target_playlist uuid, new_name text, items jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  org uuid;
  saved integer;
begin
  select org_id into org from public.playlists where id = target_playlist;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 200 then
    raise exception 'a playlist holds up to 200 slides';
  end if;
  if length(trim(coalesce(new_name, ''))) > 0 then
    update public.playlists set name = left(trim(new_name), 80) where id = target_playlist;
  end if;

  delete from public.playlist_items where playlist_id = target_playlist;

  -- The (media_id, org_id) foreign key rejects another tenant's media; the
  -- item trigger rejects another campus's unshared media.
  insert into public.playlist_items (playlist_id, org_id, position, media_id, duration_seconds, transition)
  select target_playlist,
         org,
         (t.ord - 1)::integer,
         (t.e ->> 'media_id')::uuid,
         greatest(1, least(86400, coalesce((t.e ->> 'duration_seconds')::integer, 10))),
         coalesce((t.e ->> 'transition')::public.transition_kind, 'fade')
  from jsonb_array_elements(items) with ordinality as t(e, ord);
  get diagnostics saved = row_count;

  update public.playlists set updated_at = now() where id = target_playlist;
  return saved;
end;
$$;
revoke execute on function private.apply_playlist_items(uuid, text, jsonb) from public, authenticated;

create or replace function public.save_playlist(target_playlist uuid, new_name text, items jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  org uuid;
  saved integer;
begin
  select org_id into org from public.playlists where id = target_playlist for update;
  if org is null then
    raise exception 'playlist not found' using errcode = 'P0002';
  end if;
  if not private.can_edit_playlist(target_playlist) then
    raise exception 'only editors can change playlists' using errcode = '42501';
  end if;
  saved := private.apply_playlist_items(target_playlist, new_name, items);
  perform private.write_audit(org, 'playlist.saved', 'playlists', target_playlist::text,
    jsonb_build_object('slides', saved));
  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- Playlist change requests from contributors
-- ---------------------------------------------------------------------------
create table public.content_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- Where the approvers sit: the playlist's campus, or the new playlist's.
  campus_id uuid,
  -- Null = a new playlist.
  playlist_id uuid,
  name text not null check (length(trim(name)) between 1 and 80),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  -- The playlist's updated_at when the draft was made, to warn about later edits.
  base_updated_at timestamptz,
  note text check (length(note) <= 500),
  status public.request_status not null default 'pending',
  requested_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (length(review_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, org_id) references public.campuses (id, org_id) on delete set null (campus_id),
  foreign key (playlist_id, org_id) references public.playlists (id, org_id) on delete cascade
);
create index content_requests_org_idx on public.content_requests (org_id, status, created_at desc);
-- One open change per person per playlist: resubmitting replaces it.
create unique index content_requests_one_open
  on public.content_requests (playlist_id, requested_by)
  where status = 'pending' and playlist_id is not null;

create trigger touch_updated_at before update on public.content_requests
  for each row execute function private.touch_updated_at();

revoke all on public.content_requests from anon, authenticated;
grant all on public.content_requests to service_role;
grant select on public.content_requests to authenticated;
alter table public.content_requests enable row level security;
create policy content_requests_select on public.content_requests for select to authenticated
using (private.can_read_org(org_id));
-- Writes go through the functions below only.

create function public.submit_playlist_request(
  target_org uuid,
  target_playlist uuid,
  new_name text,
  items jsonb,
  target_campus uuid default null,
  request_note text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  camp uuid;
  base timestamptz;
  current_name text;
  clean_name text;
  bad integer;
  req uuid;
begin
  if target_playlist is not null then
    select campus_id, updated_at, name into camp, base, current_name
    from public.playlists where id = target_playlist and org_id = target_org;
    if not found then
      raise exception 'playlist not found' using errcode = 'P0002';
    end if;
  else
    camp := target_campus;
    if camp is not null and not exists (select 1 from public.campuses where id = camp and org_id = target_org) then
      raise exception 'campus not found' using errcode = 'P0002';
    end if;
  end if;

  if me is null or not private.has_campus_role(target_org, camp, 'owner', 'admin', 'editor', 'contributor') then
    raise exception 'not a member here' using errcode = '42501';
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 200 then
    raise exception 'a playlist holds up to 200 slides' using errcode = '22023';
  end if;

  -- Every slide: a graphic of this church, usable at this campus, not rejected.
  select count(*) into bad
  from jsonb_array_elements(items) e
  where jsonb_typeof(e) <> 'object'
     or not exists (
       select 1 from public.media m
       where m.id = private.try_uuid(e ->> 'media_id')
         and m.org_id = target_org
         and m.approval_status <> 'rejected'
         and private.usable_at(m.campus_id, m.shared_across_campuses, camp)
     );
  if bad > 0 then
    raise exception 'a slide uses a graphic that is not available here' using errcode = '23514';
  end if;

  clean_name := left(trim(coalesce(nullif(trim(new_name), ''), current_name, 'New playlist')), 80);

  if target_playlist is not null then
    update public.content_requests
       set name = clean_name, items = submit_playlist_request.items, base_updated_at = base,
           note = nullif(left(trim(coalesce(request_note, '')), 500), ''), created_at = now()
     where playlist_id = target_playlist and requested_by = me and status = 'pending'
    returning id into req;
  end if;
  if req is null then
    insert into public.content_requests (org_id, campus_id, playlist_id, name, items, base_updated_at, note, requested_by)
    values (target_org, camp, target_playlist, clean_name, submit_playlist_request.items, base,
            nullif(left(trim(coalesce(request_note, '')), 500), ''), me)
    returning id into req;
  end if;

  perform private.write_audit(target_org, 'approval.requested', 'content_requests', req::text,
    jsonb_build_object('playlist_id', target_playlist, 'slides', jsonb_array_length(items)));
  return req;
end;
$$;

-- Approve (applies the change) or reject. Returns the playlist id.
create function public.review_playlist_request(target_request uuid, approve boolean, review text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.content_requests%rowtype;
  pl uuid;
begin
  select * into r from public.content_requests where id = target_request for update;
  if not found then
    raise exception 'request not found' using errcode = 'P0002';
  end if;
  if me is null or not private.can_approve(r.org_id, r.campus_id) then
    raise exception 'only approvers can review' using errcode = '42501';
  end if;
  if r.status <> 'pending' then
    raise exception 'this request was already %', r.status using errcode = '55000';
  end if;

  pl := r.playlist_id;
  if approve then
    if pl is null then
      insert into public.playlists (org_id, campus_id, name, created_by)
      values (r.org_id, r.campus_id, r.name, r.requested_by)
      returning id into pl;
    else
      perform 1 from public.playlists where id = pl for update;
    end if;

    -- Approving the playlist approves the waiting graphics it uses.
    update public.media
       set approval_status = 'approved', review_note = null
     where org_id = r.org_id
       and approval_status = 'pending'
       and id in (select (e ->> 'media_id')::uuid from jsonb_array_elements(r.items) e)
       and private.can_approve(org_id, campus_id);

    -- Graphics deleted since the request was made are skipped.
    perform private.apply_playlist_items(pl, r.name, coalesce((
      select jsonb_agg(e order by ord)
      from jsonb_array_elements(r.items) with ordinality as t(e, ord)
      where exists (select 1 from public.media m where m.id = (e ->> 'media_id')::uuid and m.org_id = r.org_id)
    ), '[]'::jsonb));
  end if;

  update public.content_requests
     set status = case when approve then 'approved'::public.request_status else 'rejected'::public.request_status end,
         playlist_id = pl,
         reviewed_by = me,
         reviewed_at = now(),
         review_note = nullif(left(trim(coalesce(review, '')), 500), '')
   where id = target_request;

  perform private.write_audit(r.org_id, case when approve then 'approval.approved' else 'approval.rejected' end,
    'content_requests', target_request::text, jsonb_build_object('playlist_id', pl));
  return pl;
end;
$$;

create function public.withdraw_content_request(target_request uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  update public.content_requests set status = 'withdrawn'
   where id = target_request and requested_by = auth.uid() and status = 'pending'
  returning org_id into org;
  if org is null then
    return false;
  end if;
  perform private.write_audit(org, 'approval.withdrawn', 'content_requests', target_request::text, '{}'::jsonb);
  return true;
end;
$$;

-- Approve or reject graphics. Every graphic must be one the caller may approve.
create function public.review_media(target_media uuid[], approve boolean, review text default null)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if auth.uid() is null or coalesce(array_length(target_media, 1), 0) = 0 then
    raise exception 'nothing to review' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.media m
    where m.id = any (target_media) and not private.can_approve(m.org_id, m.campus_id)
  ) or (select count(*) from public.media where id = any (target_media))
       <> (select count(distinct x) from unnest(target_media) x) then
    raise exception 'only approvers can review these graphics' using errcode = '42501';
  end if;

  update public.media
     set approval_status = case when approve then 'approved'::public.approval_status else 'rejected'::public.approval_status end,
         review_note = case when approve then null else nullif(left(trim(coalesce(review, '')), 500), '') end
   where id = any (target_media);
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke execute on function public.submit_playlist_request(uuid, uuid, text, jsonb, uuid, text) from public, anon;
revoke execute on function public.review_playlist_request(uuid, boolean, text) from public, anon;
revoke execute on function public.withdraw_content_request(uuid) from public, anon;
revoke execute on function public.review_media(uuid[], boolean, text) from public, anon;
grant execute on function public.submit_playlist_request(uuid, uuid, text, jsonb, uuid, text) to authenticated;
grant execute on function public.review_playlist_request(uuid, boolean, text) to authenticated;
grant execute on function public.withdraw_content_request(uuid) to authenticated;
grant execute on function public.review_media(uuid[], boolean, text) to authenticated;
