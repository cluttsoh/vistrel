import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { loadRegistryState, novaStarLabel, toneClass } from "@/lib/admin/panels";
import { loadCatalog, modelLabel, sizeLabel } from "@/lib/admin/catalog";
import { assignPanel, registerPanels } from "../actions";
import { lookUpPlayersNow, queueRegistration } from "../setup-actions";

export default async function PanelRegistry(props: PageProps<"/admin/panels">) {
  const { supabase, staffRole } = await requireStaff();
  const { error, notice } = await props.searchParams;

  const [{ data: panels }, { data: orgs }] = await Promise.all([
    supabase.from("panels").select("id, serial_number, friendly_name, model, status, org_id, width_px, height_px, organizations(name)").order("created_at", { ascending: false }),
    supabase.from("organizations").select("id, name").eq("status", "active").order("name"),
  ]);
  const canEdit = staffRole !== "read_only";
  const [registry, catalog] = canEdit
    ? await Promise.all([loadRegistryState((panels ?? []).map((p) => p.id)), loadCatalog()])
    : [null, null];
  const models = catalog?.models ?? [];
  const waiting = registry ? [...registry.byPanel.values()].filter((s) => !s.playerId && (s.registration === "waiting_approval" || s.registration === "failed")).length : 0;
  const live = process.env.VNNOX_MODE === "live";

  return (
    <>
      <PageHeader title="Panel registry" subtitle="Register players by serial number before they ship, then assign them." />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      {registry && !registry.dbReady && (
        <div className="mb-4">
          <Notice tone="warn">Vendor and NovaStar registration tracking turn on once staff_setup.sql has been pasted in the Supabase SQL Editor.</Notice>
        </div>
      )}
      {registry?.dbReady && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <Notice>
            {live
              ? "NovaStar is live: queued serials are added to our VNNOX account, and player IDs link up once each panel connects."
              : "NovaStar is in mock mode: registrations are simulated until enterprise approval comes through and VNNOX_MODE is set to live."}
          </Notice>
          {waiting > 0 && (
            <form action={queueRegistration}>
              <input type="hidden" name="all_waiting" value="1" />
              <Button variant="secondary">Send {waiting} waiting panel{waiting === 1 ? "" : "s"} to NovaStar again</Button>
            </form>
          )}
          {live && (
            <form action={lookUpPlayersNow}>
              <Button variant="ghost">Look for player IDs now</Button>
            </form>
          )}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-widest text-muted">
              <tr><th className="p-4">Serial</th><th className="p-4">Assigned to</th><th className="p-4">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(panels ?? []).map((p) => {
                const ns = registry ? novaStarLabel(registry.byPanel.get(p.id), registry.vendorByPanel.get(p.id)) : null;
                return (
                  <tr key={p.id}>
                    <td className="p-4">
                      {canEdit ? (
                        <Link href={`/admin/panels/${p.id}`} className="font-mono hover:text-cyan">{p.serial_number}</Link>
                      ) : (
                        <p className="font-mono">{p.serial_number}</p>
                      )}
                      <p className="text-xs text-muted">
                        {p.friendly_name ?? "Unnamed"}{p.model ? ` · ${p.model}` : ""}{p.width_px ? ` · ${p.width_px}×${p.height_px}` : " · size not set"}
                      </p>
                      {ns && <p className={`text-xs ${toneClass[ns.tone]}`}>{ns.text}</p>}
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
                );
              })}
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
              {models.length > 0 && (
                <Select label="Model" name="model_id" defaultValue={models[0].id}>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {modelLabel(m)}{m.current && sizeLabel(m.current) ? ` (${sizeLabel(m.current)})` : ""}{m.current?.controller_platform === "huidu" ? " · Huidu" : ""}
                    </option>
                  ))}
                  <option value="">Not in the catalog (enter by hand below)</option>
                </Select>
              )}
              {models.length > 0 && <p className="-mt-2 text-xs text-muted">Size and player brand fill in from the model. <Link href="/admin/catalog" className="text-cloud hover:underline">Catalog</Link></p>}
              <details open={models.length === 0} className="space-y-3 rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm text-silver">{models.length > 0 ? "Not in the catalog?" : "Panel details"}</summary>
                <div className="mt-3 space-y-3">
                  <Select label="Player brand" name="vendor" defaultValue="novastar">
                    <option value="novastar">NovaStar (VNNOX)</option>
                    <option value="huidu">Huidu (not supported yet: registry only)</option>
                  </Select>
                  <Field label="Model name" name="model" placeholder="TU15 Pro" />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Width (px)" name="width_px" type="number" min={1} />
                    <Field label="Height (px)" name="height_px" type="number" min={1} />
                  </div>
                  {models.length > 0 && <p className="text-xs text-muted">Only used when Model is set to &ldquo;Not in the catalog&rdquo;.</p>}
                </div>
              </details>
              <Select label="Assign to" name="org_id" defaultValue="">
                <option value="">Leave unassigned</option>
                {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
              <Button className="w-full">Register</Button>
              <p className="text-xs text-muted">NovaStar serials are queued to be added to our VNNOX account automatically.</p>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
