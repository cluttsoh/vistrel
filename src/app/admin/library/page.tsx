import Link from "next/link";
import { Button, Card, Field, Notice, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { ALL_TEMPLATES, PACK_LIST, packTemplates } from "@/lib/design/catalog";
import { loadLibraryRows } from "@/lib/design/library-load";
import { inSeason, seasonLabel, today as todayIn } from "@/lib/design/seasons";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPack } from "./actions";

export const metadata = { title: "Template library" };

export default async function TemplateLibrary(props: PageProps<"/admin/library">) {
  const { staffRole } = await requireStaff();
  const { error, notice } = await props.searchParams;
  const canEdit = staffRole === "platform_owner" || staffRole === "support";
  const rows = await loadLibraryRows(createAdminClient());
  const settings = new Map(rows.settings.map((s) => [s.packKey, s]));
  const day = todayIn(new Date(), "America/New_York");
  const itemCount = (id: string) => rows.items.filter((i) => i.packId === id).length;

  return (
    <>
      <PageHeader
        title="Template library"
        subtitle="Packs every church sees on Create, in its own colours and sized for its screens. Each pack shows up while it's in season."
      />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
      {!rows.ready && (
        <div className="mb-4">
          <Notice tone="warn">Built-in packs work now. Making your own packs turns on once template_library.sql has been pasted in the Supabase SQL Editor.</Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card className="overflow-x-auto p-0">
            <div className="border-b border-line p-4">
              <h2 className="font-semibold">Packs we publish</h2>
              <p className="text-sm text-muted">Made by Vistrel staff from designs in the editor.</p>
            </div>
            {rows.packs.length === 0 ? (
              <p className="p-4 text-sm text-muted">None yet. Make one on the right, then add designs from any church that agreed to share (or from your demo church).</p>
            ) : (
              <table className="w-full text-sm">
                <tbody className="divide-y divide-line">
                  {rows.packs.map((p) => (
                    <tr key={p.id}>
                      <td className="p-4">
                        <Link href={`/admin/library/${p.id}`} className="font-semibold hover:text-cyan">{p.name}</Link>
                        <p className="text-xs text-muted">{seasonLabel(p.season ?? undefined, day)}</p>
                      </td>
                      <td className="p-4 text-right text-muted">{itemCount(p.id)} designs</td>
                      <td className="p-4 text-right">
                        {p.published ? <span className="text-ok">Published</span> : <span className="text-warn">Draft</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card className="overflow-x-auto p-0">
            <div className="border-b border-line p-4">
              <h2 className="font-semibold">Built-in packs</h2>
              <p className="text-sm text-muted">Part of the app. You can hide one or change when it shows up.</p>
            </div>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {PACK_LIST.map((p) => {
                  const s = settings.get(p.id);
                  const season = s?.season ?? p.season;
                  const n = packTemplates(p, ALL_TEMPLATES).length;
                  return (
                    <tr key={p.id} className={s?.hidden ? "opacity-60" : ""}>
                      <td className="p-4">
                        <Link href={`/admin/library/${p.id}`} className="font-semibold hover:text-cyan">{p.name}</Link>
                        <p className="text-xs text-muted">
                          {seasonLabel(season, day)}
                          {s?.season ? " · dates changed by staff" : ""}
                        </p>
                      </td>
                      <td className="p-4 text-right text-muted">{n} designs</td>
                      <td className="p-4 text-right">
                        {s?.hidden ? <span className="text-muted">Hidden</span> : season && inSeason(season, day) ? <span className="text-ok">In season now</span> : <span className="text-muted">{season ? "Waiting" : "Any time"}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>

        {canEdit && rows.ready && (
          <Card className="h-fit">
            <h2 className="font-semibold">New pack</h2>
            <p className="mt-1 text-sm text-muted">For example: Pentecost, Graduation Sunday, a fall sermon series look.</p>
            <form action={createPack} className="mt-4 space-y-3">
              <Field label="Name" name="name" placeholder="Pentecost pack" required maxLength={80} />
              <Button type="submit">Make pack</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
