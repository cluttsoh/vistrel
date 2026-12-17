import { Card, Notice, PageHeader } from "@/components/ui";
import { loadScreens, signPaths } from "@/lib/content/data";
import { loadEmergencyState } from "@/lib/emergency/data";
import { emergencyOutputs } from "@/lib/emergency/targets";
import { loadWalls } from "@/lib/publish/walls-db";
import type { Wall } from "@/lib/schedule/walls";
import { loadOrg } from "@/lib/tenant";
import { EmergencyConsole } from "./console";

export default async function EmergencyPage(props: PageProps<"/o/[slug]/emergency">) {
  const { slug } = await props.params;
  const { supabase, org, canEdit, canPublish, words } = await loadOrg(slug);

  const walls = await loadWalls(supabase, org.id).catch(() => [] as Wall[]);
  const [screens, state, { data: places }] = await Promise.all([
    loadScreens(supabase, org.id, walls),
    loadEmergencyState(supabase, org.id),
    supabase.from("panels").select("id, campus_id").eq("org_id", org.id),
  ]);
  // Campus editors send to (and end alerts on) their own campus's screens only.
  const campusOf = new Map((places ?? []).map((p) => [p.id as string, (p.campus_id as string | null) ?? null]));
  const mine = (panelId: string) => canPublish(campusOf.get(panelId) ?? null);
  const outputs = emergencyOutputs(screens, walls).filter((o) => o.panelIds.every(mine));

  const active = state.active;
  // Screens since moved to another church don't count.
  const canEnd = !active || active.panelIds.filter((id) => campusOf.has(id)).every(mine);
  const activeUrls = active ? await signPaths(supabase, Object.values(active.images).map((i) => i.path)) : new Map<string, string>();
  const activeImages: Record<string, string> = {};
  if (active) {
    for (const [key, img] of Object.entries(active.images)) {
      const url = activeUrls.get(img.path);
      if (url) activeImages[key] = url;
    }
  }

  return (
    <>
      <PageHeader
        title="Emergency message"
        subtitle={`Takes over ${outputs.length > 1 ? "every screen" : "your screen"} within about a minute, ahead of anything planned, until you end it.`}
      />
      {!state.ready && (
        <div className="mb-4">
          <Notice tone="warn">
            Emergency messages need a one-time database update before they can be sent. You can look around, but the
            button stays off until it&apos;s done.
          </Notice>
        </div>
      )}
      {active && !canEnd && (
        <div className="mb-4">
          <Notice tone="warn">
            This emergency message covers screens at another {words.site}. Only their editors, or your church-wide staff, can end or
            change it. If anyone is in danger, call 911 first.
          </Notice>
        </div>
      )}
      {screens.length === 0 || outputs.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            {screens.length === 0 ? `No screens are assigned to your ${words.org} yet.` : `None of the screens are at your ${words.site}.`}
          </p>
        </Card>
      ) : (
        <EmergencyConsole
          slug={slug}
          orgId={org.id}
          orgName={org.name}
          timeZone={org.time_zone}
          canEdit={canEdit && state.ready && canEnd}
          outputs={outputs}
          active={
            active
              ? {
                  id: active.id,
                  name: active.name,
                  headline: active.headline,
                  message: active.message,
                  startedAt: active.startedAt,
                  endsAt: active.endsAt,
                  startedBy: active.startedBy,
                  sentTo: active.sentTo,
                  images: activeImages,
                }
              : null
          }
        />
      )}
    </>
  );
}
