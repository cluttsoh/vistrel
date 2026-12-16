-- Vistrel Cloud: live widgets
--
-- A countdown on a design plays on the panel as a tiny self-contained web page
-- (VNNOX "HTML" widget, downloaded once and played offline). The server writes
-- that page into the organization's folder of the private media bucket, so the
-- bucket must accept text/html. Clock and weather need no storage: the player
-- draws them itself.
update storage.buckets
set allowed_mime_types = array(
  select distinct t from unnest(allowed_mime_types || array['text/html']) as t order by t
)
where id = 'media';
