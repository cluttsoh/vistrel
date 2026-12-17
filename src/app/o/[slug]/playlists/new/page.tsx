import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { campusName } from "@/lib/access";
import { pickableMedia } from "@/lib/approvals/library";
import { DEFAULT_SIZE, loadScreens } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import { PlaylistEditor } from "../[id]/editor";

// Contributors start a new playlist here; it's created when an editor approves it.
export default async function NewPlaylistPage(props: PageProps<"/o/[slug]/playlists/new">) {
  const { slug } = await props.params;
  const { supabase, org, userId, canUpload, needsApproval, campuses, homeCampusId, uploadPlaces } = await loadOrg(slug);
  if (!canUpload || !needsApproval) redirect(`/o/${slug}/playlists`);

  // A new playlist's graphics must be usable at its campus; offer the home campus's.
  const campusId = homeCampusId;
  const [library, screens] = await Promise.all([
    pickableMedia(supabase, org.id, campusId, { includeOwnPendingOf: userId }),
    loadScreens(supabase, org.id),
  ]);
  const sizes = screens.length
    ? screens.map((s) => ({ label: s.name, widthPx: s.widthPx, heightPx: s.heightPx }))
    : [{ label: "Portrait poster", ...DEFAULT_SIZE }];
  const choices = campuses.length > 0
    ? [campusId, ...uploadPlaces.filter((p) => p !== campusId)].map((id) => ({ id, label: campusName(campuses, id, "Every campus") }))
    : [];

  return (
    <>
      <PageHeader crumbs={[{ label: "Playlists", href: `/o/${slug}/playlists` }]} title="Suggest a new playlist" subtitle="Pick graphics and the order. An editor approves it before it can go on screens." />
      <PlaylistEditor
        slug={slug}
        playlistId={null}
        initialName=""
        initialSlides={[]}
        library={library}
        sizes={sizes}
        timeZone={org.time_zone}
        mode="propose"
        campusChoices={choices}
      />
    </>
  );
}
