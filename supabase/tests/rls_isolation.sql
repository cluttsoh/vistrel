-- Tenant isolation tests for Vistrel Cloud.
--
-- Runs inside one transaction and rolls back, so it is safe on a scratch
-- database. Any failed expectation raises an error and stops the script.
--
--   Plain Postgres (no Docker):  npm run db:test
--   Local Supabase stack:        psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_isolation.sql
--
-- Never run against production: it creates and deletes auth users.

\set ON_ERROR_STOP on
begin;
-- Composite tenant foreign keys are deferred (so a whole tenant can be deleted);
-- check them per statement here so violations surface on the offending line.
set constraints all immediate;

create schema _t;
grant usage on schema _t to anon, authenticated, service_role;

create function _t.expect_error(q text, expected_state text) returns void
language plpgsql as $$
declare got text; msg text;
begin
  begin
    execute q;
  exception when others then
    got := sqlstate; msg := sqlerrm;
  end;
  if got is null then
    raise exception 'FAIL: expected % but query succeeded: %', expected_state, q;
  elsif got <> expected_state then
    raise exception 'FAIL: expected % but got % (%): %', expected_state, got, msg, q;
  end if;
end $$;

create function _t.expect_count(q text, expected bigint) returns void
language plpgsql as $$
declare c bigint;
begin
  execute format('select count(*) from (%s) s', q) into c;
  if c <> expected then
    raise exception 'FAIL: expected % rows, got %: %', expected, c, q;
  end if;
end $$;

grant execute on all functions in schema _t to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Seed (as superuser, RLS bypassed)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@alpha.test'),   -- Alpha owner
  ('00000000-0000-0000-0000-00000000000b', 'bob@beta.test'),      -- Beta owner
  ('00000000-0000-0000-0000-00000000000c', 'cara@alpha.test'),    -- Alpha contributor
  ('00000000-0000-0000-0000-00000000000d', 'dan@alpha.test'),     -- Alpha admin
  ('00000000-0000-0000-0000-00000000000e', 'nina@new.test'),      -- invited later
  ('00000000-0000-0000-0000-0000000000f1', 'owner@vistrel.test'), -- platform owner
  ('00000000-0000-0000-0000-0000000000f2', 'support@vistrel.test'),
  ('00000000-0000-0000-0000-0000000000f3', 'installer@vistrel.test');

insert into public.platform_staff (user_id, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'platform_owner'),
  ('00000000-0000-0000-0000-0000000000f2', 'support'),
  ('00000000-0000-0000-0000-0000000000f3', 'installer');

insert into public.organizations (id, name, slug) values
  ('a0000000-0000-0000-0000-000000000000', 'Alpha Church', 'alpha'),
  ('b0000000-0000-0000-0000-000000000000', 'Beta Church', 'beta');

