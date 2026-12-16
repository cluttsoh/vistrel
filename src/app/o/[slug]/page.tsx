import Link from "next/link";
import { PanelSimulator } from "@/components/panel-simulator";
import { ButtonLink, Card, PageHeader, StatusDot } from "@/components/ui";
import { loadDesignParts, loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import { loadEmergencyState, takeoversFor } from "@/lib/emergency/data";
import { loadWalls } from "@/lib/publish/walls-db";
import type { Wall } from "@/lib/schedule/walls";
import { loadOrg } from "@/lib/tenant";
import { OfflineBanner } from "@/components/offline-banner";
import { loadOpenAlerts } from "@/lib/health/data";
import { loadPendingCounts } from "@/lib/approvals/data";

// "Now playing": one card per screen, each a live simulator of what the
// schedule puts on it. Real panel snapshots arrive with the VNNOX integration.
export default async function TenantHome(props: PageProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, words, userId, canPublish } = await loadOrg(slug);

  const walls = await loadWalls(supabase, org.id).catch(() => [] as Wall[]);
  const [panels, rows, playlists, emergency, alerts, pending] = await Promise.all([
    loadScreens(supabase, org.id, walls),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
    loadEmergencyState(supabase, org.id),
    loadOpenAlerts(supabase, org.id),
    loadPendingCounts(supabase, org.id, userId, canPublish),
  ]);
  const [designParts, takeovers] = await Promise.all([
    loadDesignParts(supabase, playlists),
    takeoversFor(supabase, emergency.active, panels, walls),
  ]);

  return (
    <>
      <PageHeader title="Now playing" subtitle={`What's on every screen at your ${words.org}.`} />
      <OfflineBanner slug={slug} alerts={alerts} names={new Map(panels.map((p) => [p.id, p.name]))} />
      {(pending.toReview > 0 || pending.mine > 0) && (
        <Link
          href={`/o/${slug}/approvals`}
          className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-amber-400/60 bg-amber-400/10 px-4 py-3 text-sm hover:border-amber-300"
        >
          <span>
            {pending.toReview > 0
              ? `${pending.toReview} suggestion${pending.toReview === 1 ? " is" : "s are"} waiting for your approval.`
              : `${pending.mine} of your suggestion${pending.mine === 1 ? " is" : "s are"} waiting for an editor.`}
          </span>
          <span className="font-semibold text-amber-300">{pending.toReview > 0 ? "Review" : "See status"}</span>
        </Link>
      )}

      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <ButtonLink href={`/o/${slug}/playlists`} className="min-h-16 text-base">Change what&apos;s showing</ButtonLink>
        <ButtonLink href={`/o/${slug}/schedule`} variant="secondary" className="min-h-16 text-base">Plan ahead</ButtonLink>
        <ButtonLink href={`/o/${slug}/emergency`} variant="danger" className="min-h-16 text-base">
          {emergency.active ? "Emergency message is on" : "Emergency"}
        </ButtonLink>
      </div>

      {panels && panels.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {panels.map((p) => (
            <Card key={p.id} className="p-4">
              <div className="bg-gradient-to-b from-midnight-3 to-midnight px-6 pt-4 pb-1 -mx-4 -mt-4 mb-3 rounded-t-2xl">
                <PanelSimulator
                  widthPx={p.widthPx}
                  heightPx={p.heightPx}
                  timeZone={org.time_zone}
                  rules={rulesForScreen(rows, p)}
                  playlists={playlists}
                  slots={p.slots}
                  designParts={designParts}
                  takeover={takeovers[p.id] ?? null}
                  className="mx-auto max-w-[180px]"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Link href={`/o/${slug}/panels/${p.id}`} className="font-semibold hover:underline">
                    {p.name}
                  </Link>
                  <StatusDot status={p.status} />
                </div>
                <p className="text-xs text-muted">
                  {p.campus ?? `All ${words.site}s`} · {p.widthPx}×{p.heightPx}
                </p>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <p className="text-silver">No screens yet.</p>
          <p className="mt-1 text-sm text-muted">
            Your Vistrel installer registers each screen before it ships. They&apos;ll appear here automatically.
          </p>
        </Card>
      )}
    </>
  );
}
