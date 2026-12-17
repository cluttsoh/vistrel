import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { PanelSimulator } from "@/components/panel-simulator";
import { Button, ButtonLink, Card, PageHeader, StatusDot } from "@/components/ui";
import { SizeGuideButton } from "@/components/size-guide";
import { px, screenShapes, wallSizeChart } from "@/lib/content/wall-sizes";
import { loadDesignParts, loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import { loadEmergencyState, takeoversFor } from "@/lib/emergency/data";
import { loadWalls } from "@/lib/publish/walls-db";
import { wallGeometry, type Wall } from "@/lib/schedule/walls";
import { loadOrg } from "@/lib/tenant";
import { OfflineBanner } from "@/components/offline-banner";
import { durationSince, loadOpenAlerts } from "@/lib/health/data";
import { deleteGroup, renamePanel } from "./actions";
import { EditGroupToggle, GroupEditor } from "./group-editor";

export default async function PanelsPage(props: PageProps<"/o/[slug]/panels">) {
  const { slug } = await props.params;
  const { supabase, org, canManage, canManageScreen, canUpload, words } = await loadOrg(slug);

  const [{ data: panels }, walls, rows, playlists, emergency, alerts] = await Promise.all([
    supabase
      .from("panels")
      .select("id, friendly_name, serial_number, model, status, width_px, height_px, firmware_version, last_seen_at, campus_id, campuses(name)")
      .eq("org_id", org.id)
      .order("friendly_name"),
    loadWalls(supabase, org.id).catch(() => [] as Wall[]),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
    loadEmergencyState(supabase, org.id),
    loadOpenAlerts(supabase, org.id),
  ]);
  const alertByPanel = new Map(alerts.map((a) => [a.panelId, a]));
  const screens = await loadScreens(supabase, org.id, walls);
  const [designParts, takeovers] = await Promise.all([
    loadDesignParts(supabase, playlists),
    takeoversFor(supabase, emergency.active, screens, walls),
  ]);
  const screenById = new Map(screens.map((s) => [s.id, s]));
  const wallOf = (panelId: string) => walls.find((w) => w.members.some((m) => m.panelId === panelId));
  // Campus admins manage (and group) only their campus's screens.
  const campusOf = new Map((panels ?? []).map((p) => [p.id as string, (p.campus_id as string | null) ?? null]));
  const manages = (panelId: string) => canManageScreen(campusOf.get(panelId) ?? null);
  const managesWall = (w: Wall) => {
    const camps = [...new Set(w.members.map((m) => campusOf.get(m.panelId) ?? null))];
    return w.members.every((m) => manages(m.panelId)) && canManageScreen(camps.length === 1 ? camps[0] : null);
  };
  const picks = screens.filter((s) => manages(s.id)).map((s) => ({
    id: s.id,
    name: s.name,
    widthPx: s.widthPx,
    heightPx: s.heightPx,
    groupId: wallOf(s.id)?.id ?? null,
  }));

  const shapes = screenShapes(
    (panels ?? []).map((p) => ({
      model: p.model as string | null,
      name: (p.friendly_name ?? p.serial_number) as string,
      widthPx: screenById.get(p.id as string)?.widthPx ?? 1080,
      heightPx: screenById.get(p.id as string)?.heightPx ?? 1920,
    })),
  );

  return (
    <>
      <PageHeader title="Screens" subtitle="Give each screen a name everyone recognizes, like “Lobby left”." />
      <OfflineBanner slug={slug} alerts={alerts} names={new Map((panels ?? []).map((p) => [p.id as string, (p.friendly_name ?? p.serial_number) as string]))} />
      <div className="space-y-3">
        {(panels ?? []).map((p) => (
          <Card key={p.id}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                {manages(p.id as string) ? (
                  <form action={renamePanel} className="flex max-w-md gap-2">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="slug" value={slug} />
                    <input
                      name="friendly_name"
                      defaultValue={p.friendly_name ?? ""}
                      placeholder={p.serial_number}
                      aria-label="Screen name"
                      className="min-h-11 flex-1 rounded-lg border border-line bg-midnight px-3 font-semibold focus:border-cloud focus:outline-none"
                    />
                    <Button variant="secondary">Save</Button>
                  </form>
                ) : (
                  <p className="font-semibold">{p.friendly_name ?? p.serial_number}</p>
                )}
                {wallOf(p.id) && (
                  <p className="mt-2 text-xs text-silver">
                    Part of {wallOf(p.id)!.name}
                    {screenById.get(p.id)?.drivenBy
                      ? `, played by ${screenById.get(screenById.get(p.id)!.drivenBy!)?.name ?? "the first screen"}'s player`
                      : ""}
                  </p>
                )}
                <p className="mt-2 text-xs text-muted">
                  {(p.campuses as unknown as { name: string } | null)?.name ?? `No ${words.site}`} · Serial {p.serial_number}
                  {p.model ? ` · ${p.model}` : ""}
                  {p.width_px && p.height_px ? ` · ${p.width_px}×${p.height_px}px` : ""}
                  {p.firmware_version ? ` · Firmware ${p.firmware_version}` : ""}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StatusDot status={p.status as "online" | "offline" | "unknown"} />
                {alertByPanel.get(p.id) && (
                  <span className="text-xs text-amber-200">for {durationSince(alertByPanel.get(p.id)!.startedAt)}</span>
                )}
                <Link href={`/o/${slug}/panels/${p.id}`} className="text-sm text-cloud hover:underline">
                  Preview and controls
                </Link>
              </div>
            </div>
          </Card>
        ))}
        {(panels ?? []).length === 0 && (
          <Card>
            <p className="text-sm text-muted">No screens are assigned to your {words.org} yet.</p>
          </Card>
        )}
      </div>

      <section className="mt-10">
        <h2 className="text-xl font-bold">Screens side by side</h2>
        <p className="mt-1 text-sm text-muted">
          Group screens that hang next to each other. Make one wide design for the group and each screen shows its part,
          and plans aimed at the group reach every screen in it.
        </p>
        {shapes.length > 0 && (
          <Card className="mt-4">
            <h3 className="font-semibold">Picture sizes for screens side by side</h3>
            <p className="mt-1 text-sm text-muted">
              Every screen has a fixed size, so a row of them is always an exact size too. Make your picture this size and it
              lines up perfectly, with each screen showing its part.
            </p>
            <ol className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              {[
                ["Group them", "Below, add the screens left to right as you face them."],
                ["Make the picture", "In Create, pick the group under “Make it for”. Or download a size guide for Canva or Photoshop."],
                ["Upload or save", "Upload the wide picture in the Library and pick the group. We split it for each screen."],
              ].map(([t, b], i) => (
                <li key={t} className="flex gap-2.5 rounded-xl bg-midnight-3 p-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-cloud text-xs font-bold text-white">{i + 1}</span>
                  <span><span className="block font-semibold">{t}</span><span className="text-muted">{b}</span></span>
                </li>
              ))}
            </ol>
            {shapes.map((shape) => (
              <div key={`${shape.widthPx}x${shape.heightPx}`} className="mt-5">
                <p className="text-sm">
                  <span className="font-semibold">{shape.label}</span>{" "}
                  <span className="text-muted">· one screen is {px(shape.widthPx, shape.heightPx)} px · you have {shape.screens}</span>
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {wallSizeChart(shape.widthPx, shape.heightPx).map((z) => (
                    <div key={z.count} className={`rounded-xl border p-3 ${z.count <= shape.screens ? "border-line bg-midnight-2" : "border-dashed border-line"}`}>
                      <div className="flex h-9 items-end gap-[3px]" aria-hidden>
                        {Array.from({ length: z.count }, (_, i) => (
                          <span key={i} className="block min-w-0 flex-1 rounded-[3px] bg-cloud/80" style={{ maxWidth: Math.max(8, Math.round(36 * (shape.widthPx / shape.heightPx))), height: 36 }} />
                        ))}
                      </div>
                      <p className="mt-2 text-xs font-semibold text-muted">{z.count === 1 ? "1 screen" : `${z.count} side by side`}</p>
                      <p className="text-sm font-bold tabular-nums">{px(z.widthPx, z.heightPx)}</p>
                      <SizeGuideButton
                        className="-ml-2 mt-1"
                        partWidths={Array.from({ length: z.count }, () => shape.widthPx)}
                        heightPx={shape.heightPx}
                        name={`size-guide-${z.count}-screens-${z.widthPx}x${z.heightPx}`}
                      >
                        Guide
                      </SizeGuideButton>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {shapes.length > 1 && (
              <p className="mt-4 text-xs text-muted">
                Different models can share one picture only when they are the same height. Their widths can differ: the picture is
                just the widths added up.
              </p>
            )}
          </Card>
        )}
        <div className="mt-4 space-y-3">
          {walls.map((w) => {
            const ordered = [...w.members].sort((a, b) => a.position - b.position);
            const g = wallGeometry(w);
            return (
              <Card key={w.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="font-semibold">{w.name}</p>
                    <p className="text-xs text-muted">
                      {ordered.length} screens · {g.widthPx}×{g.heightPx}px ·{" "}
                      {w.wiring === "chained" ? "chained with HDMI, one player" : "each screen has its own player"}
                    </p>
                  </div>
                  {managesWall(w) && (
                    <div className="flex items-center gap-4">
                      <form action={deleteGroup}>
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={w.id} />
                        <ConfirmButton message={`Remove the group “${w.name}”? Plans aimed at the group are removed too. The screens stay.`}>
                          Remove
                        </ConfirmButton>
                      </form>
                    </div>
                  )}
                </div>
                <div className="mt-4 rounded-xl stage p-4">
                  <div className="mx-auto flex items-end gap-1" style={{ maxWidth: Math.min(640, 150 * ordered.length) }}>
                    {ordered.map((m) => {
                      const s = screenById.get(m.panelId);
                      if (!s) return null;
                      return (
                        <div key={m.panelId} style={{ flex: `${m.widthPx} 1 0` }} className="min-w-0">
                          <PanelSimulator
                            widthPx={s.widthPx}
                            heightPx={s.heightPx}
                            timeZone={org.time_zone}
                            rules={rulesForScreen(rows, s)}
                            playlists={playlists}
                            slots={s.slots}
                            designParts={designParts}
                            takeover={takeovers[s.id] ?? null}
                            caption={false}
                          />
                          <p className="mt-1 truncate text-center text-xs text-muted">{s.name}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {canUpload && (
                    <ButtonLink href={`/o/${slug}/create/new?size=${encodeURIComponent(`g:${w.id}`)}`} variant="secondary">
                      Design for this group
                    </ButtonLink>
                  )}
                  <SizeGuideButton
                    partWidths={ordered.map((m) => m.widthPx)}
                    heightPx={g.heightPx}
                    labels={ordered.map((m) => screenById.get(m.panelId)?.name ?? "")}
                    name={`size-guide-${w.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${g.widthPx}x${g.heightPx}`}
                  >
                    Size guide for Canva or Photoshop ({px(g.widthPx, g.heightPx)})
                  </SizeGuideButton>
                </div>
                {managesWall(w) && (
                  <EditGroupToggle
                    slug={slug}
                    screens={picks}
                    group={{ id: w.id, name: w.name, wiring: w.wiring, panelIds: ordered.map((m) => m.panelId) }}
                  />
                )}
              </Card>
            );
          })}
          {walls.length === 0 && (
            <Card>
              <p className="text-sm text-muted">No groups yet.</p>
            </Card>
          )}
          {canManage && picks.length > 1 && (
            <Card>
              <h3 className="mb-3 font-semibold">New group</h3>
              <GroupEditor slug={slug} screens={picks} />
            </Card>
          )}
        </div>
      </section>
    </>
  );
}