insert into public.campuses (id, org_id, name) values
  ('ac000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'Main'),
  ('bc000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000', 'Main');

insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000c', 'contributor'),
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000d', 'admin'),
  ('b0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000b', 'owner');

insert into public.panels (id, org_id, serial_number, friendly_name, width_px, height_px) values
  ('a1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'TU-ALPHA-1', 'Lobby left', 640, 1920),
  ('b1000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000', 'TU-BETA-1', 'Foyer', 640, 1920);
insert into public.panel_vnnox (panel_id, player_id) values
  ('a1000000-0000-0000-0000-000000000000', 'vnnox-player-a'),
  ('b1000000-0000-0000-0000-000000000000', 'vnnox-player-b');

insert into public.media (id, org_id, storage_path, kind, mime_type, uploaded_by) values
  ('a2000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000',
   'a0000000-0000-0000-0000-000000000000/welcome.png', 'image', 'image/png', '00000000-0000-0000-0000-00000000000a'),
  ('b2000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000',
   'b0000000-0000-0000-0000-000000000000/welcome.png', 'image', 'image/png', '00000000-0000-0000-0000-00000000000b');

insert into public.playlists (id, org_id, name) values
  ('a3000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'Sunday'),
  ('b3000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000', 'Sunday');

insert into public.publish_jobs (org_id, panel_id, kind, payload) values
  ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'program', '{"secret":"player-id"}'),
  ('b0000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'program', '{"secret":"player-id"}');

-- The profile trigger ran for every auth user.
select _t.expect_count('select 1 from public.profiles', 8);

-- ---------------------------------------------------------------------------
-- Anonymous visitors get nothing
-- ---------------------------------------------------------------------------
set local role anon;
select _t.expect_error('select * from public.organizations', '42501');
select _t.expect_error('select * from public.panels', '42501');
select _t.expect_error('select public.accept_pending_invitations()', '42501');
reset role;

-- ---------------------------------------------------------------------------
-- Alice (Alpha owner) sees only Alpha
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select _t.expect_count('select 1 from public.organizations', 1);
select _t.expect_count($q$select 1 from public.organizations where slug = 'beta'$q$, 0);
select _t.expect_count('select 1 from public.panels', 1);
select _t.expect_count('select 1 from public.media', 1);
select _t.expect_count('select 1 from public.playlists', 1);
select _t.expect_count('select 1 from public.campuses', 1);
select _t.expect_count('select 1 from public.memberships', 3);
select _t.expect_count($q$select 1 from public.profiles where email = 'bob@beta.test'$q$, 0);
select _t.expect_count('select id, status from public.publish_jobs', 1);

-- VNNOX internals are off limits.
select _t.expect_error('select * from public.panel_vnnox', '42501');
select _t.expect_error('select * from public.organization_vnnox', '42501');
select _t.expect_error('select * from public.vnnox_call_log', '42501');
-- Panel catalog (vendors, costs) is staff/service only.
select _t.expect_error('select * from public.panel_models', '42501');
select _t.expect_error('select * from public.panel_model_sources', '42501');
select _t.expect_error('select payload from public.publish_jobs', '42501');
select _t.expect_error('select * from public.claim_publish_jobs(1)', '42501');

-- Cannot write into Beta.
select _t.expect_error($q$
  insert into public.media (org_id, storage_path, kind, mime_type, uploaded_by)
  values ('b0000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000/x.png',
          'image', 'image/png', '00000000-0000-0000-0000-00000000000a')$q$, '42501');
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('b0000000-0000-0000-0000-000000000000', 'hijack')$q$, '42501');

-- Cannot put Beta's media into an Alpha playlist (composite foreign key).
select _t.expect_error($q$
  insert into public.playlist_items (playlist_id, org_id, position, media_id)
  values ('a3000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 0,
          'b2000000-0000-0000-0000-000000000000')$q$, '23503');

-- Cannot schedule onto Beta's panel.
select _t.expect_error($q$
  insert into public.schedules (org_id, playlist_id, panel_id, kind)
  values ('a0000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
          'b1000000-0000-0000-0000-000000000000', 'default')$q$, '23503');

-- Can store media only under its own folder.
select _t.expect_error($q$
  insert into public.media (org_id, storage_path, kind, mime_type, uploaded_by)
  values ('a0000000-0000-0000-0000-000000000000', 'b0000000-0000-0000-0000-000000000000/x.png',
          'image', 'image/png', '00000000-0000-0000-0000-00000000000a')$q$, '23514');

-- Normal work inside Alpha succeeds.
insert into public.playlist_items (playlist_id, org_id, position, media_id)
values ('a3000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 0,
        'a2000000-0000-0000-0000-000000000000');
insert into public.schedules (org_id, playlist_id, panel_id, kind)
values ('a0000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
        'a1000000-0000-0000-0000-000000000000', 'default');

-- Rename own panel; cannot rename Beta's (no rows visible) or reassign a panel.
update public.panels set friendly_name = 'Lobby L' where id = 'a1000000-0000-0000-0000-000000000000';
select _t.expect_count($q$select 1 from public.panels where friendly_name = 'Lobby L'$q$, 1);
update public.panels set friendly_name = 'pwned' where id = 'b1000000-0000-0000-0000-000000000000';
select _t.expect_error($q$
  update public.panels set org_id = 'b0000000-0000-0000-0000-000000000000'
  where id = 'a1000000-0000-0000-0000-000000000000'$q$, '42501');
select _t.expect_error($q$update public.organizations set status = 'active'$q$, '42501');

-- Storage: own folder yes, Beta's folder no.
insert into storage.objects (bucket_id, name) values ('media', 'a0000000-0000-0000-0000-000000000000/new.png');
select _t.expect_error($q$
  insert into storage.objects (bucket_id, name) values ('media', 'b0000000-0000-0000-0000-000000000000/new.png')$q$,
  '42501');
select _t.expect_error($q$
  insert into storage.objects (bucket_id, name) values ('media', 'not-a-uuid/new.png')$q$, '42501');

-- Staff RPCs are refused.
select _t.expect_error($q$select public.admin_create_organization('X', 'x', 'x@x.test')$q$, '42501');
select _t.expect_error($q$select public.start_support_session('b0000000-0000-0000-0000-000000000000')$q$, '42501');
reset role;

-- Brand kits and designs: Alice can make her own, not Beta's.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into public.brand_kits (org_id, color_primary) values ('a0000000-0000-0000-0000-000000000000', '#112233');
select _t.expect_error($q$
  insert into public.brand_kits (org_id) values ('b0000000-0000-0000-0000-000000000000')$q$, '42501');
select _t.expect_error($q$
  update public.brand_kits set logo_path = 'b0000000-0000-0000-0000-000000000000/logo.png'
  where org_id = 'a0000000-0000-0000-0000-000000000000'$q$, '23514');
insert into public.designs (id, org_id, name, width_px, height_px, doc, created_by) values
  ('a4000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'Welcome', 640, 1920, '{}',
   '00000000-0000-0000-0000-00000000000a');
select _t.expect_error($q$
  insert into public.designs (org_id, width_px, height_px, doc, created_by)
  values ('b0000000-0000-0000-0000-000000000000', 640, 1920, '{}', '00000000-0000-0000-0000-00000000000a')$q$, '42501');
update public.media set design_id = 'a4000000-0000-0000-0000-000000000000', design_part = 0
  where id = 'a2000000-0000-0000-0000-000000000000';
reset role;

-- Cara (Alpha contributor) can read the brand kit but not change it, and
-- cannot edit Alice's design.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select _t.expect_count('select 1 from public.brand_kits', 1);
update public.brand_kits set color_primary = '#000000';
select _t.expect_count($q$select 1 from public.brand_kits where color_primary = '#112233'$q$, 1);
update public.designs set name = 'mine now';
select _t.expect_count($q$select 1 from public.designs where name = 'Welcome'$q$, 1);
reset role;

-- A design can't claim another tenant's image (composite foreign key).
select _t.expect_error($q$
  update public.media set design_id = 'a4000000-0000-0000-0000-000000000000'
  where id = 'b2000000-0000-0000-0000-000000000000'$q$, '23503');

-- Bob's view from Beta: none of Alice's changes are visible, and his panel kept its name.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_count('select 1 from public.panels', 1);
select _t.expect_count($q$select 1 from public.panels where friendly_name = 'Foyer'$q$, 1);
select _t.expect_count('select 1 from public.schedules', 0);
select _t.expect_count('select 1 from public.designs', 0);
select _t.expect_count('select 1 from public.brand_kits', 0);
select _t.expect_count($q$select 1 from public.audit_log where org_id <> 'b0000000-0000-0000-0000-000000000000'$q$, 0);
reset role;

-- ---------------------------------------------------------------------------
-- Playlists and scheduling
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
-- Alice saves Alpha's playlist in one go: two slides, in order.
select _t.expect_count($q$
  select public.save_playlist('a3000000-0000-0000-0000-000000000000', 'Sunday morning',
    '[{"media_id":"a2000000-0000-0000-0000-000000000000","duration_seconds":8},
      {"media_id":"a2000000-0000-0000-0000-000000000000","duration_seconds":12,"transition":"cut"}]')
  where true$q$, 1);
select _t.expect_count($q$
  select 1 from public.playlist_items where playlist_id = 'a3000000-0000-0000-0000-000000000000'
    and ((position = 0 and duration_seconds = 8) or (position = 1 and transition = 'cut'))$q$, 2);
select _t.expect_count($q$select 1 from public.playlists where name = 'Sunday morning'$q$, 1);
select _t.expect_count($q$select 1 from public.audit_log where action = 'playlist.saved'$q$, 1);
-- Not Beta's playlist, and not Beta's media.
select _t.expect_error($q$
  select public.save_playlist('b3000000-0000-0000-0000-000000000000', 'x', '[]')$q$, '42501');
select _t.expect_error($q$
  select public.save_playlist('a3000000-0000-0000-0000-000000000000', null,
    '[{"media_id":"b2000000-0000-0000-0000-000000000000"}]')$q$, '23503');
-- One default playlist per screen.
select _t.expect_error($q$
  insert into public.schedules (org_id, playlist_id, panel_id, kind)
  values ('a0000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
          'a1000000-0000-0000-0000-000000000000', 'default')$q$, '23505');
-- Contributors cannot rearrange playlists.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select _t.expect_error($q$
  select public.save_playlist('a3000000-0000-0000-0000-000000000000', 'x', '[]')$q$, '42501');
reset role;

-- ---------------------------------------------------------------------------
-- Emergency messages and screens side by side
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
-- Alice (owner) starts an alert on her screen; a second one replaces it.
select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'LOCKDOWN', 'Stay where you are.', true,
  array['a1000000-0000-0000-0000-000000000000']::uuid[], array['a1000000-0000-0000-0000-000000000000']::uuid[],
  '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/x/640x1920.jpg"}}', 30);
select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'weather', 'SEVERE WEATHER', '', true,
  array['a1000000-0000-0000-0000-000000000000']::uuid[], array['a1000000-0000-0000-0000-000000000000']::uuid[],
  '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/y/640x1920.jpg"}}', null);
