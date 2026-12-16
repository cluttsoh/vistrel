import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { createOrganization } from "../actions";
import { createDemoOrganization } from "../setup-actions";
import { loadCatalog, modelLabel, sizeLabel } from "@/lib/admin/catalog";

export default async function OrganizationsPage(props: PageProps<"/admin/organizations">) {
  const { supabase, staffRole } = await requireStaff();
  const { error, notice } = await props.searchParams;
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, slug, kind, status, plan, created_at, panels(count)")
    .order("name");

  const canCreate = staffRole === "platform_owner" || staffRole === "support";
  const models = canCreate ? (await loadCatalog()).models.filter((m) => m.current && sizeLabel(m.current)) : [];

  return (
    <>
      <PageHeader title="Organizations" subtitle="Every church, school and business on Vistrel Cloud." />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-widest text-muted">
              <tr><th className="p-4">Name</th><th className="p-4">Kind</th><th className="p-4">Panels</th><th className="p-4">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(orgs ?? []).map((o) => (
                <tr key={o.id} className="hover:bg-midnight-3">
                  <td className="p-4"><Link href={`/admin/organizations/${o.id}`} className="font-semibold hover:text-cyan">{o.name}</Link></td>
                  <td className="p-4 capitalize text-muted">{o.kind}</td>
                  <td className="p-4">{(o.panels as unknown as { count: number }[])?.[0]?.count ?? 0}</td>
                  <td className="p-4"><StatusDot status={o.status as "active"} /></td>
                </tr>
              ))}
              {(orgs ?? []).length === 0 && (
                <tr><td colSpan={4} className="p-6 text-center text-muted">No organizations yet.</td></tr>
              )}
            </tbody>
          </table>
        </Card>

        {canCreate && (
          <Card>
            <h2 className="mb-4 text-lg font-semibold">Add an organization</h2>
            <form action={createOrganization} className="space-y-4">
              <Field label="Name" name="name" required placeholder="Grace Fellowship" />
              <Field label="Web address" name="slug" placeholder="grace-fellowship" hint="Leave blank to make one from the name." />
              <Select label="Kind" name="kind" defaultValue="church">
                <option value="church">Church</option>
                <option value="school">School</option>
                <option value="business">Business</option>
                <option value="other">Other</option>
              </Select>
              <Field label="Time zone" name="time_zone" defaultValue="America/New_York" />
              <Field label="Owner email" name="owner_email" type="email" required hint="They get an invitation by email." />
              <Button className="w-full">Create and invite owner</Button>
            </form>
          </Card>
        )}

        {canCreate && (
          <Card className="lg:col-start-2">
            <h2 className="mb-1 text-lg font-semibold">Make a demo church</h2>
            <p className="mb-4 text-xs text-muted">For sales demos and training: you become its owner and its screens are simulated (no real panel needed).</p>
            <form action={createDemoOrganization} className="space-y-4">
              <Field label="Name" name="name" defaultValue="Demo Church" />
              {models.length > 0 ? (
                <>
                  <div className="grid grid-cols-[90px_1fr] gap-3">
                    <Field label="Screens" name="screens" type="number" min={1} max={6} defaultValue={2} />
                    <Select label="Panel model" name="model_id" defaultValue={(models.find((m) => m.code === "VP-P15") ?? models[0]).id}>
                      {models.map((m) => <option key={m.id} value={m.id}>{modelLabel(m)} ({sizeLabel(m.current!)})</option>)}
                      <option value="">Custom size (below)</option>
                    </Select>
                  </div>
                  <details className="rounded-lg border border-line p-3">
                    <summary className="cursor-pointer text-sm text-silver">Custom size</summary>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <Field label="Width" name="width_px" type="number" min={1} defaultValue={1080} />
                      <Field label="Height" name="height_px" type="number" min={1} defaultValue={1920} />
                    </div>
                  </details>
                </>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Screens" name="screens" type="number" min={1} max={6} defaultValue={2} />
                  <Field label="Width" name="width_px" type="number" min={1} defaultValue={1080} />
                  <Field label="Height" name="height_px" type="number" min={1} defaultValue={1920} />
                </div>
              )}
              <Field label="Time zone" name="time_zone" defaultValue="America/New_York" />
              <Button variant="secondary" className="w-full">Create demo church</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
