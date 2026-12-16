import Link from "next/link";
import { Button, Card, Notice, PageHeader, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { durationSince } from "@/lib/health/data";
import { emailConfigured, staffAlertEmails } from "@/lib/health/email";
import { createAdminClient } from "@/lib/supabase/admin";
import { setSimulateOffline } from "./actions";

type Org = { name: string; slug: string } | null;

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-widest text-muted">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

// Fleet health: every customer screen that's offline, recent outages, and
// whether alert emails can go out.
export default async function FleetHealth(props: PageProps<"/admin/health">) {
  const { supabase, staffRole } = await requireStaff();
  const { error, notice } = await props.searchParams;
  const live = process.env.VNNOX_MODE === "live";
  const canSimulate = !live && (staffRole === "platform_owner" || staffRole === "support");

  const [panelsRes, openRes, recentRes] = await Promise.all([
    supabase
      .from("panels")
      .select("id, friendly_name, serial_number, status, offline_since, health_checked_at, vendor, org_id, organizations(name, slug)")
      .not("org_id", "is", null)
      .order("offline_since", { ascending: true, nullsFirst: false }),
    supabase
      .from("panel_alerts")
      .select("id, panel_id, started_at, emailed_at, email_error")
      .is("resolved_at", null),
    supabase
      .from("panel_alerts")
      .select("id, panel_id, started_at, resolved_at, organizations(name), panels(friendly_name, serial_number)")
      .not("resolved_at", "is", null)
      .order("resolved_at", { ascending: false })
      .limit(15),
  ]);

  if (panelsRes.error) {
    return (
      <>
        <PageHeader title="Screen health" />
        <Notice tone="warn">Turns on once panel_health_and_power.sql has been pasted in the Supabase SQL Editor.</Notice>
      </>
    );
  }
  const panels = panelsRes.data ?? [];
  const open = new Map((openRes.data ?? []).map((a) => [a.panel_id as string, a]));
  const offline = panels.filter((p) => p.status === "offline");
  const online = panels.filter((p) => p.status === "online").length;
  const unknown = panels.filter((p) => p.status === "unknown").length;
  const lastCheck = panels.map((p) => p.health_checked_at as string | null).filter(Boolean).sort().at(-1) ?? null;

  let simulated = new Set<string>();
  if (canSimulate) {
    const { data } = await createAdminClient().from("panel_vnnox").select("panel_id").eq("simulate_offline", true);
    simulated = new Set((data ?? []).map((r) => r.panel_id as string));
  }
  const staffCopies = staffAlertEmails();

  return (
    <>
      <PageHeader title="Screen health" subtitle="Customer screens that are offline, and whether their churches are being told." />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Offline now" value={offline.length} sub={`${open.size} alert${open.size === 1 ? "" : "s"} open`} />
        <Tile label="Online" value={`${online} of ${panels.length}`} sub={unknown ? `${unknown} not connected yet` : undefined} />
        <Tile label="Last check" value={lastCheck ? `${durationSince(lastCheck)} ago` : "Never"} sub={live ? "VNNOX online status, every 5 min" : "Mock mode: simulated"} />
        <Tile
          label="Alert email"
          value={emailConfigured() ? "On" : "Off"}
          sub={emailConfigured() ? (staffCopies.length ? `Staff copied: ${staffCopies.length}` : "Staff not copied (STAFF_ALERT_EMAILS)") : "Set RESEND_API_KEY and ALERT_EMAIL_FROM in Netlify"}
        />
      </div>

      <h2 className="mt-8 mb-3 text-xl font-bold">Offline screens</h2>
      <Card className="p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-widest text-muted">
            <tr><th className="p-4">Screen</th><th className="p-4">Church</th><th className="p-4">Offline for</th><th className="p-4">Told them?</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {offline.map((p) => {
              const org = p.organizations as unknown as Org;
              const alert = open.get(p.id as string);
              return (
                <tr key={p.id}>
                  <td className="p-4">
                    <Link href={`/admin/panels/${p.id}`} className="font-medium hover:text-cyan">{p.friendly_name ?? p.serial_number}</Link>
                    <p className="font-mono text-xs text-muted">{p.serial_number}</p>
                  </td>
                  <td className="p-4">{org ? <Link href={`/admin/organizations/${p.org_id}`} className="hover:text-cyan">{org.name}</Link> : "?"}</td>
                  <td className="p-4">{p.offline_since ? durationSince(p.offline_since as string) : "?"}</td>
                  <td className="p-4 text-xs">
                    {!alert && <span className="text-muted">Not yet (alerts open after 10 min)</span>}
                    {alert?.emailed_at && <span className="text-emerald-300">Emailed</span>}
                    {alert && !alert.emailed_at && alert.email_error && <span className="text-amber-200">In app only: {alert.email_error}</span>}
                    {alert && !alert.emailed_at && !alert.email_error && <span className="text-muted">Sending…</span>}
                  </td>
                </tr>
              );
            })}
            {offline.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted">Every connected screen is online.</td></tr>}
          </tbody>
        </table>
      </Card>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Recent outages</h2>
          <ul className="divide-y divide-line text-sm">
            {(recentRes.data ?? []).map((a) => {
              const p = a.panels as unknown as { friendly_name: string | null; serial_number: string } | null;
              const o = a.organizations as unknown as { name: string } | null;
              return (
                <li key={a.id} className="py-2">
                  <span className="font-medium">{p?.friendly_name ?? p?.serial_number}</span> <span className="text-muted">at {o?.name}</span>
                  <p className="text-xs text-muted">
                    {new Date(a.started_at as string).toLocaleString("en-US")} for {durationSince(a.started_at as string, Date.parse(a.resolved_at as string))}
                  </p>
                </li>
              );
            })}
            {(recentRes.data ?? []).length === 0 && <li className="py-2 text-muted">No outages yet.</li>}
          </ul>
        </Card>

        {canSimulate && (
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Practice an outage</h2>
            <p className="mb-3 text-sm text-muted">
              Mock mode only. Make a screen report offline to see the banner, the alert and the emails, then bring it back.
            </p>
            <ul className="divide-y divide-line text-sm">
              {panels.filter((p) => p.vendor === "novastar").slice(0, 30).map((p) => {
                const org = p.organizations as unknown as Org;
                const on = simulated.has(p.id as string);
                return (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate">{p.friendly_name ?? p.serial_number}</span>
                      <span className="block truncate text-xs text-muted">{org?.name}</span>
                    </span>
                    <StatusDot status={p.status as "online"} />
                    <form action={setSimulateOffline}>
                      <input type="hidden" name="panel_id" value={p.id} />
                      <input type="hidden" name="offline" value={on ? "0" : "1"} />
                      <Button variant={on ? "secondary" : "ghost"} className="min-h-9">{on ? "Bring back online" : "Simulate offline"}</Button>
                    </form>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