select _t.expect_count('select 1 from public.emergency_alerts where ended_at is null', 1);
select _t.expect_count('select 1 from public.emergency_alerts', 2);
-- Not on Beta's screen, not with a picture from Beta's folder, not straight into the table.
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'X', '', false,
    array['b1000000-0000-0000-0000-000000000000']::uuid[], array['b1000000-0000-0000-0000-000000000000']::uuid[], '{}', 5)$q$, '42501');
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'X', '', true,
    array['a1000000-0000-0000-0000-000000000000']::uuid[], array['a1000000-0000-0000-0000-000000000000']::uuid[],
    '{"640x1920": {"path": "b0000000-0000-0000-0000-000000000000/x.jpg"}}', 5)$q$, '42501');
select _t.expect_error($q$
  insert into public.emergency_alerts (org_id, preset, headline, all_screens, panel_ids, sent_to, images)
  values ('a0000000-0000-0000-0000-000000000000', 'custom', 'X', true, '{}', '{}', '{}')$q$, '42501');
-- Bob (Beta) cannot start one for Alpha, see Alpha's, or end it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'X', '', true,
    array['a1000000-0000-0000-0000-000000000000']::uuid[], array['a1000000-0000-0000-0000-000000000000']::uuid[], '{}', 5)$q$, '42501');
