-- Vistrel Cloud: brand kits and designs made in the editor
--
--   * brand_kits: one per organization. Colours, fonts, the logo (a file in
--     the org's own storage folder) and the service-times line that every
--     template starts from.
--   * designs: the editable source of a graphic (a JSON document). Saving a
--     design renders it to an image that lives in the existing media library,
--     so playlists and schedules use it with no changes. media.design_id links
--     the image back to its design so "Edit design" works from the library.
--     A design for a side-by-side group saves one image per screen
--     (design_part 0, 1, 2 ... from left to right).

create table public.brand_kits (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  display_name text check (display_name is null or length(display_name) <= 80),
  tagline text check (tagline is null or length(tagline) <= 120),
  color_primary text not null default '#254D42' check (color_primary ~* '^#[0-9a-f]{6}$'),
  color_secondary text not null default '#C98A2E' check (color_secondary ~* '^#[0-9a-f]{6}$'),
  color_accent text not null default '#F3C677' check (color_accent ~* '^#[0-9a-f]{6}$'),
  color_dark text not null default '#140E0A' check (color_dark ~* '^#[0-9a-f]{6}$'),
  color_light text not null default '#FFF4E4' check (color_light ~* '^#[0-9a-f]{6}$'),
  heading_font text not null default 'fraunces' check (heading_font ~ '^[a-z]{2,20}$'),
  body_font text not null default 'inter' check (body_font ~ '^[a-z]{2,20}$'),
  logo_path text check (logo_path is null or split_part(logo_path, '/', 1) = org_id::text),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.brand_kits is 'One per tenant: logo, colours and fonts used by templates.';

create table public.designs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default 'Untitled design' check (length(trim(name)) between 1 and 120),
  template_id text check (template_id is null or length(template_id) <= 60),
  width_px integer not null check (width_px between 64 and 16384),
  height_px integer not null check (height_px between 64 and 16384),
  -- Number of screens side by side (1 for a single screen).
  parts smallint not null default 1 check (parts between 1 and 12),
  doc jsonb not null check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) < 2000000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);
create index designs_org_idx on public.designs (org_id, updated_at desc);

alter table public.media
  add column design_id uuid,
  add column design_part smallint check (design_part is null or design_part between 0 and 11),
  add constraint media_design_fk foreign key (design_id, org_id)
    references public.designs (id, org_id) on delete set null (design_id);
create unique index media_design_part_unique on public.media (design_id, design_part) where design_id is not null;

do $$
declare t text;
begin
  foreach t in array array['brand_kits', 'designs'] loop
    execute format(
      'create trigger touch_updated_at before update on public.%I
         for each row execute function private.touch_updated_at()', t);
  end loop;
end;
$$;

-- Brand changes are small and worth auditing. Designs are not audited row by
-- row (the document is large); the images they save are, through media.
create function private.audit_brand_kit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.write_audit(coalesce(new.org_id, old.org_id), lower(tg_op), 'brand_kits',
    coalesce(new.org_id, old.org_id)::text, '{}'::jsonb);
  return coalesce(new, old);
end;
$$;
create trigger audit_brand_kit after insert or update or delete on public.brand_kits
  for each row execute function private.audit_brand_kit();

grant select, insert, update, delete on public.brand_kits to authenticated;
grant select, insert, update, delete on public.designs to authenticated;

alter table public.brand_kits enable row level security;
alter table public.designs enable row level security;

-- Brand kit: everyone in the org reads it; editors and up change it.
create policy brand_kits_select on public.brand_kits for select to authenticated
using (private.can_read_org(org_id));
create policy brand_kits_write on public.brand_kits for all to authenticated
using (private.has_org_role(org_id, 'owner', 'admin', 'editor'))
with check (private.has_org_role(org_id, 'owner', 'admin', 'editor'));

-- Designs follow the media rules: every member can make one (they can upload);
-- editors and up change any design, contributors only their own.
create policy designs_select on public.designs for select to authenticated
using (private.can_read_org(org_id));
create policy designs_insert on public.designs for insert to authenticated
with check (
  private.has_org_role(org_id, 'owner', 'admin', 'editor', 'contributor')
  and (created_by = (select auth.uid()) or private.active_assist_session(org_id) is not null)
);
create policy designs_update on public.designs for update to authenticated
using (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and created_by = (select auth.uid()))
)
with check (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and created_by = (select auth.uid()))
);
create policy designs_delete on public.designs for delete to authenticated
using (
  private.has_org_role(org_id, 'owner', 'admin', 'editor')
  or (private.has_org_role(org_id, 'contributor') and created_by = (select auth.uid()))
);
