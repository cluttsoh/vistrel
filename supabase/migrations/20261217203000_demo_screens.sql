-- Vistrel Cloud: demo screens
--
-- panel_vnnox.simulated: a demo screen. It stays on the in-memory stand-in even
-- when VNNOX_MODE=live, so Demo Church (and any sales demo) keeps working after
-- real panels go live. Staff toggle it on the Admin panel page. Additive only.

alter table public.panel_vnnox
  add column if not exists simulated boolean not null default false;

comment on column public.panel_vnnox.simulated is
  'Demo screen: never sent to NovaStar; simulated even in live mode.';

-- Demo Church's screens are demo screens.
insert into public.panel_vnnox (panel_id, simulated)
select p.id, true
from public.panels p
join public.organizations o on o.id = p.org_id
where o.slug = 'demo-church'
on conflict (panel_id) do update set simulated = true;