select _t.expect_count('select 1 from public.emergency_alerts', 0);
reset role;
select set_config('_t.alert', (select id::text from public.emergency_alerts where ended_at is null), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_error(format('select public.end_emergency(%L)', current_setting('_t.alert')), '42501');
-- Cara (contributor) can see it but not end it; Alice ends it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select _t.expect_count('select 1 from public.emergency_alerts where ended_at is null', 1);
select _t.expect_error(format('select public.end_emergency(%L)', current_setting('_t.alert')), '42501');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select _t.expect_count(format('select 1 where public.end_emergency(%L)', current_setting('_t.alert')), 1);
select _t.expect_count(format('select 1 where public.end_emergency(%L)', current_setting('_t.alert')), 0);
select _t.expect_count('select 1 from public.emergency_alerts where ended_at is null', 0);
-- Groups: a wall can be chained; a screen belongs to one group only.
insert into public.panel_groups (id, org_id, name, wiring)
values ('a5000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'Lobby wall', 'chained'),
       ('a6000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'Other', 'separate');
insert into public.panel_group_members (group_id, org_id, panel_id, position)
values ('a5000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 0);
select _t.expect_error($q$
  insert into public.panel_group_members (group_id, org_id, panel_id, position)
  values ('a6000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 0)$q$, '23505');
select _t.expect_error($q$
  update public.panel_groups set wiring = 'sideways' where id = 'a5000000-0000-0000-0000-000000000000'$q$, '23514');
delete from public.panel_groups where org_id = 'a0000000-0000-0000-0000-000000000000';
reset role;

-- ---------------------------------------------------------------------------
-- Screen health: on/off times, alerts, snapshots, alert email choices
-- ---------------------------------------------------------------------------
set local role service_role;
insert into public.panel_alerts (org_id, panel_id, started_at) values
  ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', now()),
  ('b0000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', now());
insert into public.panel_screenshots (org_id, panel_id, token_hash) values
  ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'hash-of-secret-token');
reset role;

set local role authenticated;
-- Alice (Alpha owner) sets times on her own screen only.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into public.panel_power_rules (org_id, panel_id, action, at_time)
values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'off', '22:00');
select _t.expect_error($q$
  insert into public.panel_power_rules (org_id, panel_id, action, at_time)
  values ('b0000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'off', '22:00')$q$, '42501');
select _t.expect_error($q$
  insert into public.panel_power_rules (org_id, panel_id, action, at_time)
  values ('a0000000-0000-0000-0000-000000000000', 'b1000000-0000-0000-0000-000000000000', 'off', '22:00')$q$, '23503');
select _t.expect_error($q$
  insert into public.panel_power_rules (org_id, panel_id, action, at_time)
  values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'brightness', '18:00')$q$, '23514');
select _t.expect_count('select 1 from public.panel_alerts', 1);
select _t.expect_count('select id from public.panel_screenshots', 1);
select _t.expect_error('select token_hash from public.panel_screenshots', '42501');
select _t.expect_error($q$insert into public.panel_alerts (org_id, panel_id, started_at)
  values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', now())$q$, '42501');
insert into public.alert_preferences (org_id, user_id, email_offline)
values ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a', false);
select _t.expect_error($q$insert into public.alert_preferences (org_id, user_id, email_offline)
  values ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000c', true)$q$, '42501');
-- Cara (contributor) reads the times but can't change them; she chooses her own emails.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select _t.expect_count('select 1 from public.panel_power_rules', 1);
select _t.expect_error($q$
  insert into public.panel_power_rules (org_id, panel_id, action, at_time)
  values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000000', 'on', '07:00')$q$, '42501');
insert into public.alert_preferences (org_id, user_id, email_offline)
values ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000c', true);
select _t.expect_count('select 1 from public.alert_preferences', 1); -- only her own
-- Bob (Beta) sees Beta's alert, none of Alpha's times or snapshots, and can't join Alpha's emails.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_count('select 1 from public.panel_alerts', 1);
select _t.expect_count('select 1 from public.panel_power_rules', 0);
select _t.expect_count('select id from public.panel_screenshots', 0);
select _t.expect_error($q$insert into public.alert_preferences (org_id, user_id, email_offline)
  values ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000b', true)$q$, '42501');
reset role;
set local role service_role;
delete from public.panel_power_rules;
delete from public.panel_alerts;
delete from public.panel_screenshots;
delete from public.alert_preferences;
reset role;

-- ---------------------------------------------------------------------------
-- Roles inside a tenant
-- ---------------------------------------------------------------------------
set local role authenticated;
-- Cara, contributor: can upload her own media, cannot build playlists.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
insert into public.media (org_id, storage_path, kind, mime_type, uploaded_by)
values ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000/cara.png',
        'image', 'image/png', '00000000-0000-0000-0000-00000000000c');
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('a0000000-0000-0000-0000-000000000000', 'mine')$q$, '42501');
select _t.expect_count('select 1 from public.audit_log', 0); -- contributors don't see the audit log

-- Dan, admin: can add editors, cannot promote anyone to owner.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select _t.expect_error($q$
  update public.memberships set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c'$q$, '42501');
insert into public.invitations (org_id, email, role)
values ('a0000000-0000-0000-0000-000000000000', 'nina@new.test', 'editor');
select _t.expect_error($q$
  insert into public.invitations (org_id, email, role)
  values ('a0000000-0000-0000-0000-000000000000', 'boss@new.test', 'owner')$q$, '42501');

-- Nina accepts her invitation and lands in Alpha as an editor.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select _t.expect_count('select 1 from public.organizations', 0);
select _t.expect_count('select * from public.accept_pending_invitations()', 1);
select _t.expect_count($q$select 1 from public.memberships where role = 'editor'$q$, 1);
select _t.expect_count('select 1 from public.organizations', 1);

-- Re-inviting someone with a weaker role never demotes them (Dan can't demote Nina by invitation).
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into public.invitations (org_id, email, role)
values ('a0000000-0000-0000-0000-000000000000', 'nina@new.test', 'contributor');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select _t.expect_count('select * from public.accept_pending_invitations()', 1);
select _t.expect_count($q$select 1 from public.memberships where role = 'editor'$q$, 1);
reset role;

-- ---------------------------------------------------------------------------
-- Approval and the multi-campus library
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '', true);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000010', 'ed@north.test'),    -- Alpha North editor
  ('00000000-0000-0000-0000-000000000011', 'vol@north.test');   -- Alpha North contributor
insert into public.campuses (id, org_id, name) values
  ('ac000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'North'),
  ('ac000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000000', 'South');
insert into public.memberships (org_id, user_id, campus_id, role) values
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000010', 'ac000000-0000-0000-0000-000000000001', 'editor'),
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000011', 'ac000000-0000-0000-0000-000000000001', 'contributor');
insert into public.panels (id, org_id, campus_id, serial_number, friendly_name) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001', 'TU-NORTH-1', 'North lobby');
insert into public.media (id, org_id, campus_id, storage_path, kind, mime_type) values
  ('a2000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000000/south.png', 'image', 'image/png');
-- Graphics added before this feature, or by the server, are approved.
select _t.expect_count($q$select 1 from public.media where approval_status = 'approved'
  and id in ('a2000000-0000-0000-0000-000000000000', 'a2000000-0000-0000-0000-000000000002')$q$, 2);
-- Cara's earlier upload (contributor) waits for approval.
select _t.expect_count($q$select 1 from public.media where storage_path like '%/cara.png' and approval_status = 'pending'$q$, 1);

set local role authenticated;
-- Vol (North contributor): her upload waits, and she can't share or approve it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', true);
insert into public.media (id, org_id, campus_id, storage_path, kind, mime_type, uploaded_by, approval_status, shared_across_campuses)
values ('a2000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001',
        'a0000000-0000-0000-0000-000000000000/vol.png', 'image', 'image/png', '00000000-0000-0000-0000-000000000011', 'approved', true);
select _t.expect_count($q$select 1 from public.media where id = 'a2000000-0000-0000-0000-000000000003'
  and approval_status = 'pending' and not shared_across_campuses$q$, 1);
update public.media set approval_status = 'approved' where id = 'a2000000-0000-0000-0000-000000000003';
select _t.expect_count($q$select 1 from public.media where id = 'a2000000-0000-0000-0000-000000000003' and approval_status = 'pending'$q$, 1);
-- Not into the shared library or another campus.
select _t.expect_error($q$
  insert into public.media (org_id, storage_path, kind, mime_type, uploaded_by)
  values ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000/v2.png', 'image', 'image/png',
          '00000000-0000-0000-0000-000000000011')$q$, '42501');
select _t.expect_error($q$
  insert into public.media (org_id, campus_id, storage_path, kind, mime_type, uploaded_by)
  values ('a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000002',
          'a0000000-0000-0000-0000-000000000000/v3.png', 'image', 'image/png', '00000000-0000-0000-0000-000000000011')$q$, '42501');
-- She proposes a new North playlist using her waiting graphic.
select _t.expect_count($q$
  select 1 where public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'North welcome',
    '[{"media_id":"a2000000-0000-0000-0000-000000000003","duration_seconds":9}]',
    'ac000000-0000-0000-0000-000000000001', 'For Sunday') is not null$q$, 1);
-- Not with Beta's graphic, South's unshared one, or garbage.
select _t.expect_error($q$
  select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'x',
    '[{"media_id":"b2000000-0000-0000-0000-000000000000"}]', 'ac000000-0000-0000-0000-000000000001')$q$, '23514');
select _t.expect_error($q$
  select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'x',
    '[{"media_id":"a2000000-0000-0000-0000-000000000002"}]', 'ac000000-0000-0000-0000-000000000001')$q$, '23514');
select _t.expect_error($q$
  select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'x',
    '[{"media_id":"nope"}]', 'ac000000-0000-0000-0000-000000000001')$q$, '23514');
-- Not for South, not into Beta, and she can't approve or save playlists herself.
select _t.expect_error($q$
  select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'x', '[]',
    'ac000000-0000-0000-0000-000000000002')$q$, '42501');
select _t.expect_error($q$
  select public.submit_playlist_request('b0000000-0000-0000-0000-000000000000', 'b3000000-0000-0000-0000-000000000000', 'x', '[]')$q$, '42501');
select _t.expect_error($q$select public.review_media(array['a2000000-0000-0000-0000-000000000003']::uuid[], true)$q$, '42501');
select _t.expect_error($q$
  select public.review_playlist_request(id, true) from public.content_requests$q$, '42501');
select _t.expect_error($q$
  insert into public.content_requests (org_id, name) values ('a0000000-0000-0000-0000-000000000000', 'x')$q$, '42501');

-- Bob (Beta) sees none of it and can't review it.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_count('select 1 from public.content_requests', 0);
select _t.expect_error($q$select public.review_media(array['a2000000-0000-0000-0000-000000000003']::uuid[], true)$q$, '42501');
reset role;
select set_config('_t.req', (select id::text from public.content_requests where name = 'North welcome'), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_error(format('select public.review_playlist_request(%L, true)', current_setting('_t.req')), '42501');

-- Ed (North editor): church-wide content and South's are not his to change.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000010', true);
select _t.expect_error($q$
  select public.save_playlist('a3000000-0000-0000-0000-000000000000', 'x', '[]')$q$, '42501');
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('a0000000-0000-0000-0000-000000000000', 'shared')$q$, '42501');
select _t.expect_error($q$select public.review_media(array['a2000000-0000-0000-0000-000000000002']::uuid[], true)$q$, '42501');
-- He approves Vol's playlist: it's created at North and her graphic is approved with it.
select _t.expect_count(format('select 1 where public.review_playlist_request(%L, true, %L) is not null',
  current_setting('_t.req'), 'Looks great'), 1);
select _t.expect_error(format('select public.review_playlist_request(%L, true)', current_setting('_t.req')), '55000');
select _t.expect_count($q$select 1 from public.playlists where name = 'North welcome'
  and campus_id = 'ac000000-0000-0000-0000-000000000001'$q$, 1);
select _t.expect_count($q$select 1 from public.playlist_items i join public.playlists p on p.id = i.playlist_id
  where p.name = 'North welcome' and i.duration_seconds = 9$q$, 1);
select _t.expect_count($q$select 1 from public.media where id = 'a2000000-0000-0000-0000-000000000003'
  and approval_status = 'approved' and reviewed_by = '00000000-0000-0000-0000-000000000010'$q$, 1);
select _t.expect_count($q$select 1 from public.content_requests where status = 'approved' and review_note = 'Looks great'$q$, 1);
-- He plans it on the North screen, and can't plan the church-wide screen.
insert into public.schedules (org_id, playlist_id, panel_id, kind)
select 'a0000000-0000-0000-0000-000000000000', id, 'a1000000-0000-0000-0000-000000000001', 'default'
from public.playlists where name = 'North welcome';
select _t.expect_error($q$
  insert into public.schedules (org_id, playlist_id, panel_id, kind, days_of_week, start_time, end_time)
  values ('a0000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
          'a1000000-0000-0000-0000-000000000000', 'weekly', '{0}', '09:00', '10:00')$q$, '42501');
-- The shared playlist is fine on his North screen.
insert into public.schedules (org_id, playlist_id, panel_id, kind, days_of_week, start_time, end_time)
values ('a0000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000000',
        'a1000000-0000-0000-0000-000000000001', 'weekly', '{0}', '09:00', '10:00');
-- A North playlist can't use South's unshared graphic.
select _t.expect_error($q$
  insert into public.playlist_items (playlist_id, org_id, position, media_id)
  select id, org_id, 5, 'a2000000-0000-0000-0000-000000000002' from public.playlists where name = 'North welcome'$q$, '23514');
reset role;

set local role authenticated;
-- Alice (owner) can't put the North-only playlist on a church-wide screen, or move it away from North's screen.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select _t.expect_error($q$
  insert into public.schedules (org_id, playlist_id, panel_id, kind, days_of_week, start_time, end_time)
  select 'a0000000-0000-0000-0000-000000000000', id, 'a1000000-0000-0000-0000-000000000000', 'weekly', '{0}', '09:00', '10:00'
  from public.playlists where name = 'North welcome'$q$, '23514');
select _t.expect_error($q$
  update public.playlists set campus_id = 'ac000000-0000-0000-0000-000000000002' where name = 'North welcome'$q$, '23514');
-- Un-sharing or moving a graphic that other playlists use is refused.
select _t.expect_error($q$
  update public.media set campus_id = 'ac000000-0000-0000-0000-000000000002' where id = 'a2000000-0000-0000-0000-000000000003'$q$, '23514');
-- Sharing South's graphic makes it usable at North.
update public.media set shared_across_campuses = true where id = 'a2000000-0000-0000-0000-000000000002';
insert into public.playlist_items (playlist_id, org_id, position, media_id)
select id, org_id, 5, 'a2000000-0000-0000-0000-000000000002' from public.playlists where name = 'North welcome';

-- Vol replaces her approved picture: it waits for approval again.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', true);
update public.media set storage_path = 'a0000000-0000-0000-0000-000000000000/vol-v2.png', md5 = 'x'
  where id = 'a2000000-0000-0000-0000-000000000003';
select _t.expect_count($q$select 1 from public.media where id = 'a2000000-0000-0000-0000-000000000003'
  and approval_status = 'pending' and reviewed_by is null$q$, 1);
-- She proposes a change to the North playlist, then withdraws it.
select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', id, null, '[]') from public.playlists where name = 'North welcome';
select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', id, null, '[]') from public.playlists where name = 'North welcome';
select _t.expect_count($q$select 1 from public.content_requests where status = 'pending'$q$, 1); -- resubmitting replaced it
select _t.expect_count($q$select 1 where public.withdraw_content_request((select id from public.content_requests where status = 'pending'))$q$, 1);
select _t.expect_count($q$select 1 where public.withdraw_content_request((select id from public.content_requests where status = 'withdrawn'))$q$, 0);

-- Ed rejects the new version with a note; a rejected graphic can't be proposed.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000010', true);
select _t.expect_count($q$select 1 where public.review_media(array['a2000000-0000-0000-0000-000000000003']::uuid[], false, 'Typo in the date') = 1$q$, 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', true);
select _t.expect_count($q$select 1 from public.media where id = 'a2000000-0000-0000-0000-000000000003'
  and approval_status = 'rejected' and review_note = 'Typo in the date'$q$, 1);
select _t.expect_error($q$
  select public.submit_playlist_request('a0000000-0000-0000-0000-000000000000', null, 'x',
    '[{"media_id":"a2000000-0000-0000-0000-000000000003"}]', 'ac000000-0000-0000-0000-000000000001')$q$, '23514');
reset role;

-- Play reports: the worker adds time; campus people see only their campus.
set local role service_role;
select _t.expect_count($q$select 1 where public.add_play_time('[
  {"org_id":"a0000000-0000-0000-0000-000000000000","campus_id":"ac000000-0000-0000-0000-000000000001","panel_id":"a1000000-0000-0000-0000-000000000001","hour":"2026-12-13T15:00:00Z","kind":"content","media_id":"a2000000-0000-0000-0000-000000000003","label":"Welcome","seconds":600,"plays":60},
  {"org_id":"a0000000-0000-0000-0000-000000000000","campus_id":null,"panel_id":"a1000000-0000-0000-0000-000000000000","hour":"2026-12-13T15:00:00Z","kind":"content","media_id":"a2000000-0000-0000-0000-000000000003","label":"Welcome","seconds":300,"plays":30}
]') = 2$q$, 1);
-- Adding again sums into the same hour.
select public.add_play_time('[{"org_id":"a0000000-0000-0000-0000-000000000000","campus_id":"ac000000-0000-0000-0000-000000000001","panel_id":"a1000000-0000-0000-0000-000000000001","hour":"2026-12-13T15:00:00Z","kind":"content","media_id":"a2000000-0000-0000-0000-000000000003","seconds":60,"plays":6}]');
select _t.expect_count($q$select 1 from public.play_hours where panel_id = 'a1000000-0000-0000-0000-000000000001' and seconds = 660 and plays = 66$q$, 1);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000010', true);
select _t.expect_count('select 1 from public.play_hours', 1);
select _t.expect_count($q$select 1 where (public.play_report('a0000000-0000-0000-0000-000000000000', '2026-12-01', '2027-01-01') #>> '{totals,plays}')::numeric = 66$q$, 1);
select _t.expect_error($q$select public.add_play_time('[]')$q$, '42501');
select _t.expect_error($q$insert into public.play_hours (org_id, panel_id, hour, kind) values
  ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', '2026-12-13T16:00:00Z', 'content')$q$, '42501');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select _t.expect_count($q$select 1 where (public.play_report('a0000000-0000-0000-0000-000000000000', '2026-12-01', '2027-01-01') #>> '{totals,plays}')::numeric = 96$q$, 1);
select _t.expect_count($q$select 1 where (public.play_report('a0000000-0000-0000-0000-000000000000', '2026-12-01', '2027-01-01', 'America/New_York', null, null, null, true) -> 'detail') is not null$q$, 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_count('select 1 from public.play_hours', 0);
select _t.expect_error('select 1 from public.play_marks', '42501');
reset role;

-- Clean up so the staff checks below count as before.
delete from public.play_hours;
select set_config('request.jwt.claim.sub', '', true);
delete from public.content_requests;
delete from public.schedules where panel_id = 'a1000000-0000-0000-0000-000000000001';
delete from public.playlists where name = 'North welcome';
delete from public.media where id in ('a2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000003');
delete from public.panels where id = 'a1000000-0000-0000-0000-000000000001';
delete from public.memberships where campus_id is not null;
delete from public.campuses where id in ('ac000000-0000-0000-0000-000000000001', 'ac000000-0000-0000-0000-000000000002');
delete from public.audit_log where org_id = 'a0000000-0000-0000-0000-000000000000';

-- ---------------------------------------------------------------------------
-- Campus admins and editors manage only their own campus
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '', true);
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000012', 'na@north.test'),   -- Alpha North admin
  ('00000000-0000-0000-0000-000000000013', 'ne@north.test');   -- Alpha North editor
insert into public.campuses (id, org_id, name) values
  ('ac000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'North'),
  ('ac000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000000', 'South');
insert into public.memberships (org_id, user_id, campus_id, role) values
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000012', 'ac000000-0000-0000-0000-000000000001', 'admin'),
  ('a0000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000013', 'ac000000-0000-0000-0000-000000000001', 'editor');
insert into public.panels (id, org_id, campus_id, serial_number, friendly_name, width_px, height_px) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001', 'TU-NORTH-1', 'North lobby', 640, 1920),
  ('a1000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000002', 'TU-SOUTH-1', 'South lobby', 640, 1920);
insert into public.invitations (org_id, email, role, campus_id) values
  ('a0000000-0000-0000-0000-000000000000', 'south-vol@new.test', 'contributor', 'ac000000-0000-0000-0000-000000000002');

set local role authenticated;
-- North admin: North's screens only.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', true);
update public.panels set friendly_name = 'North foyer' where id = 'a1000000-0000-0000-0000-000000000001';
update public.panels set friendly_name = 'pwned' where id in ('a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000000');
select _t.expect_count($q$select 1 from public.panels where friendly_name = 'North foyer'$q$, 1);
select _t.expect_count($q$select 1 from public.panels where friendly_name = 'pwned'$q$, 0);
select _t.expect_error($q$
  update public.panels set campus_id = 'ac000000-0000-0000-0000-000000000002' where id = 'a1000000-0000-0000-0000-000000000001'$q$, '42501');
insert into public.panel_power_rules (org_id, panel_id, action, at_time)
values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 'off', '22:00');
select _t.expect_error($q$
  insert into public.panel_power_rules (org_id, panel_id, action, at_time)
  values ('a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002', 'off', '22:00')$q$, '42501');
-- Groups: a North group of North screens; not South's screens, not a church-wide group.
insert into public.panel_groups (id, org_id, campus_id, name)
values ('a5000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'ac000000-0000-0000-0000-000000000001', 'North wall');
insert into public.panel_group_members (group_id, org_id, panel_id, position)
values ('a5000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001', 0);
select _t.expect_error($q$
  insert into public.panel_group_members (group_id, org_id, panel_id, position)
  values ('a5000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002', 1)$q$, '42501');
select _t.expect_error($q$
  insert into public.panel_groups (org_id, name) values ('a0000000-0000-0000-0000-000000000000', 'Whole church')$q$, '42501');
-- People: North editors and contributors only.
insert into public.invitations (org_id, email, role, campus_id)
values ('a0000000-0000-0000-0000-000000000000', 'north-ed@new.test', 'editor', 'ac000000-0000-0000-0000-000000000001');
select _t.expect_error($q$
  insert into public.invitations (org_id, email, role)
  values ('a0000000-0000-0000-0000-000000000000', 'everywhere@new.test', 'editor')$q$, '42501');
select _t.expect_error($q$
  insert into public.invitations (org_id, email, role, campus_id)
  values ('a0000000-0000-0000-0000-000000000000', 'boss@new.test', 'admin', 'ac000000-0000-0000-0000-000000000001')$q$, '42501');
select _t.expect_count('select 1 from public.invitations', 1); -- not South's or church-wide invitations
update public.memberships set role = 'editor' where user_id = '00000000-0000-0000-0000-00000000000c';
select _t.expect_count($q$select 1 from public.memberships where user_id = '00000000-0000-0000-0000-00000000000c' and role = 'contributor'$q$, 1);
update public.memberships set role = 'contributor' where user_id = '00000000-0000-0000-0000-000000000013';
select _t.expect_count($q$select 1 from public.memberships where user_id = '00000000-0000-0000-0000-000000000013' and role = 'contributor'$q$, 1);
update public.memberships set role = 'editor' where user_id = '00000000-0000-0000-0000-000000000013';

-- North editor: emergencies on North's screens only.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000013', true);
select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'weather', 'SEVERE WEATHER', '', false,
  array['a1000000-0000-0000-0000-000000000001']::uuid[], array['a1000000-0000-0000-0000-000000000001']::uuid[],
  '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/n/640x1920.jpg"}}', null);
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'X', '', false,
    array['a1000000-0000-0000-0000-000000000002']::uuid[], array['a1000000-0000-0000-0000-000000000002']::uuid[],
    '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/s.jpg"}}', 5)$q$, '42501');
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'X', '', true,
    array['a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001']::uuid[],
    array['a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000001']::uuid[],
    '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/s.jpg"}}', 5)$q$, '42501');
