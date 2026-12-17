import Link from "next/link";
import { notFound } from "next/navigation";
import { PanelSimulator } from "@/components/panel-simulator";
import { Button, Card, Notice, PageHeader, StatusDot } from "@/components/ui";
import { loadScreenHealth } from "@/lib/health/data";
import { loadDesignParts, loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import { loadEmergencyState, takeoversFor } from "@/lib/emergency/data";
import { loadWalls } from "@/lib/publish/walls-db";
import type { Wall } from "@/lib/schedule/walls";
import { dayTimeline, describeRule, formatClock, localMoment, zonedToInstant } from "@/lib/schedule/resolve";
import { loadOrg } from "@/lib/tenant";
import { sendToScreen } from "../actions";
import { HealthPanel } from "./health-panel";

const JOB_WORDS: Record<string, string> = {
  queued: "Waiting to send",
  sending: "Sending",
  succeeded: "Sent",
  failed: "Couldn't send",
  cancelled: "Cancelled",
};

export default async function ScreenPage(props: PageProps<"/o/[slug]/panels/[id]">) {
  const { slug, id } = await props.params;
  const search = await props.searchParams;
  const { supabase, org, canPublish, canManageScreen } = await loadOrg(slug);
  // Campus roles: editors and admins act only on their own campus's screens.
  const { data: places } = await supabase.from("panels").select("id, campus_id").eq("org_id", org.id);
  const campusOf = new Map((places ?? []).map((p) => [p.id as string, (p.campus_id as string | null) ?? null]));
  const screenCampus = campusOf.get(id) ?? null;
  const canEdit = canPublish(screenCampus);
  const canManage = canManageScreen(screenCampus);

  const walls = await loadWalls(supabase, org.id).catch(() => [] as Wall[]);
  const [screens, rows, playlists, { data: jobs }, emergency] = await Promise.all([
    loadScreens(supabase, org.id, walls),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
    supabase
      .from("publish_jobs")
      .select("id, kind, status, last_error, created_at, updated_at")
      .eq("panel_id", id)
      .eq("kind", "program")
      .order("created_at", { ascending: false })
      .limit(5),
    loadEmergencyState(supabase, org.id),
  ]);
  const health = await loadScreenHealth(supabase, id);
  const screen = screens.find((s) => s.id === id);
  if (!screen) notFound();
  const [designParts, takeovers] = await Promise.all([
    loadDesignParts(supabase, playlists),
    takeoversFor(supabase, emergency.active, screens, walls),
  ]);
  const wall = walls.find((w) => w.members.some((m) => m.panelId === id));
  const driver = screen.drivenBy ? screens.find((s) => s.id === screen.drivenBy) : null;

  const rules = rulesForScreen(rows, screen);
  const atParam = typeof search.at === "string" ? search.at : "";
  let startAt: string | undefined;
  try {
    startAt = atParam ? zonedToInstant(atParam, org.time_zone).toISOString() : undefined;
  } catch {
    startAt = undefined;
  }
  const moment = localMoment(startAt ? new Date(startAt) : new Date(), org.time_zone);
  const nowLocal = `${moment.date}T${String(Math.floor(moment.minutes / 60)).padStart(2, "0")}:${String(moment.minutes % 60).padStart(2, "0")}`;
  const blocks = dayTimeline(rules, moment.date);
  const name = (pid: string) => playlists[pid]?.name ?? "Playlist";

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Screens", href: `/o/${slug}/panels` }]}
        title={screen.name}
        subtitle={`${screen.campus ?? "No campus"} · ${screen.widthPx}×${screen.heightPx}`}
        action={<StatusDot status={screen.status} />}
      />
      {typeof search.error === "string" && <div className="mb-4"><Notice tone="error">{search.error}</Notice></div>}
      {typeof search.notice === "string" && <div className="mb-4"><Notice>{search.notice}</Notice></div>}
      <div className="grid gap-6 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div>
          <PanelSimulator
            key={startAt ?? "now"}
            widthPx={screen.widthPx}
            heightPx={screen.heightPx}
            timeZone={org.time_zone}
            rules={rules}
            playlists={playlists}
            startAt={startAt}
            slots={screen.slots}
            designParts={designParts}
            takeover={startAt ? null : (takeovers[screen.id] ?? null)}
          />
          {wall && (
            <p className="mt-2 text-xs text-silver">
              Part of {wall.name}
              {driver ? `, which ${driver.name}'s player drives as one wide picture. Plans for this screen come from the group.` : "."}
            </p>
          )}
          <form className="mt-4 flex flex-wrap items-end gap-2" method="get">
            <label className="block flex-1 text-sm">
              <span className="mb-1 block font-medium text-silver">Preview another time</span>
              <input
                type="datetime-local"
                name="at"
                defaultValue={nowLocal}
                className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow focus:border-cloud focus:outline-none"
              />
            </label>
            <Button variant="secondary">Show</Button>
            {startAt && (
              <Link href={`/o/${slug}/panels/${id}`} className="inline-flex min-h-11 items-center px-2 text-sm text-muted hover:text-snow">
                Back to now
              </Link>
            )}
          </form>
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 text-xs font-semibold tracking-widest text-cloud">
              {new Date(`${moment.date}T12:00:00Z`)
                .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
                .toUpperCase()}
            </h2>
            <ol className="space-y-2 text-sm">
              {blocks.map((b) => (
                <li key={`${b.start}-${b.rule?.id ?? "none"}`} className="flex gap-3">
                  <span className="w-16 shrink-0 text-right text-xs text-muted">{formatClock(b.start)}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{b.rule ? name(b.rule.playlistId) : "Blank screen"}</span>
                    <span className="block text-xs text-muted">{b.rule ? describeRule(b.rule) : "Nothing planned"}</span>
                  </span>
                </li>
              ))}
            </ol>
            <Link
              href={`/o/${slug}/schedule?${new URLSearchParams({ screen: id, day: moment.date })}`}
              className="mt-4 inline-block text-sm text-cloud hover:underline"
            >
              Change the plan
            </Link>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Sent to the screen</h2>
                <p className="text-sm text-muted">
                  Changes go out automatically within a minute, and every screen gets its next two weeks each night.
                </p>
              </div>
              {canEdit && (
                <form action={sendToScreen}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="id" value={id} />
                  <Button variant="secondary">Send now</Button>
                </form>
              )}
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {(jobs ?? []).length === 0 && <li className="text-muted">Nothing sent yet.</li>}
              {(jobs ?? []).map((j) => (
                <li key={j.id} className="flex flex-wrap justify-between gap-2">
                  <span className={j.status === "failed" ? "text-red-300" : j.status === "succeeded" ? "text-emerald-300" : "text-silver"}>
                    {JOB_WORDS[j.status] ?? j.status}
                    {j.last_error ? `: ${j.last_error}` : ""}
                  </span>
                  <span className="text-xs text-muted">
                    {new Date(j.updated_at).toLocaleString("en-US", {
                      timeZone: org.time_zone,
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <HealthPanel
            slug={slug}
            panelId={id}
            status={screen.status}
            health={health}
            canEdit={canEdit}
            canManage={canManage}
            timeZone={org.time_zone}
            drivenByName={driver?.name ?? null}
            otherScreens={Math.max(0, screens.filter((s) => !s.drivenBy && canManageScreen(campusOf.get(s.id) ?? null)).length - 1)}
            live={process.env.VNNOX_MODE === "live"}
          />
        </div>
      </div>
    </>
  );
}
