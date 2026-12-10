import Link from "next/link";
import { PanelSimulator } from "@/components/panel-simulator";
import { ButtonLink, Card, PageHeader, StatusDot } from "@/components/ui";
import { loadPlaylists, loadScheduleRows, loadScreens, rulesForScreen } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";

// "Now playing": one card per screen, each a live simulator of what the
// schedule puts on it. Real panel snapshots arrive with the VNNOX integration.
export default async function TenantHome(props: PageProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, words } = await loadOrg(slug);

  const [panels, rows, playlists] = await Promise.all([
    loadScreens(supabase, org.id),
    loadScheduleRows(supabase, org.id),
    loadPlaylists(supabase, org.id),
  ]);

  return (
    <>
      <PageHeader title="Now playing" subtitle={`What's on every screen at your ${words.org}.`} />

      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <ButtonLink href={`/o/${slug}/playlists`} className="min-h-16 text-base">Change what&apos;s showing</ButtonLink>
        <ButtonLink href={`/o/${slug}/schedule`} variant="secondary" className="min-h-16 text-base">Plan ahead</ButtonLink>
        <span
          title="Emergency messages arrive in a later build step"
          className="inline-flex min-h-16 cursor-not-allowed items-center justify-center rounded-lg bg-red-600/40 px-4 text-base font-semibold text-white/70"
        >
          Emergency
        </span>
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
