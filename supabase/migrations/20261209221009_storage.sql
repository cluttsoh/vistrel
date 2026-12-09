-- Vistrel Cloud: private media bucket, one folder per tenant
--
-- Object paths are "<org_id>/<anything>". Clients read through short-lived
-- signed URLs; NovaStar players get a signed URL valid long enough to download.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  false,
  524288000, -- 500 MB, enough for long 4K loops
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']
)
on conflict (id) do nothing;

create policy media_objects_select on storage.objects for select to authenticated
using (
  bucket_id = 'media'
  and private.can_read_org(private.try_uuid((storage.foldername(name))[1]))
);

create policy media_objects_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'media'
  and private.has_org_role(private.try_uuid((storage.foldername(name))[1]),
                           'owner', 'admin', 'editor', 'contributor')
);

create policy media_objects_update on storage.objects for update to authenticated
using (
  bucket_id = 'media'
  and private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'owner', 'admin', 'editor')
)
with check (
  bucket_id = 'media'
  and private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'owner', 'admin', 'editor')
);

create policy media_objects_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'media'
  and private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'owner', 'admin', 'editor')
);
