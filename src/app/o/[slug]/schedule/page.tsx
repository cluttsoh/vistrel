import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { PanelSimulator } from "@/components/panel-simulator";
import { Button, ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { loadDesignParts, loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import {
  addDays,
  dayOfWeek,
  dayTimeline,
  defaultRule,
  describeRule,
  formatClock,
  localMoment,
} from "@/lib/schedule/resolve";
import { loadOrg } from "@/lib/tenant";
import { deletePlan, setDefaultPlaylist } from "./actions";
import { PlanForm, type PlanDraft } from "./plan-form";

const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function longDate(date: string) {
  return new Date(`${date}T12:00:00Z`)
    .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
    .toUpperCase();
}

export default async function SchedulePage(props: PageProps<"/o/[slug]/schedule">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const param = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const { supabase, org, canEdit, words } = await loadOrg(slug);

  const [screens, rows, playlists, { data: groups }] = await Promise.all([
    loadScreens(supabase, org.id),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
    supabase.from("panel_groups").select("id, name").eq("org_id", org.id).order("name"),
  ]);

  if (screens.length === 0) {
    return (
      <>
        <PageHeader title="Plan ahead" subtitle="Every Sunday morning, Christmas Eve, and everything in between." />
        <Card>
          <p className="text-silver">No screens yet.</p>
          <p className="mt-1 text-sm text-muted">
            Your Vistrel installer adds each screen before it ships. You can already{" "}
            <Link href={`/o/${slug}/library`} className="text-cloud hover:underline">upload graphics</Link> and{" "}
            <Link href={`/o/${slug}/playlists`} className="text-cloud hover:underline">build playlists</Link>.
          </p>
        </Card>
      </>
    );
  }

  const screen = screens.find((s) => s.id === param("screen")) ?? screens[0];
  const today = localMoment(new Date(), org.time_zone).date;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(param("day")) ? param("day") : today;
  const weekStart = addDays(day, -dayOfWeek(day));
  const rules = rulesForScreen(rows, screen);
  const fallback = defaultRule(rules);
  const plans = rules.filter((r) => r.kind !== "default").sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""));
  const blocks = dayTimeline(rules, day);
  const playlistList = Object.values(playlists).sort((a, b) => a.name.localeCompare(b.name));
  const playlistName = (id: string) => playlists[id]?.name ?? "Playlist";
  const comingUp = plans
    .filter((r) => r.kind === "date_range" && (r.endDate ?? "") >= today)
    .sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""))[0];

  const href = (over: Record<string, string>) => {
    const p = new URLSearchParams({ screen: screen.id, day, ...over });
    return `/o/${slug}/schedule?${p}`;
  };

  const editing = rows.find((r) => r.id === param("edit"));
  const draft: PlanDraft = editing
    ? {
        id: editing.id,
        name: editing.name ?? "",
        playlistId: editing.playlist_id,
        mode: editing.kind === "date_range" ? "dates" : "weekly",
        days: editing.days_of_week ?? [],
        allDay: !editing.start_time || editing.start_time.slice(0, 5) === (editing.end_time ?? "").slice(0, 5),
        startTime: editing.start_time?.slice(0, 5) ?? "09:00",
        endTime: editing.end_time?.slice(0, 5) ?? "12:00",
        startDate: editing.start_date ?? "",
        endDate: editing.end_date ?? "",
        takeover: editing.priority > 0,
      }
    : {
        name: "",
        playlistId: "",
        mode: "weekly",
        days: [dayOfWeek(day)],
        allDay: false,
        startTime: "07:00",
        endTime: "13:00",
        startDate: "",
        endDate: "",
        takeover: false,
      };

  // Screens in a chained wall play the wall's plan, so plan for the wall instead.
  const targets = [
    ...screens.filter((s) => !s.drivenBy).map((s) => ({ value: `panel:${s.id}`, label: s.name })),
    ...(groups ?? []).map((g) => ({ value: `group:${g.id}`, label: `${g.name} (screens side by side)` })),
  ];
  const designParts = await loadDesignParts(supabase, playlists);

  return (
    <>
      <PageHeader title="Plan ahead" subtitle="Every Sunday morning, Christmas Eve, and everything in between." />

      {param("error") && <div className="mb-4"><Notice tone="error">{param("error")}</Notice></div>}
      {param("saved") && (
        <div className="mb-4"><Notice>Saved. Your screens pick up the new plan within a minute.</Notice></div>
      )}

      {screens.length > 1 && (
        <nav aria-label="Screens" className="mb-4 flex flex-wrap gap-2">
          {screens.map((s) => (
            <Link
              key={s.id}
              href={`/o/${slug}/schedule?${new URLSearchParams({ screen: s.id, day })}`}
              className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold ${
                s.id === screen.id ? "bg-cloud text-white shadow-[0_8px_16px_-10px_rgba(59,107,255,0.8)]" : "border border-line text-muted hover:text-snow"
              }`}
            >
              {s.name}
            </Link>
          ))}
        </nav>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="space-y-6">
          <section aria-label="Week">
            <div className="mb-2 flex items-center justify-between text-sm">
              <Link href={href({ day: addDays(weekStart, -7) })} className="px-2 py-2 text-muted hover:text-snow">← Earlier</Link>
              <span className="font-semibold text-silver">
                {new Date(`${weekStart}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
              </span>
              <Link href={href({ day: addDays(weekStart, 7) })} className="px-2 py-2 text-muted hover:text-snow">Later →</Link>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
                const planned = dayTimeline(rules, d).some((s) => s.rule && s.rule.kind !== "default");
                const selected = d === day;
                return (
                  <Link
                    key={d}
                    href={href({ day: d })}
                    aria-current={selected ? "date" : undefined}
                    className={`flex h-16 flex-col items-center justify-center gap-0.5 rounded-2xl text-center ${
                      selected ? "bg-cloud text-white" : "bg-midnight-2 text-snow hover:bg-midnight-3"
                    } ${d === today && !selected ? "ring-1 ring-cloud" : ""}`}
                  >
                    <span className="text-[11px] font-semibold opacity-80">{DOW[dayOfWeek(d)]}</span>
                    <span className="font-display text-lg font-bold">{Number(d.slice(8))}</span>
                    <span className={`h-1.5 w-1.5 rounded-full ${planned ? (selected ? "bg-white" : "bg-cyan") : "bg-transparent"}`} />
                  </Link>
                );
              })}
            </div>
          </section>

          <section aria-label="Day plan">
            <h2 className="mb-3 text-xs font-semibold tracking-widest text-cloud">{longDate(day)}</h2>
            <ol className="space-y-2">
              {blocks.map((b) => (
                <li key={`${b.start}-${b.rule?.id ?? "none"}`} className="flex gap-3">
                  <span className="w-16 shrink-0 pt-3 text-right text-xs text-muted">
                    {b.start === 0 && b.end === 1440 ? "All day" : formatClock(b.start)}
                  </span>
                  <div
                    className={`flex-1 rounded-2xl px-4 py-3 ${
                      !b.rule
                        ? "border border-dashed border-line"
                        : b.rule.kind === "default"
                          ? "bg-midnight-3"
                          : b.rule.priority > 0
                            ? "bg-violet/20"
                            : "bg-cloud/15"
                    }`}
                  >
                    <p className="text-sm font-semibold">
                      {b.rule ? (b.rule.name && b.rule.kind !== "default" ? `${b.rule.name} · ` : "") + playlistName(b.rule.playlistId) : "Blank screen"}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {b.rule ? describeRule(b.rule) : "Nothing planned and no default playlist"}
                      {b.end < 1440 || b.start > 0 ? ` · until ${formatClock(b.end)}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {comingUp && (
            <Card className="bg-midnight">
              <p className="text-[11px] font-semibold tracking-widest text-cyan">COMING UP</p>
              <p className="mt-1 font-display text-lg font-bold">{comingUp.name ?? playlistName(comingUp.playlistId)}</p>
              <p className="mt-1 text-sm text-muted">
                {describeRule(comingUp)} on {screen.name}.
                {comingUp.priority > 0 ? " Takes the place of the regular weekly plans." : ""}
              </p>
            </Card>
          )}

          <Card>
            <h2 className="text-lg font-semibold">When nothing is planned</h2>
            <p className="mt-1 text-sm text-muted">The default playlist keeps {screen.name} from ever going blank.</p>
            {canEdit ? (
              <form action={setDefaultPlaylist} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="panel_id" value={screen.id} />
                <input type="hidden" name="return_screen" value={screen.id} />
                <input type="hidden" name="return_day" value={day} />
                <label className="block min-w-56 flex-1 text-sm">
                  <span className="sr-only">Default playlist</span>
                  <select
                    name="playlist_id"
                    defaultValue={fallback?.target === "panel" ? fallback.playlistId : ""}
                    className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow focus:border-cloud focus:outline-none"
                  >
                    <option value="">No default (screen goes blank)</option>
                    {playlistList.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
                {screens.length > 1 && (
                  <label className="flex min-h-11 items-center gap-2 text-sm text-silver">
                    <input type="checkbox" name="all_screens" className="h-4 w-4" /> All screens
                  </label>
                )}
                <Button variant="secondary">Set default</Button>
              </form>
            ) : (
              <p className="mt-3 text-sm">{fallback ? playlistName(fallback.playlistId) : "None set"}</p>
            )}
          </Card>

          <section aria-label="Plans">
            <h2 className="mb-3 text-lg font-semibold">Plans for {screen.name}</h2>
            {plans.length === 0 ? (
              <p className="text-sm text-muted">No plans yet. Add one below.</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line bg-midnight-2">
                {plans.map((r) => {
                  const past = r.endDate !== null && r.endDate < today;
                  return (
                    <li key={r.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${past ? "opacity-50" : ""}`}>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {r.name ?? playlistName(r.playlistId)}
                          {r.target === "group" && <span className="ml-2 text-xs font-normal text-muted">via group</span>}
                          {r.priority > 0 && <span className="ml-2 rounded bg-violet/30 px-1.5 py-0.5 text-[11px] font-semibold">Takes over</span>}
                        </p>
                        <p className="text-xs text-muted">
                          {playlistName(r.playlistId)} · {describeRule(r)}
                          {past ? " · finished" : ""}
                        </p>
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-4">
                          <Link href={href({ edit: r.id }) + "#plan-form"} className="text-sm text-cloud hover:underline">Edit</Link>
                          <form action={deletePlan}>
                            <input type="hidden" name="slug" value={slug} />
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="return_screen" value={screen.id} />
                            <input type="hidden" name="return_day" value={day} />
                            <ConfirmButton message="Remove this plan from the schedule?">Remove</ConfirmButton>
                          </form>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {canEdit && (
            <Card>
              <div id="plan-form" className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold">{editing ? "Edit plan" : "Add to the schedule"}</h2>
                {editing && <Link href={href({})} className="text-sm text-muted hover:text-snow">Cancel</Link>}
              </div>
              {playlistList.length === 0 ? (
                <p className="text-sm text-muted">
                  First <Link href={`/o/${slug}/playlists`} className="text-cloud hover:underline">create a playlist</Link>, then plan when it plays.
                </p>
              ) : (
                <PlanForm
                  key={editing?.id ?? "new"}
                  slug={slug}
                  draft={draft}
                  playlists={playlistList.map((p) => ({ id: p.id, name: p.name }))}
                  targets={targets}
                  defaultTargets={[screen.drivenBy && screen.groupIds[0] ? `group:${screen.groupIds[0]}` : `panel:${screen.id}`]}
                  returnScreen={screen.id}
                  returnDay={day}
                />
              )}
            </Card>
          )}
        </div>

        <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">On {screen.name} now</h2>
          <PanelSimulator
            widthPx={screen.widthPx}
            heightPx={screen.heightPx}
            timeZone={org.time_zone}
            rules={rules}
            playlists={playlists}
            slots={screen.slots}
            designParts={designParts}
            className="max-w-[240px]"
          />
          <ButtonLink href={`/o/${slug}/panels/${screen.id}`} variant="secondary" className="w-full">
            Preview any time
          </ButtonLink>
          <p className="text-xs text-muted">
            Times are {words.org} time ({org.time_zone.replace("_", " ")}).
          </p>
        </aside>
      </div>
    </>
  );
}