-- Alice (owner) replaces it with a church-wide alert; North's editor can't end or replace that one.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'lockdown', 'LOCKDOWN', '', true,
  array['a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002']::uuid[],
  array['a1000000-0000-0000-0000-000000000000', 'a1000000-0000-0000-0000-000000000002']::uuid[],
  '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/c/640x1920.jpg"}}', null);
select _t.expect_count($q$select 1 from public.emergency_alerts where ended_at is null and headline = 'LOCKDOWN'$q$, 1);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000013', true);
select _t.expect_error($q$
  select public.start_emergency('a0000000-0000-0000-0000-000000000000', 'weather', 'X', '', false,
    array['a1000000-0000-0000-0000-000000000001']::uuid[], array['a1000000-0000-0000-0000-000000000001']::uuid[],
    '{"640x1920": {"path": "a0000000-0000-0000-0000-000000000000/emergency/n2.jpg"}}', null)$q$, '55006');
select _t.expect_error($q$
  select public.end_emergency(id) from public.emergency_alerts where ended_at is null$q$, '42501');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select _t.expect_count($q$select 1 from public.emergency_alerts where ended_at is null and public.end_emergency(id)$q$, 1);
reset role;

-- Clean up.
select set_config('request.jwt.claim.sub', '', true);
delete from public.emergency_alerts where org_id = 'a0000000-0000-0000-0000-000000000000';
delete from public.panel_groups where id = 'a5000000-0000-0000-0000-000000000001';
delete from public.panel_power_rules;
delete from public.invitations where campus_id is not null;
delete from public.panels where id in ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002');
delete from public.memberships where campus_id is not null;
delete from public.campuses where id in ('ac000000-0000-0000-0000-000000000001', 'ac000000-0000-0000-0000-000000000002');
delete from public.audit_log where org_id = 'a0000000-0000-0000-0000-000000000000';

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
set local role authenticated;

