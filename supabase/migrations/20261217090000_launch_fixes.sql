-- Launch readiness fixes (2026-12-17)
--
-- Accepting an invitation must never lower a role someone already has.
-- Before: an admin could "invite" the church's owner as a contributor, and the
-- next time the owner opened the app their membership was rewritten to
-- contributor. Now the stronger of the two roles is kept (org_role is ordered
-- owner < admin < editor < contributor, so least() is the stronger one).
create or replace function public.accept_pending_invitations()
returns setof uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_email text;
  inv record;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  select lower(email) into my_email from auth.users where id = me;

  for inv in
    select * from public.invitations
    where email = my_email and accepted_at is null and expires_at > now()
    for update
  loop
    insert into public.memberships (org_id, user_id, campus_id, role)
    values (inv.org_id, me, inv.campus_id, inv.role)
    on conflict (org_id, user_id, campus_id)
      do update set role = least(public.memberships.role, excluded.role);
    update public.invitations set accepted_at = now() where id = inv.id;
    return next inv.org_id;
  end loop;
end;
$$;

revoke execute on function public.accept_pending_invitations() from public, anon;
grant execute on function public.accept_pending_invitations() to authenticated;
