import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { PanelSimulator } from "@/components/panel-simulator";
import { Button, Card, PageHeader, StatusDot } from "@/components/ui";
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
  const { supabase, org, canManage, canManageScreen, words } = await loadOrg(slug);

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
                <div className="mt-4 rounded-xl bg-gradient-to-b from-midnight-3 to-midnight p-4">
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
