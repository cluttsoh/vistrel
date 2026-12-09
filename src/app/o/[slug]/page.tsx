import { ButtonLink, Card, PageHeader, StatusDot } from "@/components/ui";
import { loadOrg } from "@/lib/tenant";

// "Now playing": one card per screen. Live thumbnails arrive with snapshots.
export default async function TenantHome(props: PageProps<"/o/[slug]">) {
  const { slug } = await props.params;
  const { supabase, org, words } = await loadOrg(slug);

  const { data: panels } = await supabase
    .from("panels")
    .select("id, friendly_name, serial_number, status, width_px, height_px, last_seen_at, campuses(name)")
    .eq("org_id", org.id)
    .order("friendly_name");

  return (
    <>
      <PageHeader title="Now playing" subtitle={`What's on every screen at your ${words.org}.`} />

      <div className="mb-8 grid gap-3 sm:grid-cols-3">
        <ButtonLink href={`/o/${slug}/library`} className="min-h-16 text-base">Change what&apos;s showing</ButtonLink>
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
            <Card key={p.id} className="overflow-hidden p-0">
              <div className="flex aspect-[3/4] items-center justify-center bg-gradient-to-b from-midnight-3 to-midnight text-xs uppercase tracking-widest text-muted">
                Live picture coming soon
              </div>
              <div className="space-y-1 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{p.friendly_name ?? p.serial_number}</span>
                  <StatusDot status={p.status as "online" | "offline" | "unknown"} />
                </div>
                <p className="text-xs text-muted">
                  {(p.campuses as unknown as { name: string } | null)?.name ?? `All ${words.site}s`}
                  {p.width_px && p.height_px ? ` · ${p.width_px}×${p.height_px}` : ""}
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
