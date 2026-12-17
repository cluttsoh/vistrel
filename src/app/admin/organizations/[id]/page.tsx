import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, ButtonLink, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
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
  const people = members ?? [];
  const pending = invites ?? [];
  const screens = panels ?? [];
  const online = screens.filter((p) => p.status === "online").length;
  const sites = campuses ?? [];
  const hasOwner = people.some((m) => m.role === "owner");

  return (
    <>
      <PageHeader crumbs={[{ label: "Customers", href: "/admin/organizations" }]} title={org.name} subtitle={`${kindLabel(org.kind)} · ${org.time_zone.replace(/_/g, " ")} · ${org.plan} plan · /o/${org.slug}`} action={<StatusPill status={org.status} />} />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}

      {/* At a glance + main actions */}
      <div className="mb-6 grid grid-cols-3 gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <Stat label="People" value={people.length} note={pending.length ? `${pending.length} invited` : hasOwner ? "Owner set" : "No owner yet"} warn={!hasOwner} href="#people" />
        <Stat label="Screens" value={screens.length} note={screens.length ? `${online} online` : "None assigned"} warn={screens.length > 0 && online < screens.length} href="#screens" />
        <Stat label="Campuses" value={sites.length || 1} note={sites.length > 1 ? "Multisite" : "One location"} href="#campuses" />
        <div className="col-span-3 grid grid-cols-2 gap-2 lg:col-span-1 lg:flex lg:flex-col lg:justify-center lg:rounded-2xl lg:border lg:border-line lg:bg-midnight-2 lg:p-4 lg:shadow-[var(--shadow-card)]">
          <form action={viewAsOrganization}>
            <input type="hidden" name="id" value={org.id} />
            <input type="hidden" name="slug" value={org.slug} />
            <input type="hidden" name="mode" value="view" />
            <Button className="w-full whitespace-nowrap">View their portal</Button>
          </form>
          {canSupport && <ButtonLink href="#invite" variant="secondary" className="w-full whitespace-nowrap">Invite someone</ButtonLink>}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {/* People */}
          <Section id="people" title="People" count={people.length + pending.length}>
            <ul className="divide-y divide-line">
              {people.map((m) => {
                const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
                const name = p?.full_name ?? p?.email ?? "Unknown";
                return (
                  <li key={m.id} className="py-3">
                    <div className="flex items-center gap-3">
                      <Avatar text={name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{name}</p>
                        {p?.full_name && <p className="truncate text-xs text-muted">{p.email}</p>}
                      </div>
                      <RolePill role={m.role} />
                    </div>
                    {canSupport && (
                      <details className="group mt-2 pl-12">
                        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center text-xs font-medium text-cloud hover:underline">
                          Manage<span className="ml-1 transition group-open:rotate-90">›</span>
                        </summary>
                        <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl bg-midnight-3 p-3">
                          <form action={changeMemberRole} className="flex gap-2">
                            <input type="hidden" name="org_id" value={org.id} />
                            <input type="hidden" name="id" value={m.id} />
                            <select name="role" defaultValue={m.role} aria-label="Role" className="min-h-9 rounded-lg border border-line bg-midnight-2 px-2 text-sm capitalize text-snow">
                              {ORG_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                            <Button variant="secondary" className="min-h-9">Save role</Button>
                          </form>
                          {p?.email && <SignInLinkButton email={p.email} orgId={org.id} />}
                          <form action={removeMember} className="ml-auto">
                            <input type="hidden" name="org_id" value={org.id} />
                            <input type="hidden" name="id" value={m.id} />
                            <ConfirmButton message={`Remove ${p?.email} from ${org.name}?`}>Remove</ConfirmButton>
                          </form>
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
              {pending.map((i) => {
                const expired = isExpired(i.expires_at);
                return (
                  <li key={i.id} className="py-3">
                    <div className="flex items-center gap-3">
                      <Avatar text={i.email} muted />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-silver">{i.email}</p>
                        <p className={`text-xs ${expired ? "text-warn" : "text-muted"}`}>{expired ? "Invitation expired" : "Invited, hasn't joined yet"}</p>
                      </div>
                      <RolePill role={i.role} />
                    </div>
                    {canSupport && (
                      <div className="mt-2 flex flex-wrap items-center gap-3 pl-12">
                        <form action={resendInvitation}>
                          <input type="hidden" name="org_id" value={org.id} />
                          <input type="hidden" name="id" value={i.id} />
                          <button className="min-h-8 text-xs font-medium text-cloud hover:underline">{expired ? "Renew and resend" : "Resend"}</button>
                        </form>
                        <SignInLinkButton email={i.email} orgId={org.id} />
                        <form action={revokeInvitation}>
                          <input type="hidden" name="org_id" value={org.id} />
                          <input type="hidden" name="id" value={i.id} />
                          <ConfirmButton message={`Cancel the invitation for ${i.email}?`}>Cancel invitation</ConfirmButton>
                        </form>
                      </div>
                    )}
                  </li>
                );
              })}
              {people.length + pending.length === 0 && <li className="py-3 text-sm text-muted">Nobody yet. Invite the church&apos;s owner first.</li>}
            </ul>
            {canSupport && (
              <details id="invite" className="group mt-3 rounded-xl border border-line" open={people.length + pending.length === 0}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cloud">
                  + Invite someone
                  <span className="text-muted transition group-open:rotate-90">›</span>
                </summary>
                <form action={inviteMember} className="grid gap-3 border-t border-line p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                  <input type="hidden" name="org_id" value={org.id} />
                  <Field label="Email" name="email" type="email" required placeholder="pastor@church.org" />
                  <Select label="Role" name="role" defaultValue={hasOwner ? "editor" : "owner"}>
                    {ORG_ROLES.map((r) => <option key={r} value={r}>{roleHelp[r]}</option>)}
                  </Select>
                  <Button className="whitespace-nowrap">Send invitation</Button>
                  <p className="text-xs text-muted sm:col-span-3">If the email doesn&apos;t arrive, use &quot;Sign-in link&quot; and send it yourself.</p>
                </form>
              </details>
            )}
          </Section>

          {/* Screens */}
          <Section id="screens" title="Screens" count={screens.length}>
            <ul className="divide-y divide-line">
              {screens.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/panels/${p.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-cloud">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.friendly_name ?? p.serial_number}</span>
                      <span className="block font-mono text-xs text-muted">
                        {p.serial_number}{p.width_px ? ` · ${p.width_px}×${p.height_px}` : " · size not set"}
                      </span>
                    </span>
                    <StatusDot status={p.status as "online"} />
                  </Link>
                </li>
              ))}
              {screens.length === 0 && <li className="py-3 text-sm text-muted">No screens yet.</li>}
            </ul>
            {canPanels && (unassigned ?? []).length > 0 && (
              <details className="group mt-3 rounded-xl border border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cloud">
                  + Add a screen from the registry
                  <span className="text-muted transition group-open:rotate-90">›</span>
                </summary>
                <form action={assignPanel} className="grid gap-3 border-t border-line p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                  <input type="hidden" name="org_id" value={org.id} />
                  <input type="hidden" name="back" value={page} />
                  <Select label="Serial number" name="panel_id" required defaultValue="">
                    <option value="" disabled>Pick an unassigned panel</option>
                    {(unassigned ?? []).map((p) => <option key={p.id} value={p.id}>{p.serial_number}{p.model ? ` · ${p.model}` : ""}</option>)}
                  </Select>
                  <Field label="Name it" name="friendly_name" placeholder="Lobby left" />
                  <Button variant="secondary" className="whitespace-nowrap">Assign</Button>
                </form>
              </details>
            )}
            {canPanels && (
              <p className="mt-3 text-xs text-muted">
                New serial numbers go in the <Link href="/admin/panels" className="text-cloud hover:underline">panel registry</Link> first.
              </p>
            )}
          </Section>

        </div>

        <div className="space-y-5">
          {/* Support */}
          <Section title="Support">
            <p className="text-sm text-muted">See exactly what they see, or step in to fix something for them.</p>
            {canSupport && (
              <details className="group mt-3 rounded-xl border border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cloud">
                  Help make changes
                  <span className="text-muted transition group-open:rotate-90">›</span>
                </summary>
                <form action={viewAsOrganization} className="space-y-3 border-t border-line p-4">
                  <input type="hidden" name="id" value={org.id} />
                  <input type="hidden" name="slug" value={org.slug} />
                  <input type="hidden" name="mode" value="assist" />
                  <Field label="Reason" name="reason" required placeholder="Ticket 42: fix Sunday playlist" />
                  <Button className="w-full">Start a 2-hour session (audited)</Button>
                </form>
              </details>
            )}
            {session && (
              <form action={endSupport} className="mt-3">
                <input type="hidden" name="id" value={org.id} />
                <Button variant="secondary" className="w-full">End my {session.mode} session</Button>
              </form>
            )}
          </Section>

          {/* Campuses */}
          <Section id="campuses" title="Campuses" count={sites.length || undefined}>
            <ul className="divide-y divide-line text-sm">
              {sites.map((c) =>
                canSupport ? (
                  <li key={c.id} className="py-2">
                    <form action={renameCampus} className="flex gap-2">
                      <input type="hidden" name="org_id" value={org.id} />
                      <input type="hidden" name="id" value={c.id} />
                      <input name="name" defaultValue={c.name} aria-label="Campus name" className="min-h-9 min-w-0 flex-1 rounded-lg border border-line bg-midnight-2 px-2 text-snow" />
                      <Button variant="secondary" className="min-h-9">Rename</Button>
                    </form>
                  </li>
                ) : (
                  <li key={c.id} className="py-2">{c.name}</li>
                ),
              )}
              {sites.length === 0 && <li className="py-1 text-muted">One location. Add campuses only for multisite churches.</li>}
            </ul>
            {canSupport && (
              <details className="group mt-3 rounded-xl border border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cloud">
                  + Add a campus
                  <span className="text-muted transition group-open:rotate-90">›</span>
                </summary>
                <form action={addCampus} className="space-y-3 border-t border-line p-4">
                  <input type="hidden" name="org_id" value={org.id} />
                  <Field label="Name" name="name" required placeholder="North campus" />
                  <Field label="Address" name="address" />
                  <Field label="Time zone (if different)" name="time_zone" placeholder={org.time_zone} />
                  <Button variant="secondary" className="w-full">Add campus</Button>
                </form>
              </details>
            )}
          </Section>

          {/* Settings */}
          <Section title="Settings">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Name</dt><dd className="truncate">{org.name}</dd>
              <dt className="text-muted">Web address</dt><dd className="truncate font-mono text-xs leading-5">/o/{org.slug}</dd>
              <dt className="text-muted">Kind</dt><dd>{kindLabel(org.kind)}</dd>
              <dt className="text-muted">Plan</dt><dd className="capitalize">{org.plan}</dd>
              <dt className="text-muted">Time zone</dt><dd>{org.time_zone.replace(/_/g, " ")}</dd>
              <dt className="text-muted">Customer since</dt><dd>{new Date(org.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</dd>
            </dl>
            {canSupport && (
              <details className="group mt-4 rounded-xl border border-line">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cloud">
                  Edit settings
                  <span className="text-muted transition group-open:rotate-90">›</span>
                </summary>
                <form action={updateOrganization} className="space-y-3 border-t border-line p-4">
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
                  <Button className="w-full">Save settings</Button>
                </form>
              </details>
            )}
          </Section>

          {/* Danger zone */}
          {canSupport && (
            <details className="group rounded-2xl border border-danger/30 bg-midnight-2 shadow-[var(--shadow-card)]">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-5">
                <span>
                  <span className="block text-base font-semibold text-danger-ink">Account status</span>
                  <span className="block text-xs text-muted">Suspend, reactivate or disconnect</span>
                </span>
                <span className="text-muted transition group-open:rotate-90">›</span>
              </summary>
              <div className="border-t border-danger/20 p-5">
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
                  <p className="text-xs text-muted">Suspended: people can&apos;t sign in, screens keep playing. Disconnect releases the screens.</p>
                </form>
              </div>
            </details>
          )}
        </div>
      </div>

      {/* Activity */}
      <div className="mt-5">
        <Section title="Recent activity">
          <ul className="grid gap-x-8 text-sm md:grid-cols-2">
            {(audit ?? []).slice(0, 10).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 border-b border-line py-2.5">
                <span className="min-w-0 truncate">
                  {actionWord(a.action)} {a.entity_type.replace(/_/g, " ")}
                  {a.actor_is_staff && <span className="ml-2 rounded-full bg-cloud/10 px-2 py-0.5 text-[11px] font-medium text-link">Vistrel staff</span>}
                </span>
                <span className="shrink-0 text-xs text-muted">{new Date(a.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              </li>
            ))}
            {(audit ?? []).length === 0 && <li className="py-2.5 text-muted">Nothing yet.</li>}
          </ul>
          <Link href="/admin/audit" className="mt-3 inline-block text-sm font-medium text-cloud hover:underline">Full audit log</Link>
        </Section>
      </div>
    </>
  );
}

function actionWord(action: string) {
  return ({ insert: "Added", update: "Changed", delete: "Removed" } as Record<string, string>)[action] ?? action.charAt(0).toUpperCase() + action.slice(1);
}

function kindLabel(kind: string) {
  return ({ church: "Church", school: "School", business: "Business" } as Record<string, string>)[kind] ?? "Other";
}

function Section({ id, title, count, children }: { id?: string; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-2xl border border-line bg-midnight-2 p-5 shadow-[var(--shadow-card)]">
      <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
        {title}
        {count !== undefined && <span className="rounded-full bg-midnight-3 px-2 py-0.5 text-xs font-medium text-muted">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value, note, warn, href }: { label: string; value: number; note: string; warn?: boolean; href: string }) {
  return (
    <a href={href} className="block min-w-0 rounded-2xl border border-line bg-midnight-2 p-3 shadow-[var(--shadow-card)] hover:border-cloud/50 sm:p-4">
      <p className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-muted sm:text-xs">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
      <p className={`text-xs ${warn ? "text-warn" : "text-muted"}`}>{note}</p>
    </a>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "active" ? "bg-ok/10 text-ok" : status === "suspended" ? "bg-warn/10 text-warn" : "bg-danger-soft text-danger-ink";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold capitalize ${tone}`}><span className="h-2 w-2 rounded-full bg-current" />{status}</span>;
}

function RolePill({ role }: { role: string }) {
  const tone = role === "owner" ? "bg-cloud/10 text-link" : "bg-midnight-3 text-silver";
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${tone}`}>{role}</span>;
}

function Avatar({ text, muted }: { text: string; muted?: boolean }) {
  const letters = text.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  return (
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold ${muted ? "border border-dashed border-line text-muted" : "bg-cloud/10 text-link"}`}>
      {letters}
    </span>
  );
}
