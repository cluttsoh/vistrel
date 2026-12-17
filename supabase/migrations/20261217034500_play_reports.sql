-- Vistrel Cloud: play reports ("what played, on which screen, when, how often")
--
-- Additive only, so the app keeps working whether this runs before or after
-- the code that uses it is deployed.
--
--   * play_hours: one row per screen, per hour, per thing on screen (a graphic,
--     an emergency message, or the screen being idle / off / offline). The
--     publish worker adds to it every few minutes from what Vistrel knows: the
--     plan in force, the screen's on/off times, its online status and any
--     emergency. source = 'estimate' for those rows. When NovaStar's play logs
--     are switched on for the account (VNNOX /v2/logs/play-logs, an advanced
--     call), imported rows use source = 'player' and the report prefers them.
--   * play_marks: how far each screen has been counted (service only).
--   * add_play_time(): the worker's upsert (service only).
--   * play_report(): the numbers the Reports page shows, summed in the
--     database and filtered by the caller's own access (security invoker).
--
-- Who sees what: church-wide members see every screen; people whose role is
-- tied to one campus see that campus's screens. Staff with read access too.
-- Titles are copied onto each row, so history survives deleting a graphic.

create table public.play_hours (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The screen's campus when the time was counted.
  campus_id uuid,
  panel_id uuid not null references public.panels (id) on delete cascade,
  -- Start of the hour (UTC).
  hour timestamptz not null check (date_trunc('hour', hour) = hour),
  kind text not null check (kind in ('content', 'emergency', 'idle', 'off', 'offline')),
  playlist_id uuid,
  media_id uuid,
  emergency_id uuid,
  label text,
  seconds numeric(14, 3) not null default 0 check (seconds >= 0),
  plays numeric(12, 3) not null default 0 check (plays >= 0),
  source text not null default 'estimate' check (source in ('estimate', 'player')),
  updated_at timestamptz not null default now(),
  constraint play_hours_one_row unique nulls not distinct (panel_id, hour, kind, playlist_id, media_id, emergency_id, source)
);
create index play_hours_org_hour_idx on public.play_hours (org_id, hour);
create index play_hours_media_idx on public.play_hours (media_id, hour) where media_id is not null;
comment on table public.play_hours is 'Play reports: time on screen per screen, hour and graphic. Written only by the publish worker.';

-- Supabase's default privileges would give clients everything; start from nothing.
revoke all on public.play_hours from anon, authenticated;
grant all on public.play_hours to service_role;
grant select on public.play_hours to authenticated;
alter table public.play_hours enable row level security;
create policy play_hours_select on public.play_hours for select to authenticated
using (
  private.can_read_all_tenants()
  or private.active_assist_session(org_id) is not null
  or exists (
    select 1
    from public.memberships m
    join public.organizations o on o.id = m.org_id
    where m.org_id = play_hours.org_id
      and m.user_id = (select auth.uid())
      and o.status = 'active'
      and (m.campus_id is null or m.campus_id = play_hours.campus_id)
  )
);

create table public.play_marks (
  panel_id uuid primary key references public.panels (id) on delete cascade,
  counted_until timestamptz not null
);
comment on table public.play_marks is 'Service only: how far each screen''s play time has been counted.';
revoke all on public.play_marks from anon, authenticated;
grant all on public.play_marks to service_role;
alter table public.play_marks enable row level security;

-- Adds counted time. entries: [{org_id, campus_id, panel_id, hour, kind,
-- playlist_id, media_id, emergency_id, label, seconds, plays}]
create function public.add_play_time(entries jsonb)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with rows as (
    insert into public.play_hours as p
      (org_id, campus_id, panel_id, hour, kind, playlist_id, media_id, emergency_id, label, seconds, plays)
    select
      (e ->> 'org_id')::uuid,
      (e ->> 'campus_id')::uuid,
      (e ->> 'panel_id')::uuid,
      (e ->> 'hour')::timestamptz,
      e ->> 'kind',
      (e ->> 'playlist_id')::uuid,
      (e ->> 'media_id')::uuid,
      (e ->> 'emergency_id')::uuid,
      e ->> 'label',
      greatest(0, coalesce((e ->> 'seconds')::numeric, 0)),
      greatest(0, coalesce((e ->> 'plays')::numeric, 0))
    from jsonb_array_elements(entries) e
    on conflict on constraint play_hours_one_row do update
      set seconds = p.seconds + excluded.seconds,
          plays = p.plays + excluded.plays,
          label = coalesce(excluded.label, p.label),
          campus_id = excluded.campus_id,
          updated_at = now()
    returning 1
  )
  select count(*)::integer from rows;
$$;
revoke execute on function public.add_play_time(jsonb) from public, anon, authenticated;
grant execute on function public.add_play_time(jsonb) to service_role;

