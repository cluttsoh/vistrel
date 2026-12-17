import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";

function Tile({
  label,
  state,
  tone,
  value,
  suffix,
  sub,
  bar,
}: {
  label: string;
  state: string;
  tone: "ok" | "warn" | "off";
  value: string | number;
  suffix?: string;
  sub: ReactNode;
  bar?: ReactNode;
}) {
  const tones = { ok: "text-ok", warn: "text-warn", off: "text-muted" };
  return (
    <div className="rounded-2xl border border-line bg-midnight-2 px-5 py-4 shadow-[var(--shadow-card)]">
      <div className="flex justify-between gap-3 text-[13px] font-semibold text-silver">
        {label}
        <span className={tones[tone]}>{state}</span>
      </div>
      <p className="mt-2.5 font-display text-[32px] font-bold tracking-[-0.02em]">
        {value}
        {suffix && <span className="ml-1.5 text-lg font-medium text-muted">{suffix}</span>}
      </p>
      {bar}
      <div className="mt-1.5 text-[13px] text-muted">{sub}</div>
    </div>
  );
}

function Meter({ value, of }: { value: number; of: number }) {
  const pct = of > 0 ? Math.round((value / of) * 100) : 0;
  return (
    <div className="mt-2 h-1.5 rounded-full bg-line" aria-hidden="true">
      <div className="h-1.5 rounded-full bg-gradient-to-r from-cyan to-cloud" style={{ width: `${pct}%` }} />
    </div>
  );
}

const verbs: Record<string, string> = { insert: "added", update: "changed", delete: "removed" };
/** "insert media" -> "added media"; "organization.demo" -> "organization demo". */
function describe(action: string, entity: string) {
  const verb = verbs[action];
  const thing = entity.replaceAll("_", " ");
  return verb ? `${verb} ${thing}` : action.replaceAll("_", " ").replaceAll(".", " ");
}

function ago(iso: string | null) {
  if (!iso) return "";
  const min = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

// Fleet overview: is the platform up, is NovaStar answering, are panels playing?
export default async function FleetOverview() {
  const { supabase } = await requireStaff();
  const count = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count ?? 0);

  const [orgs, active, panels, online, unassigned, queued, failed, offline, { data: kinds }, { data: offlineRows }, { data: recent }] = await Promise.all([
    count(supabase.from("organizations").select("*", { count: "exact", head: true })),
    count(supabase.from("organizations").select("*", { count: "exact", head: true }).eq("status", "active")),
    count(supabase.from("panels").select("*", { count: "exact", head: true })),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).eq("status", "online")),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).is("org_id", null)),
    count(supabase.from("publish_jobs").select("id", { count: "exact", head: true }).eq("status", "queued")),
    count(supabase.from("publish_jobs").select("id", { count: "exact", head: true }).eq("status", "failed")),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).eq("status", "offline").not("org_id", "is", null)),
    supabase.from("organizations").select("kind"),
    supabase
      .from("panels")
      .select("id, friendly_name, serial_number, offline_since, organizations(name)")
      .eq("status", "offline")
      .not("org_id", "is", null)
      .order("offline_since", { ascending: true })
      .limit(6),
    supabase
      .from("audit_log")
      .select("id, action, entity_type, created_at, organizations(name), profiles(email)")
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const byKind = { church: 0, school: 0, business: 0, other: 0 } as Record<string, number>;
  for (const k of kinds ?? []) byKind[(k.kind as string) ?? "other"] = (byKind[(k.kind as string) ?? "other"] ?? 0) + 1;
  const live = process.env.VNNOX_MODE === "live";
  const assigned = panels - unassigned;

  return (
    <>
      <PageHeader title="Fleet overview" subtitle="Is the platform up, is NovaStar answering, are panels playing?" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Panels"
          state={offline > 0 ? `${offline} offline` : "All online"}
          tone={offline > 0 ? "warn" : "ok"}
          value={online}
          suffix={`of ${assigned}`}
          bar={<Meter value={online} of={assigned} />}
          sub={`Online now. ${unassigned} in the registry, not yet assigned.`}
        />
        <Tile
          label="Customers"
          state={active === orgs ? "All active" : `${orgs - active} paused`}
          tone={active === orgs ? "ok" : "warn"}
          value={orgs}
          suffix="accounts"
          bar={
            <div className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
              <span className="bg-cloud" style={{ flex: byKind.church || 0 }} />
              <span className="bg-cyan" style={{ flex: byKind.school || 0 }} />
              <span className="bg-violet" style={{ flex: (byKind.business || 0) + (byKind.other || 0) }} />
            </div>
          }
          sub={
            <span className="flex flex-wrap gap-x-3">
              <span><b className="text-link">{byKind.church}</b> churches</span>
              <span><b className="text-cyan">{byKind.school}</b> schools</span>
              <span><b className="text-violet-ink">{byKind.business + byKind.other}</b> businesses</span>
            </span>
          }
        />
        <Tile
          label="Publish queue"
          state={failed > 0 ? `${failed} failed` : "Clear"}
          tone={failed > 0 ? "warn" : "ok"}
          value={queued}
          suffix="waiting"
          sub="Updates on their way to panels."
        />
        <Tile
          label="NovaStar API"
          state={live ? "Live" : "Practice mode"}
          tone={live ? "ok" : "off"}
          value={live ? "Live" : "Mock"}
          sub={process.env.VNNOX_APP_KEY ? "Keys set and NovaStar approved. Go live once a real panel is linked." : "Add the VNNOX keys in Netlify settings."}
        />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <section className="rounded-2xl border border-line bg-midnight-2 shadow-[var(--shadow-card)] p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold">Needs attention</h2>
            <Link href="/admin/health" className="text-xs font-semibold text-link hover:text-snow">Screen health →</Link>
          </div>
          {(offlineRows ?? []).length === 0 ? (
            <p className="mt-6 flex items-center gap-2 text-sm text-muted">
              <span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />
              Every customer screen is online.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {(offlineRows ?? []).map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/panels/${p.id}`} className="flex items-center gap-3 py-3 hover:text-snow">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{(p.friendly_name as string | null) ?? p.serial_number}</span>
                      <span className="block truncate text-xs text-muted">{(p.organizations as unknown as { name: string } | null)?.name ?? "Unassigned"}</span>
                    </span>
                    <span className="text-xs font-semibold text-warn">Off {ago(p.offline_since as string | null)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {failed > 0 && (
            <p className="mt-3 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
              {failed} update{failed === 1 ? "" : "s"} failed to reach panels.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-line bg-midnight-2 p-5 shadow-[var(--shadow-card)]">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold">Recent activity</h2>
            <Link href="/admin/audit" className="text-xs font-semibold text-link hover:text-snow">Audit log →</Link>
          </div>
          {(recent ?? []).length === 0 ? (
            <p className="mt-6 text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="mt-4 space-y-3.5">
              {(recent ?? []).map((r) => {
                const who = (r.profiles as unknown as { email: string } | null)?.email ?? "System";
                return (
                  <li key={r.id} className="flex gap-3 text-[13px]">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-midnight-3 text-[10px] font-bold uppercase text-link">
                      {who.slice(0, 2)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">
                        <b className="font-semibold">{(r.organizations as unknown as { name: string } | null)?.name ?? "Platform"}</b>{" "}
                        <span className="text-silver">{describe(String(r.action), String(r.entity_type ?? ""))}</span>
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {who} · {new Date(r.created_at as string).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
