import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { ORG_ROLES } from "@/lib/admin/accounts";
import { assignPanel, endSupport, setOrganizationStatus, viewAsOrganization } from "../../actions";
import {
  addCampus,
  changeMemberRole,
  inviteMember,
  removeMember,
  renameCampus,
  resendInvitation,
  revokeInvitation,
  updateOrganization,
} from "../../setup-actions";
import { SignInLinkButton } from "../../sign-in-link";

const roleHelp: Record<string, string> = {
  owner: "Owner: everything, including people and billing",
  admin: "Admin: screens, schedules and editors",
  editor: "Editor: make and schedule graphics",
  contributor: "Contributor: upload and suggest",
};

function isExpired(iso: string) {
  return new Date(iso).getTime() < Date.now();
}

export default async function OrganizationDetail(props: PageProps<"/admin/organizations/[id]">) {
  const { id } = await props.params;
  const { error, notice } = await props.searchParams;
  const { supabase, staffRole, userId } = await requireStaff();

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, kind, status, status_reason, plan, time_zone, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!org) notFound();

  const [{ data: members }, { data: invites }, { data: panels }, { data: unassigned }, { data: campuses }, { data: audit }, { data: session }] =
    await Promise.all([
      supabase.from("memberships").select("id, role, profiles(email, full_name)").eq("org_id", id).order("role"),
      supabase.from("invitations").select("id, email, role, accepted_at, expires_at").eq("org_id", id).is("accepted_at", null).order("created_at"),
      supabase.from("panels").select("id, friendly_name, serial_number, status, width_px, height_px").eq("org_id", id).order("created_at"),
      supabase.from("panels").select("id, serial_number, model").is("org_id", null).order("created_at", { ascending: false }).limit(200),
      supabase.from("campuses").select("id, name, address, time_zone").eq("org_id", id).order("name"),
      supabase.from("audit_log").select("id, action, entity_type, actor_is_staff, created_at").eq("org_id", id).order("created_at", { ascending: false }).limit(15),
      supabase.from("support_sessions").select("id, mode").eq("org_id", id).eq("staff_user_id", userId).is("ended_at", null).maybeSingle(),
    ]);

  const canSupport = staffRole === "platform_owner" || staffRole === "support";
  const canPanels = staffRole !== "read_only";
  const page = `/admin/organizations/${org.id}`;

  return (
    <>
      <PageHeader crumbs={[{ label: "Customers", href: "/admin/organizations" }]} title={org.name} subtitle={`${org.kind} · ${org.time_zone} · plan ${org.plan} · /o/${org.slug}`} action={<StatusDot status={org.status as "active"} />} />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">People</h2>
          <ul className="divide-y divide-line text-sm">
            {(members ?? []).map((m) => {
              const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
              return (
                <li key={m.id} className="space-y-2 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {p?.full_name ?? p?.email}
                      {p?.full_name && <span className="block text-xs text-muted">{p.email}</span>}
                    </span>
                    {!canSupport && <span className="capitalize text-muted">{m.role}</span>}
                  </div>
                  {canSupport && (
                    <div className="flex flex-wrap items-center gap-3">
                      <form action={changeMemberRole} className="flex gap-2">
                        <input type="hidden" name="org_id" value={org.id} />
                        <input type="hidden" name="id" value={m.id} />
                        <select name="role" defaultValue={m.role} className="min-h-9 rounded-lg border border-line bg-midnight px-2 text-sm capitalize">
                          {ORG_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <Button variant="secondary" className="min-h-9">Save</Button>
                      </form>
                      <form action={removeMember}>
                        <input type="hidden" name="org_id" value={org.id} />
                        <input type="hidden" name="id" value={m.id} />
                        <ConfirmButton message={`Remove ${p?.email} from ${org.name}?`}>Remove</ConfirmButton>
                      </form>
                      {p?.email && <SignInLinkButton email={p.email} orgId={org.id} />}
                    </div>
                  )}
                </li>
              );
            })}
            {(invites ?? []).map((i) => {
              const expired = isExpired(i.expires_at);
              return (
                <li key={i.id} className="space-y-2 py-3">
                  <div className="flex items-center justify-between gap-2 text-muted">
                    <span>{i.email} <span className="text-xs">({expired ? "invitation expired" : "invited"})</span></span>
                    <span className="capitalize">{i.role}</span>
                  </div>
                  {canSupport && (
                    <div className="flex flex-wrap items-center gap-3">
                      <form action={resendInvitation}>
                        <input type="hidden" name="org_id" value={org.id} />
                        <input type="hidden" name="id" value={i.id} />
                        <button className="min-h-9 text-xs font-medium text-cloud hover:underline">{expired ? "Renew and resend" : "Resend"}</button>
                      </form>
                      <form action={revokeInvitation}>
                        <input type="hidden" name="org_id" value={org.id} />
                        <input type="hidden" name="id" value={i.id} />
                        <ConfirmButton message={`Cancel the invitation for ${i.email}?`}>Cancel invitation</ConfirmButton>
                      </form>
                      <SignInLinkButton email={i.email} orgId={org.id} />
                    </div>
                  )}
                </li>
              );
            })}
            {(members ?? []).length + (invites ?? []).length === 0 && <li className="py-2 text-muted">Nobody yet.</li>}
          </ul>
          {canSupport && (
            <form action={inviteMember} className="mt-4 space-y-3 border-t border-line pt-4">
              <input type="hidden" name="org_id" value={org.id} />
              <Field label="Invite someone" name="email" type="email" required placeholder="pastor@church.org" />
              <Select label="Role" name="role" defaultValue={(members ?? []).some((m) => m.role === "owner") ? "editor" : "owner"}>
                {ORG_ROLES.map((r) => <option key={r} value={r}>{roleHelp[r]}</option>)}
              </Select>
              <Button className="w-full">Send invitation</Button>
              <p className="text-xs text-muted">If the email doesn&apos;t arrive, use &quot;Sign-in link&quot; next to their name and send it yourself.</p>
            </form>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Panels</h2>
          <ul className="divide-y divide-line text-sm">
            {(panels ?? []).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <Link href={`/admin/panels/${p.id}`} className="hover:text-cyan">
                  {p.friendly_name ?? p.serial_number}
                  <span className="block font-mono text-xs text-muted">
                    {p.serial_number}{p.width_px ? ` · ${p.width_px}×${p.height_px}` : " · size not set"}
                  </span>
                </Link>
                <StatusDot status={p.status as "online"} />
              </li>
            ))}
            {(panels ?? []).length === 0 && <li className="py-2 text-muted">No panels yet.</li>}
          </ul>
          {canPanels && (unassigned ?? []).length > 0 && (
            <form action={assignPanel} className="mt-4 space-y-3 border-t border-line pt-4">
              <input type="hidden" name="org_id" value={org.id} />
              <input type="hidden" name="back" value={page} />
              <Select label="Add a panel from the registry" name="panel_id" required defaultValue="">
                <option value="" disabled>Pick an unassigned serial number</option>
                {(unassigned ?? []).map((p) => <option key={p.id} value={p.id}>{p.serial_number}{p.model ? ` · ${p.model}` : ""}</option>)}
              </Select>
              <Field label="Name it" name="friendly_name" placeholder="Lobby left" />
              <Button variant="secondary" className="w-full">Assign to {org.name}</Button>
            </form>
          )}
          {canPanels && (
            <p className="mt-3 text-xs text-muted">
              New serial numbers go in the <Link href="/admin/panels" className="text-cloud hover:underline">panel registry</Link> first.
            </p>
          )}
        </Card>

        {canSupport && (
          <Card>
            <h2 className="mb-3 text-lg font-semibold">Details</h2>
            <form action={updateOrganization} className="space-y-3">
              <input type="hidden" name="id" value={org.id} />
              <Field label="Name" name="name" required defaultValue={org.name} />
              <Field label="Web address" name="slug" required defaultValue={org.slug} hint="Changing it breaks bookmarks people already have." />
              <div className="grid grid-cols-2 gap-3">
                <Select label="Kind" name="kind" defaultValue={org.kind}>
                  <option value="church">Church</option>
                  <option value="school">School</option>
                  <option value="business">Business</option>
                  <option value="other">Other</option>
                </Select>
                <Field label="Plan" name="plan" defaultValue={org.plan} />
              </div>
              <Field label="Time zone" name="time_zone" required defaultValue={org.time_zone} hint="Like America/Chicago. Schedules follow it." />
              <Button variant="secondary" className="w-full">Save details</Button>
            </form>
          </Card>
        )}

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Campuses</h2>
          <ul className="divide-y divide-line text-sm">
            {(campuses ?? []).map((c) =>
              canSupport ? (
                <li key={c.id} className="py-2">
                  <form action={renameCampus} className="flex gap-2">
                    <input type="hidden" name="org_id" value={org.id} />
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" defaultValue={c.name} className="min-h-9 flex-1 rounded-lg border border-line bg-midnight px-2" />
                    <Button variant="secondary" className="min-h-9">Rename</Button>
                  </form>
                </li>
              ) : (
                <li key={c.id} className="py-2">{c.name}</li>
              ),
            )}
            {(campuses ?? []).length === 0 && <li className="py-2 text-muted">One location. Add campuses only for multisite churches.</li>}
          </ul>
          {canSupport && (
            <form action={addCampus} className="mt-4 space-y-3 border-t border-line pt-4">
              <input type="hidden" name="org_id" value={org.id} />
              <Field label="Add a campus" name="name" required placeholder="North campus" />
              <Field label="Address" name="address" />
              <Field label="Time zone (if different)" name="time_zone" placeholder={org.time_zone} />
              <Button variant="secondary" className="w-full">Add campus</Button>
            </form>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">See their portal</h2>
          <form action={viewAsOrganization} className="space-y-3">
            <input type="hidden" name="id" value={org.id} />
            <input type="hidden" name="slug" value={org.slug} />
            <input type="hidden" name="mode" value="view" />
            <Button variant="secondary" className="w-full">View as {org.name} (read-only)</Button>
          </form>
          {canSupport && (
            <form action={viewAsOrganization} className="mt-4 space-y-3 border-t border-line pt-4">
              <input type="hidden" name="id" value={org.id} />
              <input type="hidden" name="slug" value={org.slug} />
              <input type="hidden" name="mode" value="assist" />
              <Field label="Reason for making changes" name="reason" required placeholder="Ticket 42: fix Sunday playlist" />
              <Button className="w-full">Help make changes (2 hours, audited)</Button>
            </form>
          )}
          {session && (
            <form action={endSupport} className="mt-3">
              <input type="hidden" name="id" value={org.id} />
              <Button variant="ghost">End my {session.mode} session</Button>
            </form>
          )}
        </Card>

        {canSupport && (
          <Card>
            <h2 className="mb-3 text-lg font-semibold">Account status</h2>
            {org.status_reason && <p className="mb-3 text-sm text-muted">Last change: {org.status_reason}</p>}
            <form action={setOrganizationStatus} className="space-y-3">
              <input type="hidden" name="id" value={org.id} />
              <Field label="Reason" name="reason" required />
              <div className="flex flex-wrap gap-2">
                {org.status !== "active" && <Button name="status" value="active" variant="secondary">Reactivate</Button>}
                {org.status === "active" && <Button name="status" value="suspended" variant="secondary">Suspend</Button>}
                {staffRole === "platform_owner" && org.status !== "disconnected" && (
                  <Button name="status" value="disconnected" variant="danger">Disconnect</Button>
                )}
              </div>
              <p className="text-xs text-muted">Suspended: users can&apos;t sign in to it, panels keep playing. Disconnect releases the panels.</p>
            </form>
          </Card>
        )}

        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-semibold">Recent activity</h2>
          <ul className="divide-y divide-line text-sm">
            {(audit ?? []).map((a) => (
              <li key={a.id} className="flex justify-between gap-4 py-2">
                <span>{a.action} {a.entity_type}{a.actor_is_staff ? " · by Vistrel staff" : ""}</span>
                <span className="text-muted">{new Date(a.created_at).toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