-- Installer: sees the panel registry, not tenant content.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', true);
select _t.expect_count('select 1 from public.panels', 2);
select _t.expect_count('select 1 from public.media', 0);
select * from public.admin_register_panels(array['tu-new-1', 'tu-new-2']);
select _t.expect_count('select 1 from public.panels where org_id is null', 2);
select _t.expect_error($q$
  select public.admin_set_organization_status('a0000000-0000-0000-0000-000000000000', 'suspended', 'x')$q$, '42501');

-- Support: reads every tenant, but changes need an assist session.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
select _t.expect_count('select 1 from public.organizations', 2);
select _t.expect_count('select 1 from public.media', 3);
select _t.expect_error('select * from public.panel_vnnox', '42501');
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('b0000000-0000-0000-0000-000000000000', 'help')$q$, '42501');
select _t.expect_error($q$
  select public.start_support_session('b0000000-0000-0000-0000-000000000000', 'assist', '')$q$, '23514');
select public.start_support_session('b0000000-0000-0000-0000-000000000000', 'assist', 'Ticket 42: fix Sunday playlist');
insert into public.playlists (org_id, name) values ('b0000000-0000-0000-0000-000000000000', 'help');
select _t.expect_count($q$
  select 1 from public.audit_log
  where org_id = 'b0000000-0000-0000-0000-000000000000' and entity_type = 'playlists'
    and actor_is_staff and support_session_id is not null$q$, 1);
