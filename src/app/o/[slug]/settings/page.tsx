import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { loadOrg } from "@/lib/tenant";
import { emailConfigured } from "@/lib/health/email";
import { cancelInvitation, inviteTeammate, removeTeammate, setAlertEmail, setTeammateRole } from "./actions";

const roleHelp: Record<string, string> = {
  owner: "Owner: everything, including people",
  admin: "Admin: screens, schedules and editors",
  editor: "Editor: make, schedule and approve graphics",
  contributor: "Contributor: suggest graphics and playlist changes; an editor approves them",
};

export default async function SettingsPage(props: PageProps<"/o/[slug]/settings">) {
  const { slug } = await props.params;
  const { error, notice } = await props.searchParams;
  const { supabase, org, role, words, canManage, userId, campuses, assignable: assignableAt, managePlaces } = await loadOrg(slug);
  const campusLabel = (id: string | null) => (id ? (campuses.find((c) => c.id === id)?.name ?? "A campus") : `Every ${words.site}`);

  const [{ data: members }, { data: invites }, prefsRes] = await Promise.all([
    supabase.from("memberships").select("id, role, user_id, campus_id, profiles(email, full_name)").eq("org_id", org.id).order("role"),
    canManage
      ? supabase.from("invitations").select("id, email, role, campus_id").eq("org_id", org.id).is("accepted_at", null).order("created_at")
      : Promise.resolve({ data: [] as { id: string; email: string; role: string; campus_id: string | null }[] }),
    supabase.from("alert_preferences").select("user_id, email_offline").eq("org_id", org.id),
  ]);
  // No row = the default: owners and admins get alert emails, others don't.
  const alertsReady = !prefsRes.error;
  const pref = new Map((prefsRes.data ?? []).map((p) => [p.user_id as string, p.email_offline as boolean]));
  const wantsEmail = (userIdOf: string, r: string) => pref.get(userIdOf) ?? (r === "owner" || r === "admin");
  const myChoice = role ? wantsEmail(userId, role) : false;
  const alertPeople = (members ?? [])
    .filter((m) => wantsEmail(m.user_id as string, m.role as string))
    .map((m) => {
      const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
      return p?.full_name ?? p?.email ?? "Someone";
    });
  // Owners (and staff helping) manage everyone; admins manage editors and contributors,
  // and a campus admin only the people at their campus.
  const assignable = [...new Set(managePlaces.flatMap((c) => assignableAt(c) as string[]))];
  const canChange = (campusId: string | null, r: string) => (assignableAt(campusId) as string[]).includes(r);

  return (
    <>
      <PageHeader title="Settings" subtitle={`${words.Org} details, people and roles.`} />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">{words.Org}</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Name</dt><dd>{org.name}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Time zone</dt><dd>{org.time_zone}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Your role</dt><dd className="capitalize">{role ?? "Vistrel staff"}</dd></div>
          </dl>
          <Link href={`/o/${slug}/brand`} className="mt-4 block text-sm font-medium text-cloud hover:underline">Brand kit: logo, colours and fonts</Link>
          <Link href="/account" className="mt-2 block text-sm font-medium text-cloud hover:underline">Your account: name and password</Link>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">People</h2>
          <ul className="divide-y divide-line text-sm">
            {(members ?? []).map((m) => {
              const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
              const editable = canManage && canChange((m.campus_id as string | null) ?? null, m.role);
              return (
                <li key={m.id} className="space-y-2 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {p?.full_name ?? p?.email}{m.user_id === userId ? " (you)" : ""}
                      {p?.full_name && <span className="block text-xs text-muted">{p.email}</span>}
                    </span>
                    {!editable && (
                      <span className="text-right capitalize text-muted">
                        {m.role}
                        {campuses.length > 0 && <span className="block text-xs normal-case">{campusLabel(m.campus_id as string | null)}</span>}
                      </span>
                    )}
                  </div>
                  {editable && (
                    <div className="flex flex-wrap items-center gap-3">
                      <form action={setTeammateRole} className="flex gap-2">
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <select name="role" defaultValue={m.role} className="min-h-9 rounded-lg border border-line bg-midnight px-2 text-sm capitalize">
                          {(assignableAt((m.campus_id as string | null) ?? null) as string[]).map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        {campuses.length > 0 && managePlaces.length > 1 && (
                          <select
                            name="campus_id"
                            defaultValue={(m.campus_id as string | null) ?? ""}
                            aria-label={words.Site}
                            className="min-h-9 rounded-lg border border-line bg-midnight px-2 text-sm"
                          >
                            {managePlaces.map((c) => <option key={c ?? "all"} value={c ?? ""}>{campusLabel(c)}</option>)}
                          </select>
                        )}
                        <Button variant="secondary" className="min-h-9">Save</Button>
                      </form>
                      <form action={removeTeammate}>
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <ConfirmButton message={`Remove ${p?.email ?? "this person"} from ${org.name}?`}>Remove</ConfirmButton>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
            {(invites ?? []).map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 py-3 text-muted">
                <span>{i.email} <span className="text-xs">(invited, {i.role}{campuses.length > 0 ? `, ${campusLabel(i.campus_id ?? null)}` : ""})</span></span>
                {canChange(i.campus_id ?? null, i.role) && (
                  <form action={cancelInvitation}>
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="id" value={i.id} />
                    <ConfirmButton message={`Cancel the invitation for ${i.email}?`}>Cancel</ConfirmButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {canManage && (
            <form action={inviteTeammate} className="mt-4 space-y-3 border-t border-line pt-4">
              <input type="hidden" name="slug" value={slug} />
              <Field label={`Invite your ${words.people}`} name="email" type="email" required placeholder="name@example.org" />
              <Select label="Role" name="role" defaultValue="editor">
                {assignable.map((r) => <option key={r} value={r}>{roleHelp[r]}</option>)}
              </Select>
              {campuses.length > 0 && managePlaces.length > 1 && (
                <Select label={words.Site} name="campus_id" defaultValue={managePlaces[0] ?? ""}>
                  {managePlaces.map((c) => (
                    <option key={c ?? "all"} value={c ?? ""}>{c ? `${campusLabel(c)} only` : `${campusLabel(null)} (works everywhere)`}</option>
                  ))}
                </Select>
              )}
              {campuses.length > 0 && managePlaces.length === 1 && <input type="hidden" name="campus_id" value={managePlaces[0] ?? ""} />}
              <Button className="w-full">Send invitation</Button>
            </form>
          )}
        </Card>
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Screen alerts</h2>
          <p className="text-sm text-muted">
            When a screen has been offline for 10 minutes, it shows on your home page, and the people below get an email. Another email says
            when it&apos;s back.
          </p>
          {!alertsReady ? (
            <p className="mt-3 text-sm text-muted">Turning on shortly (a database update is pending).</p>
          ) : (
            <>
              {role && (
                <form action={setAlertEmail} className="mt-4 flex flex-wrap items-center gap-3">
                  <input type="hidden" name="slug" value={slug} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="email_offline" defaultChecked={myChoice} className="h-4 w-4" />
                    Email me when a screen goes offline
                  </label>
                  <Button variant="secondary" className="min-h-9">Save</Button>
                </form>
              )}
              {canManage && (
                <p className="mt-3 text-xs text-muted">
                  {alertPeople.length > 0 ? `Getting emails: ${alertPeople.join(", ")}.` : "Nobody gets alert emails right now."} Owners and
                  admins get them unless they turn them off; anyone else can turn them on here.
                </p>
              )}
              {!emailConfigured() && (
                <p className="mt-3 text-xs text-amber-200">Alert emails start soon. Until then, offline screens show in the app only.</p>
              )}
            </>
          )}
        </Card>
      </div>
    </>
  );
}
