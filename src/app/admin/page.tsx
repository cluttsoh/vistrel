import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-widest text-muted">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

// Fleet overview. NovaStar API health tiles arrive with the live adapter.
export default async function FleetOverview() {
  const { supabase } = await requireStaff();
  const count = (q: PromiseLike<{ count: number | null }>) => q.then((r) => r.count ?? 0);

  const [orgs, active, panels, online, unassigned, queued, failed, offline] = await Promise.all([
    count(supabase.from("organizations").select("*", { count: "exact", head: true })),
    count(supabase.from("organizations").select("*", { count: "exact", head: true }).eq("status", "active")),
    count(supabase.from("panels").select("*", { count: "exact", head: true })),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).eq("status", "online")),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).is("org_id", null)),
    count(supabase.from("publish_jobs").select("id", { count: "exact", head: true }).eq("status", "queued")),
    count(supabase.from("publish_jobs").select("id", { count: "exact", head: true }).eq("status", "failed")),
    count(supabase.from("panels").select("*", { count: "exact", head: true }).eq("status", "offline").not("org_id", "is", null)),
  ]);

  return (
    <>
      <PageHeader title="Fleet overview" subtitle="Is the platform up, is NovaStar answering, are panels playing?" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Organizations" value={orgs} sub={`${active} active`} />
        <Tile label="Panels online" value={`${online} of ${panels}`} sub={`${unassigned} not yet assigned`} />
        <Tile label="Publish queue" value={queued} sub={`${failed} failed`} />
        <Tile label="NovaStar API" value={process.env.VNNOX_MODE === "live" ? "Live" : "Mock"} sub={process.env.VNNOX_APP_KEY ? "Keys set · go live after enterprise auth + a bound panel" : "Add VNNOX keys in Netlify env vars"} />
      </div>
      {offline > 0 && (
        <Link href="/admin/health" className="mt-4 block rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 hover:border-amber-300">
          {offline} customer screen{offline === 1 ? " is" : "s are"} offline. See screen health.
        </Link>
      )}
    </>
  );
}
