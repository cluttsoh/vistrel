-- Vistrel Cloud: graphics, playlists and scheduling
--
--   * One default playlist per screen (and per group): it plays whenever
--     nothing else is planned, so a screen is never blank.
--   * save_playlist() replaces a playlist's slides in one transaction, so a
--     half-saved order can never reach a screen. One audit entry per save.

create unique index schedules_one_default_per_panel
  on public.schedules (panel_id) where kind = 'default' and panel_id is not null;
create unique index schedules_one_default_per_group
  on public.schedules (panel_group_id) where kind = 'default' and panel_group_id is not null;

create index schedules_playlist_idx on public.schedules (playlist_id);
create index playlist_items_playlist_idx on public.playlist_items (playlist_id, position);
create index playlist_items_media_idx on public.playlist_items (media_id);

-- items: [{"media_id": uuid, "duration_seconds": int, "transition": "fade"|"cut"}, ...] in play order.
create function public.save_playlist(target_playlist uuid, new_name text, items jsonb)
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
  if not private.has_org_role(org, 'owner', 'admin', 'editor') then
    raise exception 'only editors can change playlists' using errcode = '42501';
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 200 then
    raise exception 'a playlist holds up to 200 slides';
  end if;

  if length(trim(coalesce(new_name, ''))) > 0 then
    update public.playlists set name = left(trim(new_name), 80) where id = target_playlist;
  end if;

  delete from public.playlist_items where playlist_id = target_playlist;

  -- The (media_id, org_id) foreign key rejects another tenant's media.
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
  perform private.write_audit(org, 'playlist.saved', 'playlists', target_playlist::text,
    jsonb_build_object('slides', saved));
  return saved;
end;
$$;

revoke execute on function public.save_playlist(uuid, text, jsonb) from public, anon;
grant execute on function public.save_playlist(uuid, text, jsonb) to authenticated;
