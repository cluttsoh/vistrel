import { notFound } from "next/navigation";
import { Button, Card, Field, Notice, PageHeader, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { endSupport, setOrganizationStatus, viewAsOrganization } from "../../actions";

export default async function OrganizationDetail(props: PageProps<"/admin/organizations/[id]">) {
  const { id } = await props.params;
  const { error } = await props.searchParams;
  const { supabase, staffRole, userId } = await requireStaff();

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, slug, kind, status, status_reason, plan, time_zone, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!org) notFound();

  const [{ data: members }, { data: invites }, { data: panels }, { data: audit }, { data: session }] = await Promise.all([
    supabase.from("memberships").select("id, role, profiles(email, full_name)").eq("org_id", id),
    supabase.from("invitations").select("id, email, role, accepted_at, expires_at").eq("org_id", id).is("accepted_at", null),
    supabase.from("panels").select("id, friendly_name, serial_number, status").eq("org_id", id),
    supabase.from("audit_log").select("id, action, entity_type, actor_is_staff, created_at").eq("org_id", id).order("created_at", { ascending: false }).limit(15),
    supabase.from("support_sessions").select("id, mode").eq("org_id", id).eq("staff_user_id", userId).is("ended_at", null).maybeSingle(),
  ]);

  const canSupport = staffRole === "platform_owner" || staffRole === "support";

  return (
    <>
      <PageHeader title={org.name} subtitle={`${org.kind} · ${org.time_zone} · plan ${org.plan}`} action={<StatusDot status={org.status as "active"} />} />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-2">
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

        <Card>
          <h2 className="mb-3 text-lg font-semibold">People</h2>
          <ul className="divide-y divide-line text-sm">
            {(members ?? []).map((m) => {
              const p = m.profiles as unknown as { email: string; full_name: string | null } | null;
              return <li key={m.id} className="flex justify-between py-2"><span>{p?.full_name ?? p?.email}</span><span className="capitalize text-muted">{m.role}</span></li>;
            })}
            {(invites ?? []).map((i) => (
              <li key={i.id} className="flex justify-between py-2 text-muted"><span>{i.email} (invited)</span><span className="capitalize">{i.role}</span></li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Panels</h2>
          <ul className="divide-y divide-line text-sm">
            {(panels ?? []).map((p) => (
              <li key={p.id} className="flex justify-between py-2"><span>{p.friendly_name ?? p.serial_number}</span><StatusDot status={p.status as "online"} /></li>
            ))}
            {(panels ?? []).length === 0 && <li className="py-2 text-muted">None assigned. Use the panel registry.</li>}
          </ul>
        </Card>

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
