import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card, Field, Notice, PageHeader, Select, StatusDot } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { loadRegistryState, novaStarLabel, toneClass } from "@/lib/admin/panels";
import { controllerLabel, loadCatalog, sourceLabel } from "@/lib/admin/catalog";
import { createAdminClient } from "@/lib/supabase/admin";
import { assignPanel } from "../../actions";
import { bindPlayer, queueRegistration, retirePanel, updatePanel } from "../../setup-actions";
import { setDemoScreen, setSimulateOffline } from "../../health/actions";
import { durationSince } from "@/lib/health/data";

export default async function PanelDetail(props: PageProps<"/admin/panels/[id]">) {
  const { id } = await props.params;
  const { error, notice } = await props.searchParams;
  const { supabase, staffRole } = await requireStaff("platform_owner", "support", "installer");

  const { data: panel } = await supabase
    .from("panels")
    .select("id, serial_number, friendly_name, model, width_px, height_px, status, last_seen_at, firmware_version, org_id, campus_id, created_at, organizations(name)")
    .eq("id", id)
    .maybeSingle();
  if (!panel) notFound();

  const [{ data: orgs }, { data: campuses }, registry, { data: jobs }] = await Promise.all([
    supabase.from("organizations").select("id, name").eq("status", "active").order("name"),
    panel.org_id ? supabase.from("campuses").select("id, name").eq("org_id", panel.org_id).order("name") : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    loadRegistryState([panel.id]),
    supabase.from("publish_jobs").select("id, kind, status, last_error, created_at").eq("panel_id", panel.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const catalog = await loadCatalog({ includeRetired: true });
  const healthRes = await createAdminClient()
    .from("panels")
    .select("offline_since, health_checked_at, brightness, screen_on, panel_vnnox(simulate_offline), organizations(slug)")
    .eq("id", panel.id)
    .maybeSingle();
  const health = healthRes.error ? null : (healthRes.data as unknown as {
    offline_since: string | null;
    health_checked_at: string | null;
    brightness: number | null;
    screen_on: boolean | null;
    panel_vnnox: { simulate_offline: boolean } | null;
    organizations: { slug: string } | null;
  } | null);
  // Demo screen flag (null before the demo_screens migration).
  const demoRes = await createAdminClient().from("panel_vnnox").select("simulated").eq("panel_id", panel.id).maybeSingle();
  const demoScreen = demoRes.error ? null : Boolean((demoRes.data as { simulated?: boolean } | null)?.simulated);
  const live = process.env.VNNOX_MODE === "live";
  let link: { model_id: string | null; model_source_id: string | null } | null = null;
  if (catalog.dbReady) {
    const { data } = await createAdminClient().from("panels").select("model_id, model_source_id").eq("id", panel.id).maybeSingle();
    link = data;
  }
  const catalogWas = link?.model_id ? `${link.model_id}:${link.model_source_id ?? ""}` : "";
  const linkedModel = catalog.models.find((m) => m.id === link?.model_id);
  const linkedSource = linkedModel?.sources.find((s) => s.id === link?.model_source_id);
  const state = registry.byPanel.get(panel.id);
  const vendor = registry.vendorByPanel.get(panel.id) ?? "novastar";
  const ns = novaStarLabel(state, vendor);
  const org = panel.organizations as unknown as { name: string } | null;
  const page = `/admin/panels/${panel.id}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Panel registry", href: "/admin/panels" }]}
        title={panel.friendly_name ?? panel.serial_number}
        subtitle={`${panel.serial_number} · ${org ? org.name : "unassigned"}`}
        action={<StatusDot status={panel.status as "online"} />}
      />
      {typeof error === "string" && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
      {typeof notice === "string" && <div className="mb-4"><Notice>{notice}</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Panel</h2>
          <form action={updatePanel} className="space-y-3">
            <input type="hidden" name="id" value={panel.id} />
            <Field label="Name" name="friendly_name" defaultValue={panel.friendly_name ?? ""} placeholder="Lobby left" />
            {catalog.dbReady && catalog.models.length > 0 ? (
              <>
                <input type="hidden" name="catalog_was" value={catalogWas} />
                {link?.model_id && <input type="hidden" name="model" value={panel.model ?? ""} />}
                <Select label="Catalog model" name="catalog" defaultValue={catalogWas}>
                  <option value="">Not in the catalog{panel.model && !link?.model_id ? ` (${panel.model})` : ""}</option>
                  {catalog.models
                    .filter((m) => m.status === "active" || m.id === link?.model_id)
                    .map((m) =>
                      m.sources.length === 0 ? (
                        <option key={m.id} value={`${m.id}:`}>{m.code} · {m.name}</option>
                      ) : (
                        m.sources.map((s) => (
                          <option key={s.id} value={`${m.id}:${s.id}`}>
                            {m.code} · {m.name}, built by {sourceLabel(s)}{s.is_current ? "" : " (older source)"}
                          </option>
                        ))
                      ),
                    )}
                </Select>
                {linkedModel && (
                  <p className="-mt-1 text-xs text-muted">
                    <Link href={`/admin/catalog/${linkedModel.id}`} className="text-cloud hover:underline">{linkedModel.name}</Link>
                    {linkedSource ? ` · ${sourceLabel(linkedSource)} · ${controllerLabel(linkedSource)}` : ""}
                  </p>
                )}
                {!link?.model_id && <Field label="Model name (not in the catalog)" name="model" defaultValue={panel.model ?? ""} placeholder="TU15 Pro" />}
              </>
            ) : (
              <Field label="Model" name="model" defaultValue={panel.model ?? ""} placeholder="TU15 Pro" />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Width (px)" name="width_px" type="number" min={1} defaultValue={panel.width_px ?? ""} />
              <Field label="Height (px)" name="height_px" type="number" min={1} defaultValue={panel.height_px ?? ""} />
            </div>
            {registry.dbReady && (
              <Select label="Player brand" name="vendor" defaultValue={vendor}>
                <option value="novastar">NovaStar (VNNOX)</option>
                <option value="huidu">Huidu (not supported yet)</option>
              </Select>
            )}
            {panel.org_id && (campuses ?? []).length > 0 && (
              <Select label="Campus" name="campus_id" defaultValue={panel.campus_id ?? ""}>
                <option value="">Whole church</option>
                {(campuses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            )}
            <Button variant="secondary" className="w-full">Save panel</Button>
            <p className="text-xs text-muted">The size is the panel&apos;s pixels. Picking a catalog model fills it in. Saving re-sends its content at that size.</p>
          </form>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Organization</h2>
          <form action={assignPanel} className="space-y-3">
            <input type="hidden" name="panel_id" value={panel.id} />
            <input type="hidden" name="back" value={page} />
            <Select label="Assigned to" name="org_id" defaultValue={panel.org_id ?? ""}>
              <option value="">Unassigned (in the registry)</option>
              {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
            <Button variant="secondary" className="w-full">Save</Button>
            <p className="text-xs text-muted">Moving a panel to another organization clears its old groups and schedules.</p>
          </form>
          {panel.org_id && (
            <p className="mt-3 text-sm"><Link href={`/admin/organizations/${panel.org_id}`} className="text-cloud hover:underline">Open {org?.name}</Link></p>
          )}
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold">NovaStar</h2>
          <p className={`mb-3 text-sm ${toneClass[ns.tone]}`}>{ns.text}</p>
          {state?.error && !state.playerId && <p className="mb-3 text-xs text-muted">{state.error}</p>}
          <dl className="mb-4 space-y-1 text-xs text-muted">
            {state?.playerId && <div>Player ID <span className="font-mono text-silver">{state.playerId}</span></div>}
            {state?.registeredAt && <div>Added {new Date(state.registeredAt).toLocaleString("en-US")}</div>}
            {state?.checkedAt && <div>Last looked up {new Date(state.checkedAt).toLocaleString("en-US")}</div>}
            {panel.firmware_version && <div>Firmware {panel.firmware_version}</div>}
            {panel.last_seen_at && <div>Last seen {new Date(panel.last_seen_at).toLocaleString("en-US")}</div>}
          </dl>
          {registry.dbReady && vendor === "novastar" && !state?.playerId && state?.registration !== "queued" && (
            <form action={queueRegistration} className="mb-4">
              <input type="hidden" name="panel_id" value={panel.id} />
              <input type="hidden" name="back" value={page} />
              <Button variant="secondary" className="w-full">Add to our NovaStar account</Button>
            </form>
          )}
          <form action={bindPlayer} className="space-y-3 border-t border-line pt-4">
            <input type="hidden" name="id" value={panel.id} />
            <Field
              label="Player ID (by hand)"
              name="player_id"
              defaultValue={state?.playerId ?? ""}
              placeholder="From VNNOX, if added there"
              hint="Normally filled in automatically once the panel connects. Clear it to unlink."
            />
            <Button variant="ghost">Save player ID</Button>
          </form>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Health</h2>
          {!health ? (
            <p className="text-sm text-muted">Turns on once panel_health_and_power.sql has been pasted.</p>
          ) : (
            <div className="space-y-2 text-sm">
              <p>
                {panel.status === "offline" && health.offline_since ? `Offline for ${durationSince(health.offline_since)}.` : `Status: ${panel.status}.`}{" "}
                <span className="text-muted">{health.health_checked_at ? `Checked ${durationSince(health.health_checked_at)} ago.` : "Not checked yet."}</span>
              </p>
              <p className="text-xs text-muted">
                Last set: brightness {health.brightness ?? "?"}%, screen {health.screen_on === null ? "?" : health.screen_on ? "on" : "off"}
              </p>
              {health.organizations && panel.org_id && (
                <p className="text-xs text-muted">
                  Controls, snapshots and on/off times are on the church&apos;s screen page (start a support session from the organization page to change them):{" "}
                  <Link href={`/o/${health.organizations.slug}/panels/${panel.id}#health`} className="text-cloud hover:underline">open it</Link>
                </p>
              )}
              {(!live || demoScreen) && panel.org_id && staffRole !== "installer" && (
                <form action={setSimulateOffline} className="pt-2">
                  <input type="hidden" name="panel_id" value={panel.id} />
                  <input type="hidden" name="offline" value={health.panel_vnnox?.simulate_offline ? "0" : "1"} />
                  <input type="hidden" name="back" value={page} />
                  <Button variant="ghost">{health.panel_vnnox?.simulate_offline ? "Bring back online (simulated)" : "Simulate offline (simulated)"}</Button>
                </form>
              )}
              {demoScreen !== null && panel.org_id && staffRole !== "installer" && (
                <form action={setDemoScreen} className="space-y-1 pt-2">
                  <input type="hidden" name="panel_id" value={panel.id} />
                  <input type="hidden" name="demo" value={demoScreen ? "0" : "1"} />
                  <input type="hidden" name="back" value={page} />
                  <p className="text-xs text-muted">
                    {demoScreen
                      ? "Demo screen: never sent to NovaStar, simulated even when the app is live."
                      : "Real screen: goes to NovaStar when the app is live."}
                  </p>
                  <Button variant="ghost">{demoScreen ? "Make it a real screen" : "Make it a demo screen"}</Button>
                </form>
              )}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Recent sends</h2>
          <ul className="divide-y divide-line text-sm">
            {(jobs ?? []).map((j) => (
              <li key={j.id} className="py-2">
                <div className="flex justify-between"><span className="capitalize">{j.kind}</span><span className="text-muted">{j.status}</span></div>
                <p className="text-xs text-muted">{new Date(j.created_at).toLocaleString("en-US")}{j.last_error ? ` · ${j.last_error}` : ""}</p>
              </li>
            ))}
            {(jobs ?? []).length === 0 && <li className="py-2 text-muted">Nothing sent yet.</li>}
          </ul>
          {staffRole === "platform_owner" && !panel.org_id && (
            <form action={retirePanel} className="mt-4 border-t border-line pt-4">
              <input type="hidden" name="id" value={panel.id} />
              <ConfirmButton message={`Remove ${panel.serial_number} from the registry for good?`}>Remove from registry</ConfirmButton>
              <p className="text-xs text-muted">For panels returned, broken or entered by mistake.</p>
            </form>
          )}
        </Card>
      </div>
    </>
  );
}