-- The Reports page. Sums in the database so a month of screens is one small
-- answer. Runs as the caller, so play_hours' row rules decide what counts.
-- Hours with play-log rows from the screens themselves use those instead of
-- Vistrel's estimate.
create function public.play_report(
  target_org uuid,
  from_ts timestamptz,
  to_ts timestamptz,
  time_zone text default 'America/New_York',
  only_panel uuid default null,
  only_campus uuid default null,
  only_media uuid default null,
  with_detail boolean default false
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select h.*
    from public.play_hours h
    where h.org_id = target_org
      and h.hour >= from_ts and h.hour < to_ts
      and (only_panel is null or h.panel_id = only_panel)
      and (only_campus is null or h.campus_id = only_campus)
  ),
  real_hours as (
    select distinct panel_id, hour from base where source = 'player'
  ),
  rows as (
    select b.*,
      (b.hour at time zone time_zone)::date as day
    from base b
    where b.source = 'player'
       or not exists (select 1 from real_hours r where r.panel_id = b.panel_id and r.hour = b.hour)
  ),
  picked as (
    select * from rows where only_media is null or media_id = only_media or kind <> 'content'
  ),
  content as (
    select * from picked where kind = 'content' and (only_media is null or media_id = only_media)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'plays', coalesce(sum(plays) filter (where kind = 'content' and (only_media is null or media_id = only_media)), 0),
        'content_seconds', coalesce(sum(seconds) filter (where kind = 'content' and (only_media is null or media_id = only_media)), 0),
        'emergency_seconds', coalesce(sum(seconds) filter (where kind = 'emergency'), 0),
        'idle_seconds', coalesce(sum(seconds) filter (where kind = 'idle'), 0),
        'off_seconds', coalesce(sum(seconds) filter (where kind = 'off'), 0),
        'offline_seconds', coalesce(sum(seconds) filter (where kind = 'offline'), 0),
        'screens', count(distinct panel_id),
        'graphics', count(distinct media_id) filter (where kind = 'content'),
        'from_player', bool_or(source = 'player'),
        'first_hour', min(hour),
        'last_hour', max(hour)
      )
      from picked
    ),
    'by_media', coalesce((
      select jsonb_agg(m order by m.plays desc)
      from (
        select media_id, max(label) as label,
          round(sum(plays), 1) as plays, sum(seconds) as seconds,
          count(distinct panel_id) as screens, min(hour) as first_hour, max(hour) as last_hour
        from content
        group by media_id
        order by sum(plays) desc
        limit 200
      ) m
    ), '[]'::jsonb),
    'by_panel', coalesce((
      select jsonb_agg(p order by p.plays desc)
      from (
        select panel_id,
          round(coalesce(sum(plays) filter (where kind = 'content' and (only_media is null or media_id = only_media)), 0), 1) as plays,
          coalesce(sum(seconds) filter (where kind = 'content' and (only_media is null or media_id = only_media)), 0) as content_seconds,
          coalesce(sum(seconds) filter (where kind = 'emergency'), 0) as emergency_seconds,
          coalesce(sum(seconds) filter (where kind = 'idle'), 0) as idle_seconds,
          coalesce(sum(seconds) filter (where kind = 'off'), 0) as off_seconds,
          coalesce(sum(seconds) filter (where kind = 'offline'), 0) as offline_seconds
        from picked
        group by panel_id
      ) p
    ), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(d order by d.day)
      from (
        select day, round(sum(plays), 1) as plays, sum(seconds) as seconds
        from content
        group by day
      ) d
    ), '[]'::jsonb),
    'by_hour_of_day', coalesce((
      select jsonb_agg(d order by d.h)
      from (
        select extract(hour from hour at time zone time_zone)::int as h, round(sum(plays), 1) as plays
        from content
        group by 1
      ) d
    ), '[]'::jsonb),
    'emergencies', coalesce((
      select jsonb_agg(e order by e.first_hour)
      from (
        select emergency_id, max(label) as label, sum(seconds) as seconds,
          count(distinct panel_id) as screens, min(hour) as first_hour
        from picked where kind = 'emergency'
        group by emergency_id
      ) e
    ), '[]'::jsonb),
    'detail', case when with_detail then coalesce((
      select jsonb_agg(x order by x.day, x.panel_id, x.label)
      from (
        select day, panel_id, kind, media_id, max(label) as label,
          round(sum(plays), 1) as plays, sum(seconds) as seconds
        from picked
        group by day, panel_id, kind, media_id
      ) x
    ), '[]'::jsonb) else null end
  );
$$;
revoke execute on function public.play_report(uuid, timestamptz, timestamptz, text, uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.play_report(uuid, timestamptz, timestamptz, text, uuid, uuid, uuid, boolean) to authenticated, service_role;
