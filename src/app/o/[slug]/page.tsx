import Link from "next/link";
import { PanelSimulator } from "@/components/panel-simulator";
import { ButtonLink, Card } from "@/components/ui";
import { loadDesignParts, loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import { loadEmergencyState, takeoversFor } from "@/lib/emergency/data";
import { loadWalls } from "@/lib/publish/walls-db";
import { activeRule, localMoment } from "@/lib/schedule/resolve";
import type { Wall } from "@/lib/schedule/walls";
import { loadOrg } from "@/lib/tenant";
import { OfflineBanner } from "@/components/offline-banner";
import { loadOpenAlerts } from "@/lib/health/data";
import { loadPendingCounts } from "@/lib/approvals/data";

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

// Home: every screen standing in a warm lobby "stage", live, with the three
// everyday jobs one tap away. Real panel snapshots arrive with VNNOX.
export default async function TenantHome(props: PageProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, words, userId, canPublish } = await loadOrg(slug);

  const walls = await loadWalls(supabase, org.id).catch(() => [] as Wall[]);
  const [panels, rows, playlists, emergency, alerts, pending, { data: profile }] = await Promise.all([
    loadScreens(supabase, org.id, walls),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
    loadEmergencyState(supabase, org.id),
    loadOpenAlerts(supabase, org.id),
    loadPendingCounts(supabase, org.id, userId, canPublish),
    supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
  ]);
  const [designParts, takeovers] = await Promise.all([
    loadDesignParts(supabase, playlists),
    takeoversFor(supabase, emergency.active, panels, walls),
  ]);

  const now = new Date();
  const moment = localMoment(now, org.time_zone);
  const eyebrow = new Intl.DateTimeFormat("en-US", { timeZone: org.time_zone, weekday: "long", month: "long", day: "numeric" }).format(now);
  const firstName = ((profile?.full_name as string | null) ?? "").trim().split(/\s+/)[0];
  const title = `${greeting(Math.floor(moment.minutes / 60))}${firstName ? `, ${firstName}` : ""}`;

  // What each screen is on right now, in words, for the row under the stage.
  const nowOn = (p: (typeof panels)[number]) => {
    if (takeovers[p.id]) return { text: `Emergency: ${takeovers[p.id]!.label}`, tone: "danger" as const };
    const rule = activeRule(rulesForScreen(rows, p), moment);
    if (!rule) return { text: "Nothing planned", tone: "muted" as const };
    const list = playlists[rule.playlistId]?.name ?? "A playlist";
    return { text: rule.kind !== "default" && rule.name && rule.name !== list ? `${list} · ${rule.name}` : list, tone: "ok" as const };
  };

  // Screens hung side by side (a wall) stand together on the stage.
  const clusters: { key: string; name: string | null; members: typeof panels }[] = [];
  const placed = new Set<string>();
  for (const p of panels) {
    if (placed.has(p.id)) continue;
    const slot = p.slots[0];
    const wall = slot ? walls.find((w) => w.id === slot.groupId) : undefined;
    const members = wall
      ? panels
          .filter((q) => q.slots.some((s) => s.groupId === wall.id))
          .sort((a, b) => (a.slots.find((s) => s.groupId === wall.id)!.position - b.slots.find((s) => s.groupId === wall.id)!.position))
      : [p];
    members.forEach((m) => placed.add(m.id));
    clusters.push({ key: wall?.id ?? p.id, name: wall && members.length > 1 ? wall.name : null, members });
  }

  // Previews stand 230 px tall on the stage; wide screens get proportionally wider.
  const stageHeight = 230;
  const widthFor = (p: (typeof panels)[number]) => Math.min(360, Math.round((stageHeight * p.widthPx) / p.heightPx));

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-cloud">{eyebrow}</p>
          <h1 className="mt-1.5 text-[28px] font-bold leading-tight tracking-[-0.015em] sm:text-[36px]">{title}</h1>
        </div>
        <div className="hidden gap-2.5 sm:flex">
          <ButtonLink href={`/o/${slug}/schedule`} variant="secondary" className="min-h-12 px-5">Plan ahead</ButtonLink>
          <ButtonLink href={`/o/${slug}/playlists`} className="min-h-12 px-5">
            <PencilIcon />
            Change what&apos;s showing
          </ButtonLink>
        </div>
      </div>

      {/* Phone: the three everyday jobs as big buttons. */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:hidden">
        <Link
          href={`/o/${slug}/playlists`}
          className="col-span-2 flex min-h-[72px] items-center gap-4 rounded-2xl bg-cloud px-5 text-white shadow-[0_14px_28px_-16px_rgba(59,107,255,0.9)]"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15"><PencilIcon /></span>
          <span>
            <span className="block text-base font-semibold">Change what&apos;s showing</span>
            <span className="block text-[13px] text-white/80">Swap a graphic or a playlist now</span>
          </span>
        </Link>
        <Link href={`/o/${slug}/schedule`} className="flex min-h-[88px] flex-col justify-between rounded-2xl border border-line bg-midnight-2 p-4 shadow-[var(--shadow-card)]">
          <CalendarIcon />
          <span className="text-[15px] font-semibold">Plan ahead</span>
        </Link>
        <Link
          href={`/o/${slug}/emergency`}
          className={`flex min-h-[88px] flex-col justify-between rounded-2xl p-4 ${emergency.active ? "bg-danger text-white" : "bg-danger-soft text-danger-ink"}`}
        >
          <WarnIcon />
          <span className="text-[15px] font-semibold">{emergency.active ? "Emergency is on" : "Emergency"}</span>
        </Link>
      </div>

      <OfflineBanner slug={slug} alerts={alerts} names={new Map(panels.map((p) => [p.id, p.name]))} />
      {(pending.toReview > 0 || pending.mine > 0) && (
        <Link
          href={`/o/${slug}/approvals`}
          className="mb-6 flex items-center gap-3 rounded-2xl border border-violet/25 bg-violet/[0.07] px-4 py-3.5 text-sm hover:border-violet/50"
        >
          <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-violet px-2 text-xs font-bold text-white">
            {pending.toReview > 0 ? pending.toReview : pending.mine}
          </span>
          <span className="flex-1 text-snow">
            {pending.toReview > 0
              ? `${pending.toReview === 1 ? "A suggestion is" : "Suggestions are"} waiting for your OK.`
              : `${pending.mine === 1 ? "Your suggestion is" : "Your suggestions are"} waiting for an editor.`}
          </span>
          <span className="font-semibold text-violet-ink">{pending.toReview > 0 ? "Review" : "See status"} →</span>
        </Link>
      )}

      {panels && panels.length > 0 ? (
        <section className="overflow-hidden rounded-3xl border border-line bg-midnight-2 shadow-[var(--shadow-lift)]">
          <div className="relative">
            <div className="stage overflow-x-auto">
              <div className="mx-auto flex w-max min-w-full items-end justify-around gap-4 px-5 pt-12 pb-6 sm:gap-10 sm:px-10">
                {clusters.map((c) => (
                  <div key={c.key} className="flex flex-col items-center">
                    <div className="flex items-end gap-1">
                      {c.members.map((p) => (
                        <Link
                          key={p.id}
                          href={`/o/${slug}/panels/${p.id}`}
                          className="group relative flex w-[calc(var(--w)*0.5)] flex-col items-center sm:w-[var(--w)]"
                          aria-label={`${p.name}: open screen`}
                          title={p.name}
                          style={{ "--w": `${widthFor(p)}px` } as React.CSSProperties}
                        >
                          <PanelSimulator
                            widthPx={p.widthPx}
                            heightPx={p.heightPx}
                            timeZone={org.time_zone}
                            rules={rulesForScreen(rows, p)}
                            playlists={playlists}
                            slots={p.slots}
                            designParts={designParts}
                            takeover={takeovers[p.id] ?? null}
                            caption={false}
                            off={p.status === "offline"}
                            look="stage"
                            className="w-full transition group-hover:-translate-y-1"
                          />
                        </Link>
                      ))}
                    </div>
                    <span className="stage-floor-glow pointer-events-none -mt-2 h-5 w-[120%]" aria-hidden="true" />
                  </div>
                ))}
              </div>
            </div>
            <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-night">
              <span className="h-2 w-2 rounded-full bg-[#2E9A5B] shadow-[0_0_0_3px_rgba(46,154,91,0.18)]" />
              Live preview
            </span>
          </div>
          <ul className="grid border-t border-line sm:grid-cols-2 lg:[grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            {panels.map((p) => {
              const on = nowOn(p);
              const off = p.status === "offline";
              return (
                <li key={p.id} className={`border-b border-line last:border-b-0 sm:border-r ${off ? "bg-danger-soft/60" : ""}`}>
                  <Link href={`/o/${slug}/panels/${p.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-midnight-3/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[15px] font-bold tracking-[-0.01em]">{p.name}</span>
                      <span className={`mt-0.5 flex items-center gap-1.5 truncate text-[13px] ${off ? "font-semibold text-danger-ink" : on.tone === "danger" ? "font-semibold text-danger-ink" : "text-muted"}`}>
                        <span
                          className={`h-[7px] w-[7px] shrink-0 rounded-full ${off ? "bg-danger" : p.status === "online" ? "bg-[#2E9A5B]" : "bg-muted"}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{off ? "Offline" : on.text}</span>
                      </span>
                    </span>
                    <span className="text-muted" aria-hidden="true">›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <Card className="text-center">
          <div className="stage mx-auto mb-5 flex h-40 items-end justify-center rounded-2xl pb-5">
            <div className="h-28 w-16 rounded-[3px] bg-[#050505] shadow-[0_14px_26px_-8px_rgba(30,18,8,0.55)]" />
          </div>
          <p className="font-display text-lg font-bold">No screens yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Your Vistrel installer registers each screen before it ships. They&apos;ll appear here automatically.
          </p>
        </Card>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <QuickLink href={`/o/${slug}/library`} title="Library" text="Every graphic your team has made or uploaded." icon={<GridIcon />} />
        <QuickLink href={`/o/${slug}/create`} title="Create a graphic" text={`Start from a template in your ${words.org}'s colors.`} icon={<PencilIcon />} />
        <QuickLink href={`/o/${slug}/reports`} title="Reports" text="What played, where, and how often." icon={<BarsIcon />} />
      </div>
    </>
  );
}

function QuickLink({ href, title, text, icon }: { href: string; title: string; text: string; icon: React.ReactNode }) {
  return (
    <Link href={href} className="group flex items-start gap-3.5 rounded-2xl border border-line bg-midnight-2 p-4 shadow-[var(--shadow-card)] transition hover:border-cloud/40">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cloud/10 text-cloud">{icon}</span>
      <span>
        <span className="block text-[15px] font-semibold group-hover:text-cloud">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted">{text}</span>
      </span>
    </Link>
  );
}

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function PencilIcon() {
  return <svg {...svg}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>;
}
function CalendarIcon() {
  return <svg {...svg} className="text-cloud"><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
}
function WarnIcon() {
  return <svg {...svg}><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18h.01" /></svg>;
}
function GridIcon() {
  return <svg {...svg}><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></svg>;
}
function BarsIcon() {
  return <svg {...svg}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>;
}
