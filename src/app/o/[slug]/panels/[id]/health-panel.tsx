import { ConfirmButton } from "@/components/confirm-button";
import { Button, Card } from "@/components/ui";
import { durationSince, type ScreenHealth } from "@/lib/health/data";
import { controlScreen, takeSnapshot } from "../health-actions";
import { PowerRulesEditor } from "./power-rules-editor";

interface Props {
  slug: string;
  panelId: string;
  status: "online" | "offline" | "unknown";
  health: ScreenHealth;
  canEdit: boolean;
  canManage: boolean;
  timeZone: string;
  /** Set when a chained wall's first screen drives this one. */
  drivenByName: string | null;
  otherScreens: number;
  live: boolean;
}

function when(iso: string, timeZone: string) {
  return new Date(iso).toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Health, snapshot, controls and on/off times for one screen. */
export function HealthPanel({ slug, panelId, status, health, canEdit, canManage, timeZone, drivenByName, otherScreens, live }: Props) {
  if (health.vendor !== "novastar") {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Health and controls</h2>
        <p className="mt-2 text-sm text-muted">
          Online status, snapshots and brightness controls for this panel model are coming soon. Graphics and plans still work as usual.
        </p>
      </Card>
    );
  }
  if (!health.dbReady) {
    return (
      <Card>
        <h2 className="text-lg font-semibold">Health and controls</h2>
        <p className="mt-2 text-sm text-muted">Turning on shortly (a database update is pending).</p>
      </Card>
    );
  }

  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;
  const ids = (
    <>
      {hidden("slug", slug)}
      {hidden("id", panelId)}
    </>
  );
  const snap = health.snapshot;
  const pastAlerts = health.alerts.filter((a) => a.resolvedAt);

  return (
    <div id="health" className="space-y-6">
      <Card>
        <h2 className="text-lg font-semibold">Health</h2>
        {status === "online" && (
          <p className="mt-2 text-sm">
            <span className="font-medium text-emerald-300">Online.</span>{" "}
            <span className="text-muted">{health.checkedAt ? `Checked ${durationSince(health.checkedAt)} ago.` : ""}</span>
          </p>
        )}
        {status === "offline" && (
          <div className="mt-2 space-y-2 text-sm">
            <p>
              <span className="font-medium text-red-300">
                Offline{health.offlineSince ? ` for ${durationSince(health.offlineSince)}` : ""}.
              </span>{" "}
              <span className="text-muted">{health.offlineSince ? `Since ${when(health.offlineSince, timeZone)}.` : ""}</span>
            </p>
            <p className="text-muted">
              It keeps playing what it last received, but changes and emergency messages can&apos;t reach it. Check that it&apos;s plugged in and
              switched on, and that its network cable or Wi-Fi is working.
            </p>
          </div>
        )}
        {status === "unknown" && (
          <p className="mt-2 text-sm text-muted">
            {health.playerLinked || !live
              ? "Checking…"
              : "Waiting for this screen to connect for the first time. Once it's plugged in and online, its status shows here."}
          </p>
        )}
        {pastAlerts.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">Recent outages</p>
            <ul className="mt-2 space-y-1 text-xs text-silver">
              {pastAlerts.map((a) => (
                <li key={a.id}>
                  {when(a.startedAt, timeZone)} for {durationSince(a.startedAt, Date.parse(a.resolvedAt!))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Snapshot</h2>
            <p className="text-sm text-muted">A picture of exactly what the screen is showing right now.</p>
          </div>
          {canEdit && (
            <form action={takeSnapshot}>
              {ids}
              <Button variant="secondary">Take a snapshot</Button>
            </form>
          )}
        </div>
        {snap && (
          <div className="mt-4 text-sm">
            {snap.status === "ready" && snap.imageUrl && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={snap.imageUrl} alt="What the screen was showing" className="max-h-96 rounded-lg border border-line" />
                <figcaption className="mt-1 text-xs text-muted">Taken {when(snap.receivedAt ?? snap.requestedAt, timeZone)}</figcaption>
              </figure>
            )}
            {(snap.status === "waiting" || snap.status === "received") && <p className="text-silver">Waiting for the screen to send its picture…</p>}
            {snap.status === "simulated" && (
              <p className="text-muted">
                Practice mode: the screens aren&apos;t live yet, so the preview on this page stands in for the snapshot. Real pictures from the
                panel start once it goes live.
              </p>
            )}
            {snap.status === "failed" && <p className="text-red-300">{snap.error ?? "The snapshot didn't come through."}</p>}
          </div>
        )}
      </Card>

      {canManage && (
        <Card>
          <h2 className="text-lg font-semibold">Controls</h2>
          {drivenByName && (
            <p className="mt-1 text-sm text-silver">This screen is chained to {drivenByName}, so these go to {drivenByName}&apos;s player and affect the whole group.</p>
          )}
          <form action={controlScreen} className="mt-4 flex flex-wrap items-end gap-3">
            {ids}
            {hidden("action", "brightness")}
            <label className="block flex-1 text-sm">
              <span className="mb-1 block font-medium text-silver">
                Brightness{health.brightness !== null ? ` (last set ${health.brightness}%)` : ""}
              </span>
              <input type="range" name="percent" min={5} max={100} step={5} defaultValue={health.brightness ?? 80} className="w-full" />
            </label>
            <Button variant="secondary">Set brightness</Button>
          </form>
          <p className="mt-1 text-xs text-muted">Indoors, 40 to 70% is usually plenty. Full brightness is for sunny windows.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <form action={controlScreen}>
              {ids}
              {hidden("action", "off")}
              <Button variant="secondary">Screen off</Button>
            </form>
            <form action={controlScreen}>
              {ids}
              {hidden("action", "on")}
              <Button variant="secondary">Screen on</Button>
            </form>
            {health.screenOn !== null && <span className="text-xs text-muted">Last set: {health.screenOn ? "on" : "off"}</span>}
            <form action={controlScreen} className="ml-auto">
              {ids}
              {hidden("action", "restart")}
              <ConfirmButton message="Restart this screen? It goes dark for a minute or two, then picks up where it left off.">
                Restart screen
              </ConfirmButton>
            </form>
          </div>
          {!live && <p className="mt-3 text-xs text-muted">Practice mode: controls are simulated until the screens go live.</p>}
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold">On/off and brightness times</h2>
        <p className="mb-4 text-sm text-muted">Turn the screen off overnight or dim it in the evening, automatically.</p>
        {drivenByName ? (
          <p className="text-sm text-silver">Set these on {drivenByName}: its player runs the whole chained group.</p>
        ) : (
          <PowerRulesEditor
            slug={slug}
            panelId={panelId}
            initial={health.rules}
            canEdit={canManage}
            otherScreens={otherScreens}
            timeZone={timeZone}
          />
        )}
      </Card>
    </div>
  );
}
