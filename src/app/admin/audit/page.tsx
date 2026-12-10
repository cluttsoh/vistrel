import { Card, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";

export default async function AuditPage() {
  const { supabase } = await requireStaff("platform_owner", "support", "read_only");
  const { data: rows } = await supabase
    .from("audit_log")
    .select("id, action, entity_type, entity_id, actor_is_staff, support_session_id, created_at, organizations(name), profiles(email)")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change across all organizations, newest first." />
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-widest text-muted">
            <tr><th className="p-3">When</th><th className="p-3">Organization</th><th className="p-3">Who</th><th className="p-3">What</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(rows ?? []).map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap p-3 text-muted">{new Date(r.created_at).toLocaleString("en-US")}</td>
                <td className="p-3">{(r.organizations as unknown as { name: string } | null)?.name ?? "Platform"}</td>
                <td className="p-3">
                  {(r.profiles as unknown as { email: string } | null)?.email ?? "System"}
                  {r.actor_is_staff && <span className="ml-2 rounded bg-amber-400/20 px-1.5 text-xs text-amber-200">staff{r.support_session_id ? ", assisting" : ""}</span>}
                </td>
                <td className="p-3">{r.action} {r.entity_type}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
