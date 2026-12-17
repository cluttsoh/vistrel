-- Vistrel Cloud: churches' own fonts in the graphics editor
--
-- Additive. A church can upload a font file (WOFF2, WOFF, TTF or OTF) and use
-- it in its designs. The file lives under "<org_id>/fonts/" in the media
-- bucket and is recorded in design_assets with kind 'font'. Designs are still
-- rendered into normal library graphics, so panels never need the font.

alter table public.design_assets drop constraint if exists design_assets_kind_check;
alter table public.design_assets add constraint design_assets_kind_check check (kind in ('stock', 'ai', 'font'));

update storage.buckets
set allowed_mime_types = array(
  select distinct t from unnest(allowed_mime_types || array['font/woff2', 'font/woff', 'font/ttf', 'font/otf']) as t order by t
)
where id = 'media';
