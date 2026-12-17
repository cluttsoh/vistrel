import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { ALL_TEMPLATES, PACK_LIST, packTemplates } from "@/lib/design/catalog";
import { brandFromRow, type BrandRow } from "@/lib/design/data";
import { libraryPaths } from "@/lib/design/library";
import { loadLibraryRows, signLibraryPaths } from "@/lib/design/library-load";
import { seasonLabel, today as todayIn } from "@/lib/design/seasons";
import { CATEGORIES, type Season } from "@/lib/design/templates";
import { docPaths, type DesignDoc } from "@/lib/design/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { addItem, deletePack, removeItem, saveBuiltInPack, savePack, setPublished, updateItem } from "../actions";
import { DesignThumb, PackPreviews, type PreviewItem } from "../previews";

export const metadata = { title: "Pack" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Any time / fixed dates / around Easter. `allowDefault` adds "as built". */
function SeasonFields({ season, allowDefault, isDefault }: { season?: Season | null; allowDefault?: boolean; isDefault?: boolean }) {
  const kind = allowDefault && isDefault ? "default" : !season ? "anytime" : "easter" in season ? "easter" : "dates";
  const from = season && "from" in season ? season.from.split("-").map(Number) : [11, 1];
  const to = season && "to" in season ? season.to.split("-").map(Number) : [12, 26];
  const easter = season && "easter" in season ? season.easter : [42, 1];
  const radio = (value: string, label: string, hint: string) => (
    <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm has-[:checked]:border-cloud">
      <input type="radio" name="season_kind" value={value} defaultChecked={kind === value} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
  const monthSel = (name: string, v: number) => (
    <select name={name} defaultValue={v} className="min-h-10 rounded-lg border border-line bg-midnight-2 px-2 text-sm">
      {MONTHS.map((m, i) => (
        <option key={m} value={i + 1}>{m}</option>
      ))}
    </select>
  );
  const num = (name: string, v: number, max: number) => <input name={name} type="number" min={0} max={max} defaultValue={v} className="min-h-10 w-20 rounded-lg border border-line bg-midnight-2 px-2 text-sm" />;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium text-silver">When churches see it</legend>
      {allowDefault && radio("default", "As built", "Keep the dates the pack came with.")}
      {radio("anytime", "Any time of year", "Always on the shelf.")}
      {radio("dates", "Same dates every year", "Can run over New Year, e.g. December to January.")}
      <div className="flex flex-wrap items-center gap-2 pl-8 text-sm">
        {monthSel("from_month", from[0])} {num("from_day", from[1], 31)} <span className="text-muted">to</span> {monthSel("to_month", to[0])} {num("to_day", to[1], 31)}
      </div>
      {radio("easter", "Around Easter", "Moves with Easter each year.")}
      <div className="flex flex-wrap items-center gap-2 pl-8 text-sm">
        {num("easter_before", easter[0], 120)} <span className="text-muted">days before, until</span> {num("easter_after", easter[1], 120)} <span className="text-muted">days after</span>
      </div>
    </fieldset>
  );
}

export default async function PackPage(props: PageProps<"/admin/library/[id]">) {
  const { staffRole } = await requireStaff();
  const { id } = await props.params;
  const search = await props.searchParams;
  const { error, notice } = search;
  const canEdit = staffRole === "platform_owner" || staffRole === "support";
  const admin = createAdminClient();
  const rows = await loadLibraryRows(admin);
  const day = todayIn(new Date(), "America/New_York");
  const crumbs = [{ label: "Template library", href: "/admin/library" }];
  const messages = (
    <>
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}
    </>
  );

  // -------------------------------------------------------------------------
  // A built-in pack
  // -------------------------------------------------------------------------
  const builtIn = PACK_LIST.find((p) => p.id === id);
  if (builtIn) {
    const setting = rows.settings.find((s) => s.packKey === id);
    const templates = packTemplates(builtIn, ALL_TEMPLATES);
    const season = setting?.season ?? builtIn.season;
    return (
      <>
        <PageHeader title={builtIn.name} subtitle={builtIn.blurb} crumbs={crumbs} />
        {messages}
        <Card className="mb-6">
          <p className="mb-3 text-sm text-muted">
            {templates.length} designs · {seasonLabel(season, day)} · built into the app (shelves: {[...new Set(templates.flatMap((t) => t.shelves))].join(", ")})
          </p>
          <PackPreviews items={templates.map((t) => ({ key: t.id, name: t.name, templateId: t.id }))} urls={{}} />
        </Card>
        {canEdit && rows.ready && (
          <Card className="max-w-xl">
            <form action={saveBuiltInPack} className="space-y-4">
              <input type="hidden" name="key" value={id} />
              <SeasonFields season={season} allowDefault isDefault={!setting?.season} />
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" name="hidden" defaultChecked={setting?.hidden} />
                Hide this pack from every church
              </label>
              <Button type="submit">Save</Button>
            </form>
          </Card>
        )}
      </>
    );
  }

  // -------------------------------------------------------------------------
  // A pack staff made
  // -------------------------------------------------------------------------
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const pack = rows.packs.find((p) => p.id === id);
  if (!pack) notFound();
  const items = rows.items.filter((i) => i.packId === id).sort((a, b) => a.sort - b.sort);
  const urls = Object.fromEntries(await signLibraryPaths(admin, items.flatMap((i) => libraryPaths(i.doc))));
  const previews: PreviewItem[] = items.map((i) => ({ key: i.id, name: i.name, doc: i.doc, sourceBrand: i.sourceBrand, recolor: i.recolor }));

  // "Add a design": pick a customer, then one of its designs.
  const orgId = typeof search.org === "string" && /^[0-9a-f-]{36}$/i.test(search.org) ? search.org : null;
  const { data: orgs } = await admin.from("organizations").select("id, name").order("name").limit(500);
  let picks: { id: string; name: string; doc: DesignDoc; urls: Record<string, string> }[] = [];
  let orgBrand = null;
  if (orgId && canEdit) {
    const [{ data: designs }, { data: kit }] = await Promise.all([
      admin.from("designs").select("id, name, doc").eq("org_id", orgId).order("updated_at", { ascending: false }).limit(40),
      admin
        .from("brand_kits")
        .select("display_name, tagline, color_primary, color_secondary, color_accent, color_dark, color_light, heading_font, body_font, logo_path")
        .eq("org_id", orgId)
        .maybeSingle<BrandRow>(),
    ]);
    orgBrand = brandFromRow(kit ?? null, orgs?.find((o) => o.id === orgId)?.name ?? "");
    const all = [...new Set([...(designs ?? []).flatMap((d) => docPaths(d.doc as DesignDoc)), ...(orgBrand.logoPath ? [orgBrand.logoPath] : [])])];
    const { data: signed } = all.length ? await admin.storage.from("media").createSignedUrls(all, 3600) : { data: [] };
    const map = Object.fromEntries((signed ?? []).flatMap((s) => (s.signedUrl && s.path ? [[s.path, s.signedUrl]] : [])));
    picks = (designs ?? []).map((d) => ({ id: d.id, name: d.name, doc: d.doc as DesignDoc, urls: map }));
  }

  return (
    <>
      <PageHeader
        title={pack.name}
        subtitle={pack.published ? "Published: churches see it on Create while it's in season." : "Draft: only staff can see it."}
        crumbs={crumbs}
        action={
          canEdit ? (
            <form action={setPublished}>
              <input type="hidden" name="id" value={pack.id} />
              <input type="hidden" name="published" value={pack.published ? "0" : "1"} />
              <Button type="submit" variant={pack.published ? "secondary" : "primary"}>{pack.published ? "Take down" : "Publish to churches"}</Button>
            </form>
          ) : undefined
        }
      />
      {messages}

      <Card className="mb-6">
        {items.length ? (
          <PackPreviews items={previews} urls={urls} />
        ) : (
          <p className="text-sm text-muted">No designs yet. Add one below.</p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {canEdit && (
          <Card>
            <h2 className="mb-4 font-semibold">Pack details</h2>
            <form action={savePack} className="space-y-4">
              <input type="hidden" name="id" value={pack.id} />
              <Field label="Name" name="name" defaultValue={pack.name} required maxLength={80} />
              <Field label="Tab label" name="short_name" defaultValue={pack.short} maxLength={30} hint="Short, shown on the pack's tab, e.g. Pentecost" />
              <Field label="One-line description" name="blurb" defaultValue={pack.blurb} maxLength={300} />
              <SeasonFields season={pack.season} />
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-silver">Show to</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  {(["church", "school", "business"] as const).map((s) => (
                    <label key={s} className="flex items-center gap-2">
                      <input type="checkbox" name={`shelf_${s}`} defaultChecked={pack.shelves.includes(s)} />
                      {s === "church" ? "Churches" : s === "school" ? "Schools" : "Businesses"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field label="Order" name="sort" type="number" defaultValue={pack.sort} hint="Lower comes first among packs in season at the same time" />
              <Button type="submit">Save</Button>
            </form>
            <form action={deletePack} className="mt-6 border-t border-line pt-4">
              <input type="hidden" name="id" value={pack.id} />
              <ConfirmButton message="Delete this pack and its designs? Churches keep copies they already made.">Delete pack</ConfirmButton>
            </form>
          </Card>
        )}

        <div className="space-y-6">
          {items.length > 0 && (
            <Card>
              <h2 className="mb-3 font-semibold">Designs in this pack</h2>
              <ul className="divide-y divide-line">
                {items.map((i) => (
                  <li key={i.id} className="py-3">
                    {canEdit ? (
                      <form action={updateItem} className="grid gap-2 sm:grid-cols-[1fr_140px_70px]">
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="pack" value={pack.id} />
                        <Field label="Name" name="name" defaultValue={i.name} maxLength={120} />
                        <Select label="Type" name="category" defaultValue={i.category}>
                          {CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </Select>
                        <Field label="Order" name="sort" type="number" defaultValue={i.sort} />
                        <label className="flex items-center gap-2 text-sm sm:col-span-3">
                          <input type="checkbox" name="recolor" defaultChecked={i.recolor} />
                          Use each church&apos;s brand colours <span className="text-xs text-muted">(off keeps this design&apos;s own palette)</span>
                        </label>
                        <div className="flex items-center gap-4 sm:col-span-3">
                          <Button type="submit" variant="secondary">Save</Button>
                        </div>
                      </form>
                    ) : (
                      <p className="text-sm font-medium">{i.name}</p>
                    )}
                    {canEdit && (
                      <form action={removeItem} className="mt-1">
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="pack" value={pack.id} />
                        <ConfirmButton message="Remove this design from the pack?">Remove</ConfirmButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {canEdit && (
            <Card>
              <h2 className="font-semibold">Add a design</h2>
              <p className="mt-1 text-sm text-muted">
                Make it in the normal editor first: in your demo church, or a church that agreed to share. Any size works; each church gets it at its own screen size.
              </p>
              <form method="get" className="mt-4 flex flex-wrap items-end gap-2">
                <div className="min-w-56 flex-1">
                  <Select label="From" name="org" defaultValue={orgId ?? ""}>
                    <option value="" disabled>Pick a customer</option>
                    {(orgs ?? []).map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" variant="secondary">Show designs</Button>
              </form>
              {orgId && picks.length === 0 && <p className="mt-4 text-sm text-muted">This customer has no designs yet.</p>}
              {picks.length > 0 && orgBrand && (
                <ul className="mt-4 space-y-4">
                  {picks.map((d) => (
                    <li key={d.id} className="flex flex-wrap gap-4 rounded-xl border border-line p-3">
                      <div className="overflow-hidden rounded-lg bg-black">
                        <DesignThumb doc={d.doc} url={d.urls} brand={orgBrand} />
                      </div>
                      <form action={addItem} className="min-w-56 flex-1 space-y-2">
                        <input type="hidden" name="pack" value={pack.id} />
                        <input type="hidden" name="design" value={d.id} />
                        <Field label="Name in the library" name="name" defaultValue={d.name} maxLength={120} />
                        <Select label="Type" name="category" defaultValue="seasonal">
                          {CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </Select>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="recolor" defaultChecked />
                          Use each church&apos;s brand colours
                        </label>
                        <label className="flex items-start gap-2 text-sm">
                          <input type="checkbox" name="consent" className="mt-1" />
                          <span>This church made it (or it&apos;s ours) and is happy for every Vistrel church to use it</span>
                        </label>
                        <Button type="submit">Add to pack</Button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-xs text-muted">
                Pictures in the design are copied into the library. Words like the church&apos;s name are swapped for each church&apos;s own; the logo always becomes theirs.
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
