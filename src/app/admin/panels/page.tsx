import { Button, Card, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { assignPanel, registerPanels } from "../actions";

export default async function PanelRegistry(props: PageProps<"/admin/panels">) {
  const { supabase, staffRole } = await requireStaff();
  const { error } = await props.searchParams;

  const [{ data: panels }, { data: orgs }] = await Promise.all([
    supabase.from("panels").select("id, serial_number, friendly_name, model, status, org_id, organizations(name)").order("created_at", { ascending: false }),
    supabase.from("organizations").select("id, name").eq("status", "active").order("name"),
  ]);
  const canEdit = staffRole !== "read_only";

  return (
    <>
      <PageHeader title="Panel registry" subtitle="Register players by serial number before they ship, then assign them." />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-widest text-muted">
              <tr><th className="p-4">Serial</th><th className="p-4">Assigned to</th><th className="p-4">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(panels ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="p-4">
                    <p className="font-mono">{p.serial_number}</p>
                    <p className="text-xs text-muted">{p.friendly_name ?? "Unnamed"}{p.model ? ` · ${p.model}` : ""}</p>
                  </td>
                  <td className="p-4">
                    {canEdit ? (
                      <form action={assignPanel} className="flex gap-2">
                        <input type="hidden" name="panel_id" value={p.id} />
                        <select name="org_id" defaultValue={p.org_id ?? ""} className="min-h-10 rounded-lg border border-line bg-midnight px-2">
                          <option value="">Unassigned</option>
                          {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </select>
                        <Button variant="secondary" className="min-h-10">Save</Button>
                      </form>
                    ) : (
                      (p.organizations as unknown as { name: string } | null)?.name ?? "Unassigned"
                    )}
                  </td>
                  <td className="p-4"><StatusDot status={p.status as "online"} /></td>
                </tr>
              ))}
              {(panels ?? []).length === 0 && <tr><td colSpan={3} className="p-6 text-center text-muted">No panels registered yet.</td></tr>}
            </tbody>
          </table>
        </Card>

        {canEdit && (
          <Card>
            <h2 className="mb-4 text-lg font-semibold">Register panels</h2>
            <form action={registerPanels} className="space-y-4">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-silver">Serial numbers</span>
                <textarea name="serials" required rows={4} placeholder="One per line, up to 100"
                  className="w-full rounded-lg border border-line bg-midnight p-3 font-mono text-sm focus:border-cloud focus:outline-none" />
              </label>
              <Field label="Model" name="model" placeholder="TU15 Pro" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Width (px)" name="width_px" type="number" min={1} />
                <Field label="Height (px)" name="height_px" type="number" min={1} />
              </div>
              <Select label="Assign to" name="org_id" defaultValue="">
                <option value="">Leave unassigned</option>
                {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
              <Button className="w-full">Register</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
