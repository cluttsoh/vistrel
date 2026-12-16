import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { controllerLabel, loadCatalog, money, sizeLabel, sourceLabel } from "@/lib/admin/catalog";
import { saveModel } from "./actions";

export default async function PanelCatalog(props: PageProps<"/admin/catalog">) {
  const { staffRole } = await requireStaff();
  const { error, notice, retired } = await props.searchParams;
  const showRetired = retired === "1";
  const catalog = await loadCatalog({ includeRetired: showRetired });
  const canEdit = staffRole === "platform_owner" || staffRole === "support";
  const seeCost = staffRole === "platform_owner";
  const totals = catalog.models.reduce(
    (t, m) => ({ total: t.total + m.inventory.total, inStock: t.inStock + m.inventory.inStock, assigned: t.assigned + m.inventory.assigned }),
    { total: 0, inStock: 0, assigned: 0 },
  );

  return (
    <>
      <PageHeader
        title="Panel catalog"
        subtitle="Vistrel models churches see, the OEM panel behind each, and how many we have."
        action={
          <Link href={showRetired ? "/admin/catalog" : "/admin/catalog?retired=1"} className="text-sm text-cloud hover:underline">
            {showRetired ? "Hide retired models" : "Show retired models"}
          </Link>
        }
      />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      {!catalog.dbReady && (
        <div className="mb-4">
          <Notice tone="warn">The panel catalog turns on once panel_catalog.sql has been pasted in the Supabase SQL Editor.</Notice>
        </div>
      )}

      {catalog.dbReady && (
        <div className="mb-6 grid gap-3 sm:grid-cols-4">
          <Stat label="Panels registered" value={totals.total + catalog.unlinked.total} />
          <Stat label="In stock" value={totals.inStock + catalog.unlinked.inStock} />
          <Stat label="At churches" value={totals.assigned + catalog.unlinked.assigned} />
          <Stat label="No model set" value={catalog.unlinked.total} hint={catalog.unlinked.total ? "Set one on each panel's page" : undefined} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-widest text-muted">
              <tr>
                <th className="p-4">Model</th>
                <th className="p-4">Built by</th>
                {seeCost && <th className="p-4 text-right">Cost</th>}
                <th className="p-4 text-right">In stock</th>
                <th className="p-4 text-right">At churches</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {catalog.models.map((m) => (
                <tr key={m.id} className={m.status === "retired" ? "opacity-60" : ""}>
                  <td className="p-4">
                    <Link href={`/admin/catalog/${m.id}`} className="font-semibold hover:text-cyan">{m.name}</Link>
                    <p className="font-mono text-xs text-muted">
                      {m.code}
                      {m.current && sizeLabel(m.current) ? ` · ${sizeLabel(m.current)}` : ""}
                      {m.status === "retired" ? " · retired" : ""}
                    </p>
                  </td>
                  <td className="p-4">
                    {m.current ? (
                      <>
                        <p>{sourceLabel(m.current)}</p>
                        <p className={`text-xs ${m.current.controller_platform === "huidu" ? "text-amber-200" : "text-muted"}`}>
                          {controllerLabel(m.current)}
                          {m.current.controller_platform === "huidu" ? " · not supported in Vistrel Cloud yet" : ""}
                        </p>
                      </>
                    ) : (
                      <span className="text-amber-200">No source yet</span>
                    )}
                  </td>
                  {seeCost && <td className="p-4 text-right tabular-nums">{money(m.current?.unit_cost_usd ?? null) ?? <span className="text-muted">-</span>}</td>}
                  <td className="p-4 text-right tabular-nums">{m.inventory.inStock}</td>
                  <td className="p-4 text-right tabular-nums">{m.inventory.assigned}</td>
                </tr>
              ))}
              {catalog.dbReady && catalog.models.length === 0 && (
                <tr><td colSpan={seeCost ? 5 : 4} className="p-6 text-center text-muted">No models yet.</td></tr>
              )}
            </tbody>
          </table>
        </Card>

        {canEdit && catalog.dbReady && (
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Add a model</h2>
            <p className="mb-4 text-xs text-muted">The Vistrel name and code are what churches see. Add the vendor behind it on the next page.</p>
            <form action={saveModel} className="space-y-3">
              <Field label="Name" name="name" required placeholder="Vistrel Poster Pro P1.5" />
              <Field label="Code" name="code" required placeholder="VP-P15" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tier" name="tier" placeholder="Pro" />
                <Field label="Pitch" name="pitch_label" placeholder="P1.5" />
              </div>
              <Field label="One-line summary" name="summary" placeholder="What it's best at" />
              <input type="hidden" name="line" value="poster" />
              <Field label="Sort order" name="sort_order" type="number" defaultValue={100} />
              <Button className="w-full">Add model</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-widest text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </Card>
  );
}
