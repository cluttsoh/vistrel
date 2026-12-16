import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { controllerLabel, loadCatalog, money, sizeLabel, sourceLabel, specLines, type PanelSource } from "@/lib/admin/catalog";
import { deleteSource, makeSourceCurrent, saveModel, saveSource, setModelStatus } from "../actions";

export default async function CatalogModel(props: PageProps<"/admin/catalog/[id]">) {
  const { id } = await props.params;
  const { error, notice } = await props.searchParams;
  const { staffRole } = await requireStaff();
  const catalog = await loadCatalog({ includeRetired: true });
  const model = catalog.models.find((m) => m.id === id);
  if (!model) notFound();
  const canEdit = staffRole === "platform_owner" || staffRole === "support";
  const seeCost = staffRole === "platform_owner";

  const { data: panels } = await createAdminClient()
    .from("panels")
    .select("id, serial_number, friendly_name, org_id, model_source_id, organizations(name)")
    .eq("model_id", id)
    .order("org_id", { nullsFirst: true })
    .order("serial_number");
  const sourceName = new Map(model.sources.map((s) => [s.id, sourceLabel(s)]));
  const current = model.current;

  return (
    <>
      <PageHeader title={model.name} subtitle={`${model.code}${model.summary ? ` · ${model.summary}` : ""}`} />
      <p className="-mt-4 mb-4 text-sm"><Link href="/admin/catalog" className="text-cloud hover:underline">Back to the catalog</Link></p>
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      {model.status === "retired" && <div className="mb-4"><Notice tone="warn">Retired: hidden when registering panels. Panels already registered keep it.</Notice></div>}
      {current?.controller_platform === "huidu" && (
        <div className="mb-4"><Notice tone="warn">Built with a Huidu controller. Panels register and count in inventory, but Vistrel Cloud can&apos;t send content to Huidu yet.</Notice></div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Inventory</h2>
          <div className="mb-4 grid grid-cols-3 gap-3 text-center">
            <Count label="Registered" value={model.inventory.total} />
            <Count label="In stock" value={model.inventory.inStock} />
            <Count label="At churches" value={model.inventory.assigned} />
          </div>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto text-sm">
            {(panels ?? []).map((p) => {
              const org = p.organizations as unknown as { name: string } | null;
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <div>
                    <Link href={`/admin/panels/${p.id}`} className="font-mono hover:text-cyan">{p.serial_number}</Link>
                    <p className="text-xs text-muted">
                      {p.friendly_name ?? "Unnamed"}
                      {p.model_source_id && sourceName.get(p.model_source_id) ? ` · ${sourceName.get(p.model_source_id)}` : ""}
                    </p>
                  </div>
                  {org && p.org_id ? (
                    <Link href={`/admin/organizations/${p.org_id}`} className="text-right text-cloud hover:underline">{org.name}</Link>
                  ) : (
                    <span className="text-muted">In stock</span>
                  )}
                </li>
              );
            })}
            {(panels ?? []).length === 0 && <li className="py-2 text-muted">None registered yet. Register them in the panel registry.</li>}
          </ul>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Vistrel name</h2>
          {canEdit ? (
            <form action={saveModel} className="space-y-3">
              <input type="hidden" name="id" value={model.id} />
              <input type="hidden" name="line" value={model.line} />
              <Field label="Name" name="name" required defaultValue={model.name} />
              <Field label="Code" name="code" required defaultValue={model.code} />
              <div className="grid grid-cols-3 gap-3">
                <Field label="Tier" name="tier" defaultValue={model.tier ?? ""} />
                <Field label="Pitch" name="pitch_label" defaultValue={model.pitch_label ?? ""} />
                <Field label="Sort" name="sort_order" type="number" defaultValue={model.sort_order} />
              </div>
              <Field label="One-line summary" name="summary" defaultValue={model.summary ?? ""} />
              <Button variant="secondary" className="w-full">Save name</Button>
              <p className="text-xs text-muted">Renaming updates every panel of this model, including what churches see.</p>
            </form>
          ) : (
            <p className="text-sm text-muted">Only owners and support can change models.</p>
          )}
          {canEdit && (
            <form action={setModelStatus} className="mt-4 border-t border-line pt-4">
              <input type="hidden" name="id" value={model.id} />
              <input type="hidden" name="status" value={model.status === "retired" ? "active" : "retired"} />
              <Button variant="ghost">{model.status === "retired" ? "Bring back into the catalog" : "Retire this model"}</Button>
            </form>
          )}
        </Card>
      </div>

      <h2 className="mb-1 mt-8 text-lg font-semibold">Who builds it</h2>
      <p className="mb-4 text-sm text-muted">
        Staff only. The current source fills in new registrations. To change supplier, add a new source and make it current: the Vistrel name stays and
        panels already registered keep the source they were built by.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {model.sources.map((s) => (
          <Card key={s.id}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{sourceLabel(s)}</h3>
                <p className="text-xs text-muted">
                  {controllerLabel(s)}
                  {sizeLabel(s) ? ` · ${sizeLabel(s)} px` : ""}
                  {s.pixel_pitch_mm ? ` · ${Number(s.pixel_pitch_mm)} mm` : ""}
                  {seeCost && money(s.unit_cost_usd) ? ` · ${money(s.unit_cost_usd)}` : ""}
                </p>
              </div>
              {s.is_current ? (
                <span className="rounded bg-cloud/20 px-2 py-0.5 text-xs font-semibold text-cloud">Current</span>
              ) : (
                canEdit && (
                  <form action={makeSourceCurrent}>
                    <input type="hidden" name="model_id" value={model.id} />
                    <input type="hidden" name="id" value={s.id} />
                    <Button variant="secondary" className="min-h-9 text-xs">Make current</Button>
                  </form>
                )
              )}
            </div>
            <SpecList source={s} seeCost={seeCost} />
            {canEdit && (
              <details className="mt-3 border-t border-line pt-3">
                <summary className="cursor-pointer text-sm text-cloud">Edit</summary>
                <div className="mt-3">
                  <SourceForm modelId={model.id} source={s} seeCost={seeCost} />
                </div>
                {seeCost && !s.is_current && (
                  <form action={deleteSource} className="mt-3">
                    <input type="hidden" name="model_id" value={model.id} />
                    <input type="hidden" name="id" value={s.id} />
                    <ConfirmButton message={`Remove ${sourceLabel(s)} from ${model.name}?`}>Remove this source</ConfirmButton>
                  </form>
                )}
              </details>
            )}
          </Card>
        ))}
        {canEdit && (
          <Card>
            <h3 className="mb-3 font-semibold">{model.sources.length ? "Add another source" : "Add who builds it"}</h3>
            <SourceForm modelId={model.id} seeCost={seeCost} />
          </Card>
        )}
      </div>
    </>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-line p-2">
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function SpecList({ source: s, seeCost }: { source: PanelSource; seeCost: boolean }) {
  const rows: [string, string | null][] = [
    ["Viewable", s.viewable_width_mm && s.viewable_height_mm ? `${s.viewable_width_mm} × ${s.viewable_height_mm} mm${s.diagonal_in ? ` (${Number(s.diagonal_in)} in)` : ""}` : null],
    ["Brightness", s.brightness_nits ? `${s.brightness_nits} nits` : null],
    ["Max power", s.max_power_w ? `${s.max_power_w} W` : null],
    ["Weight", s.weight_kg ? `${Number(s.weight_kg)} kg` : null],
    ["Surface", s.surface],
    ...(seeCost ? ([["Cost notes", s.cost_notes]] as [string, string | null][]) : []),
    ...Object.entries(s.specs ?? {}),
    ["Notes", s.notes],
  ];
  return (
    <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-xs">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="text-silver">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SourceForm({ modelId, source, seeCost }: { modelId: string; source?: PanelSource; seeCost: boolean }) {
  const s = source;
  const n = (v: number | null | undefined) => (v == null ? "" : String(Number(v)));
  return (
    <form action={saveSource} className="space-y-3">
      <input type="hidden" name="model_id" value={modelId} />
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Vendor" name="vendor_name" required defaultValue={s?.vendor_name ?? ""} placeholder="GCL" />
        <Field label="Vendor model" name="vendor_model" required defaultValue={s?.vendor_model ?? ""} placeholder="Gposter-192 P1.538" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Select label="Controller" name="controller_platform" defaultValue={s?.controller_platform ?? "novastar"}>
          <option value="novastar">NovaStar</option>
          <option value="huidu">Huidu</option>
        </Select>
        <Field label="Controller model" name="controller_model" defaultValue={s?.controller_model ?? ""} placeholder="AD20 + A8s-N" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Pitch (mm)" name="pixel_pitch_mm" inputMode="decimal" defaultValue={n(s?.pixel_pitch_mm)} />
        <Field label="Width (px)" name="width_px" type="number" min={1} defaultValue={n(s?.width_px)} />
        <Field label="Height (px)" name="height_px" type="number" min={1} defaultValue={n(s?.height_px)} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Viewable W (mm)" name="viewable_width_mm" type="number" defaultValue={n(s?.viewable_width_mm)} />
        <Field label="Viewable H (mm)" name="viewable_height_mm" type="number" defaultValue={n(s?.viewable_height_mm)} />
        <Field label="Diagonal (in)" name="diagonal_in" inputMode="decimal" defaultValue={n(s?.diagonal_in)} />
      </div>
      <div className="grid grid-cols-4 gap-3">
        <Field label="Nits" name="brightness_nits" defaultValue={s?.brightness_nits ?? ""} placeholder="800" />
        <Field label="Max W" name="max_power_w" type="number" defaultValue={n(s?.max_power_w)} />
        <Field label="Kg" name="weight_kg" inputMode="decimal" defaultValue={n(s?.weight_kg)} />
        <Field label="Surface" name="surface" defaultValue={s?.surface ?? ""} placeholder="GOB" />
      </div>
      {seeCost && (
        <div className="grid grid-cols-[120px_1fr] gap-3">
          <Field label="Cost each ($)" name="unit_cost_usd" inputMode="decimal" defaultValue={n(s?.unit_cost_usd)} />
          <Field label="Cost notes" name="cost_notes" defaultValue={s?.cost_notes ?? ""} placeholder="DDP, freight, extras" />
        </div>
      )}
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-silver">Other specs</span>
        <textarea name="specs" rows={4} defaultValue={specLines(s?.specs)} placeholder={"One per line, like\nRefresh rate: 3840 Hz\nWarranty: 3 years"}
          className="w-full rounded-lg border border-line bg-midnight p-3 text-xs focus:border-cloud focus:outline-none" />
      </label>
      <Field label="Notes" name="notes" defaultValue={s?.notes ?? ""} />
      <Button variant="secondary" className="w-full">{s ? "Save source" : "Add source"}</Button>
    </form>
  );
}
