import Link from "next/link";
import { PlayBars } from "@/components/play-bars";
import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { campusName } from "@/lib/access";
import { loadPlayReport, mediaTitle, screenName } from "@/lib/reports/data";
import { RANGE_LABELS, daysIn, formatDay, formatDuration, formatPlays, resolveRange } from "@/lib/reports/range";
import { formatClock } from "@/lib/schedule/resolve";
import { loadOrg } from "@/lib/tenant";
import { PrintButton } from "./print-button";
import { RangeFields } from "./range-fields";

const UUID = /^[0-9a-f-]{36}$/i;

// Play reports: what played, on which screen, when, and how often. Church
// staff use it to check their plan ran; the single-graphic view doubles as a
// proof-of-play sheet for sponsors.
export default async function ReportsPage(props: PageProps<"/o/[slug]/reports">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const param = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const { supabase, org, campuses, words } = await loadOrg(slug);

  const range = resolveRange({ range: param("range"), from: param("from"), to: param("to") }, org.time_zone);
  const panelId = UUID.test(param("panel")) ? param("panel") : null;
  const campusId = UUID.test(param("campus")) ? param("campus") : null;
  const mediaId = UUID.test(param("media")) ? param("media") : null;

  const result = await loadPlayReport(supabase, org, { range, panelId, campusId, mediaId });

  // Links keep the current filters and change one thing.
  const current: Record<string, string> = {
    range: range.key,
    ...(range.key === "custom" ? { from: range.fromDate, to: range.toDate } : {}),
    ...(panelId ? { panel: panelId } : {}),
    ...(campusId ? { campus: campusId } : {}),
    ...(mediaId ? { media: mediaId } : {}),
  };
  const href = (change: Record<string, string | null>, path = "") => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...current, ...change })) if (v) q.set(k, v);
    return `/o/${slug}/reports${path}?${q.toString()}`;
  };

  const header = (
    <PageHeader
      title="Play reports"
      subtitle={`What played on your screens, where, when and how often.`}
      action={
        result.ready ? (
          <div className="flex flex-wrap gap-2 print:hidden">
            <ButtonLink href={href({}, "/export")} variant="secondary" prefetch={false}>
              Download spreadsheet
            </ButtonLink>
            <PrintButton />
          </div>
        ) : undefined
      }
    />
  );

  if (!result.ready) {
    return (
      <>
        {header}
        <Notice tone="warn">Play reports turn on after the pending database update is applied.</Notice>
      </>
    );
  }

  const { report, screens, media } = result;
  const t = report.totals;
  const screenList = [...screens.values()].filter((s) => !campusId || s.campusId === campusId);
  const focus = mediaId ? media.get(mediaId) : null;
  const focusLine = mediaId ? report.by_media.find((m) => m.media_id === mediaId) : null;
  const focusTitle = mediaId ? mediaTitle(media, mediaId, focusLine?.label ?? null) : "";

  const byDay = new Map(report.by_day.map((d) => [d.day, d]));
  const days = daysIn(range);
  const dayBars = days.map((d) => ({
    key: d,
    label: formatDay(d, days.length > 14 ? { month: "numeric", day: "numeric" } : { weekday: "short", day: "numeric" }),
    value: byDay.get(d)?.plays ?? 0,
    valueLabel: `${formatPlays(byDay.get(d)?.plays ?? 0)} plays`,
  }));
  const byHour = new Map(report.by_hour_of_day.map((h) => [h.h, h.plays]));
  const hourBars = Array.from({ length: 24 }, (_, h) => ({
    key: String(h),
    label: formatClock(h * 60),
    value: byHour.get(h) ?? 0,
    valueLabel: `${formatPlays(byHour.get(h) ?? 0)} plays`,
  }));

  const accounted = t.content_seconds + t.emergency_seconds + t.idle_seconds + t.off_seconds + t.offline_seconds;
  const nothingYet = accounted === 0;
  const filterNote = [
    panelId ? screenName(screens, panelId) : null,
    campusId ? campusName(campuses, campusId) : null,
  ].filter(Boolean).join(" · ");

  return (
    <>
      {header}

      {/* Filters */}
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-midnight-2 p-4 print:hidden">
        <RangeFields range={range.key} from={range.fromDate} to={range.toDate} labels={RANGE_LABELS} />
        <label className="text-sm">
          <span className="mb-1 block font-medium text-silver">Screen</span>
          <select name="panel" defaultValue={panelId ?? ""} className="min-h-11 max-w-56 rounded-lg border border-line bg-midnight px-3 text-snow">
            <option value="">All screens</option>
            {screenList.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        {campuses.length > 0 && (
          <label className="text-sm">
            <span className="mb-1 block font-medium text-silver">{words.Site}</span>
            <select name="campus" defaultValue={campusId ?? ""} className="min-h-11 rounded-lg border border-line bg-midnight px-3 text-snow">
              <option value="">Every {words.site}</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        )}
        {mediaId && <input type="hidden" name="media" value={mediaId} />}
        <button type="submit" className="min-h-11 rounded-lg bg-cloud px-4 text-sm font-semibold text-white hover:bg-cloud-hover">
          Show
        </button>
      </form>

      {/* What this report covers (also the print heading). */}
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {org.name}: {range.label}
          {filterNote && <span className="text-muted"> · {filterNote}</span>}
        </h2>
        {mediaId && (
          <Link href={href({ media: null })} className="text-sm text-cloud hover:underline print:hidden">
            Back to all graphics
          </Link>
        )}
      </div>

      {nothingYet && (
        <div className="mb-6">
          <Notice>
            Nothing counted for these dates yet. Counting starts automatically: every few minutes Vistrel notes what each screen is showing, so
            numbers appear within the hour.
          </Notice>
        </div>
      )}

      {/* One graphic: proof of play, e.g. for a sponsor. */}
      {mediaId && (
        <Card className="mb-6 flex flex-col gap-5 sm:flex-row">
          <div className="h-40 w-24 shrink-0 overflow-hidden rounded-lg bg-black">
            {focus?.url && focus.kind === "image" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={focus.url} alt="" className="h-full w-full object-cover" />
            )}
            {focus?.url && focus.kind === "video" && <video src={focus.url} className="h-full w-full object-cover" muted preload="metadata" />}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-cloud">Proof of play</p>
            <h3 className="mt-1 text-xl font-bold">{focusTitle}</h3>
            <p className="mt-2 text-sm text-silver">
              Shown <strong className="text-snow">{formatPlays(focusLine?.plays ?? 0)} times</strong> on{" "}
              <strong className="text-snow">{focusLine?.screens ?? 0} screen{focusLine?.screens === 1 ? "" : "s"}</strong>, for{" "}
              <strong className="text-snow">{formatDuration(focusLine?.seconds ?? 0)}</strong> in all, {range.fromDate === range.toDate ? "on" : "from"} {range.label}.
            </p>
            {focusLine && (
              <p className="mt-1 text-xs text-muted">
                First shown {new Date(focusLine.first_hour).toLocaleDateString("en-US", { timeZone: org.time_zone, month: "short", day: "numeric" })}, last shown{" "}
                {new Date(focusLine.last_hour).toLocaleDateString("en-US", { timeZone: org.time_zone, month: "short", day: "numeric" })}.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Headline numbers */}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Times shown" value={formatPlays(t.plays)} hint={mediaId ? "this graphic" : `${t.graphics} graphic${t.graphics === 1 ? "" : "s"}`} />
        <Stat label="Time on screen" value={formatDuration(t.content_seconds)} hint="showing graphics" />
        <Stat label="Screens" value={String(mediaId ? (focusLine?.screens ?? 0) : t.screens)} hint={mediaId ? "showed it" : "counted"} />
        <Stat
          label="Emergency messages"
          value={report.emergencies.length ? formatDuration(t.emergency_seconds) : "None"}
          hint={report.emergencies.length ? `${report.emergencies.length} message${report.emergencies.length === 1 ? "" : "s"}` : "in these dates"}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h3 className="mb-4 font-semibold">Times shown each day</h3>
          <PlayBars bars={dayBars} title="Times shown each day" />
        </Card>
        <Card>
          <h3 className="mb-4 font-semibold">By time of day</h3>
          <PlayBars bars={hourBars} title="Times shown by hour of the day" height={140} labelEvery={6} />
        </Card>
      </div>

      {/* Graphics */}
      {!mediaId && (
        <Card className="mb-6 overflow-x-auto">
          <h3 className="mb-3 font-semibold">Graphics</h3>
          {report.by_media.length === 0 ? (
            <p className="text-sm text-muted">No graphics counted in these dates.</p>
          ) : (
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="pb-2 font-medium">Graphic</th>
                  <th className="pb-2 text-right font-medium">Times shown</th>
                  <th className="pb-2 text-right font-medium">Time on screen</th>
                  <th className="pb-2 text-right font-medium">Screens</th>
                  <th className="pb-2 text-right font-medium">Last shown</th>
                </tr>
              </thead>
              <tbody>
                {report.by_media.map((m) => {
                  const info = media.get(m.media_id);
                  return (
                    <tr key={m.media_id} className="border-t border-line">
                      <td className="py-2">
                        <Link href={href({ media: m.media_id })} className="flex items-center gap-3 hover:underline">
                          <span className="h-12 w-7 shrink-0 overflow-hidden rounded bg-black">
                            {info?.url && info.kind === "image" && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={info.url} alt="" className="h-full w-full object-cover" />
                            )}
                          </span>
                          <span className="truncate">{mediaTitle(media, m.media_id, m.label)}</span>
                        </Link>
                      </td>
                      <td className="py-2 text-right tabular-nums">{formatPlays(m.plays)}</td>
                      <td className="py-2 text-right tabular-nums">{formatDuration(m.seconds)}</td>
                      <td className="py-2 text-right tabular-nums">{m.screens}</td>
                      <td className="py-2 text-right text-muted">
                        {new Date(m.last_hour).toLocaleDateString("en-US", { timeZone: org.time_zone, month: "short", day: "numeric" })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {report.by_media.length > 0 && <p className="mt-3 text-xs text-muted print:hidden">Tap a graphic for its own proof-of-play page, handy for sponsors.</p>}
        </Card>
      )}

      {/* Screens */}
      <Card className="mb-6 overflow-x-auto">
        <h3 className="mb-3 font-semibold">Screens</h3>
        {report.by_panel.length === 0 ? (
          <p className="text-sm text-muted">No screens counted in these dates.</p>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted">
                <th className="pb-2 font-medium">Screen</th>
                <th className="pb-2 text-right font-medium">Times shown</th>
                <th className="pb-2 text-right font-medium">Showing graphics</th>
                <th className="pb-2 text-right font-medium">Nothing planned</th>
                <th className="pb-2 text-right font-medium">Turned off</th>
                <th className="pb-2 text-right font-medium">Offline</th>
              </tr>
            </thead>
            <tbody>
              {report.by_panel.map((p) => (
                <tr key={p.panel_id} className="border-t border-line">
                  <td className="py-2">
                    <Link href={href({ panel: p.panel_id })} className="hover:underline">{screenName(screens, p.panel_id)}</Link>
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatPlays(p.plays)}</td>
                  <td className="py-2 text-right tabular-nums">{formatDuration(p.content_seconds)}</td>
                  <td className="py-2 text-right tabular-nums text-muted">{formatDuration(p.idle_seconds)}</td>
                  <td className="py-2 text-right tabular-nums text-muted">{formatDuration(p.off_seconds)}</td>
                  <td className={`py-2 text-right tabular-nums ${p.offline_seconds > 0 ? "text-amber-200" : "text-muted"}`}>{formatDuration(p.offline_seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {report.emergencies.length > 0 && (
        <Card className="mb-6">
          <h3 className="mb-3 font-semibold">Emergency messages</h3>
          <ul className="space-y-2 text-sm">
            {report.emergencies.map((e) => (
              <li key={e.emergency_id} className="flex flex-wrap justify-between gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
                <span>
                  <span className="font-medium">{e.label ?? "Emergency"}</span>{" "}
                  <span className="text-muted">
                    {new Date(e.first_hour).toLocaleDateString("en-US", { timeZone: org.time_zone, month: "short", day: "numeric" })}
                  </span>
                </span>
                <span className="text-muted">
                  {formatDuration(e.seconds)} across {e.screens} screen{e.screens === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <p className="text-xs text-muted">
        {t.from_player
          ? "Some of these numbers come straight from the screens' own play logs; the rest are worked out by Vistrel."
          : "How these are counted: every few minutes Vistrel notes what each screen's plan puts on it, then shares each playlist's time among its graphics by slide length. Time a screen was offline isn't counted as shown, because we can't confirm what it displayed. Once the screens' own play logs are switched on, they'll be used instead."}
      </p>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-midnight-2 p-4">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}
