-- Vistrel Cloud: staff setup tools (church and panel setup without SQL)
--
-- Additive only, so the app keeps working whether this runs before or after
-- the code that uses it is deployed.
--
-- 1. panels.vendor: which player platform drives the panel. Only NovaStar is
--    supported today; Huidu is reserved for the second supplier.
-- 2. panel_vnnox.registration: where the panel is in "add this serial number to
--    our NovaStar account" (POST /v2/player/iot-add). The publish worker sends
--    queued registrations and later finds each player's ID by serial number.

alter table public.panels
  add column vendor text not null default 'novastar'
    check (vendor in ('novastar', 'huidu'));
comment on column public.panels.vendor is
  'Player platform: novastar (VNNOX) today; huidu reserved, not supported yet.';

alter table public.panel_vnnox
  add column registration text not null default 'not_sent'
    check (registration in ('not_sent', 'queued', 'waiting_approval', 'added', 'simulated', 'failed')),
  add column registration_error text,
  add column checked_at timestamptz;
comment on column public.panel_vnnox.registration is
  'not_sent, queued (worker sends it), waiting_approval (VNNOX refused: enterprise auth pending), '
  'added (on our account; player_id arrives once it connects), simulated (mock mode), failed.';
comment on column public.panel_vnnox.checked_at is
  'Last time the worker looked this serial up in the VNNOX player list.';

create index panel_vnnox_registration_idx on public.panel_vnnox (registration)
  where registration = 'queued';