select public.end_support_session('b0000000-0000-0000-0000-000000000000');
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('b0000000-0000-0000-0000-000000000000', 'again')$q$, '42501');

-- Support suspends Alpha.
select public.admin_set_organization_status('a0000000-0000-0000-0000-000000000000', 'suspended', 'Requested by church');
select _t.expect_error($q$
  select public.admin_set_organization_status('a0000000-0000-0000-0000-000000000000', 'disconnected', 'x')$q$, '42501');

-- Alice is locked out while suspended.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select _t.expect_count('select 1 from public.organizations', 0);
select _t.expect_count('select 1 from public.panels', 0);
select _t.expect_error($q$
  insert into public.playlists (org_id, name) values ('a0000000-0000-0000-0000-000000000000', 'x')$q$, '42501');

-- Bob (Beta owner) can see the support session and the audited change.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_count('select 1 from public.support_sessions', 1);
select _t.expect_count($q$select 1 from public.audit_log where actor_is_staff$q$, 3); -- session start, the change, session end

-- Platform owner moves Beta's panel to Alpha; Beta's references to it go away.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
select public.admin_assign_panel('b1000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000000');
select _t.expect_count($q$
  select 1 from public.panels where id = 'b1000000-0000-0000-0000-000000000000'
    and org_id = 'a0000000-0000-0000-0000-000000000000' and friendly_name is null$q$, 1);
reset role;

-- Service role can claim queued jobs.
set local role service_role;
select _t.expect_count('select * from public.claim_publish_jobs(10)', 2);
select _t.expect_count('select * from public.claim_publish_jobs(10)', 0);
reset role;

-- Canva sign-ins are server-only: signed-in people can't read or write them.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select _t.expect_error('select 1 from public.canva_connections', '42501');
select _t.expect_error($q$
  insert into public.canva_connections (user_id, access_token, refresh_token, expires_at)
  values ('00000000-0000-0000-0000-00000000000b', 'x', 'y', now())$q$, '42501');
reset role;

\echo 'All tenant isolation tests passed.'
rollback;
