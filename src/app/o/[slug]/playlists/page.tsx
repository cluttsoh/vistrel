import { CampusTag } from "@/components/approval";
import { Button, ButtonLink, Card, PageHeader, Select } from "@/components/ui";
import { campusName, usableAt } from "@/lib/access";
import { loadPlaylists } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import Link from "next/link";
import { createPlaylist } from "./actions";

function formatLength(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
}

export default async function PlaylistsPage(props: PageProps<"/o/[slug]/playlists">) {
  const { slug } = await props.params;
  const { supabase, org, canEdit, needsApproval, campuses, homeCampusId, publishPlaces } = await loadOrg(slug);

  const [playlists, { data: schedules }, placesRes, requestsRes] = await Promise.all([
    loadPlaylists(supabase, org.id),
    supabase.from("schedules").select("playlist_id, kind").eq("org_id", org.id),
    supabase.from("playlists").select("id, campus_id, shared_across_campuses").eq("org_id", org.id),
    supabase.from("content_requests").select("playlist_id").eq("org_id", org.id).eq("status", "pending"),
  ]);
  const place = new Map(
    (placesRes.error ? [] : (placesRes.data ?? [])).map((p) => [
      p.id as string,
      { campusId: (p.campus_id as string | null) ?? null, shared: Boolean(p.shared_across_campuses) },
    ]),
  );
  const waiting = new Map<string, number>();
  for (const r of requestsRes.error ? [] : (requestsRes.data ?? [])) {
    if (r.playlist_id) waiting.set(r.playlist_id as string, (waiting.get(r.playlist_id as string) ?? 0) + 1);
  }
  const hasCampuses = campuses.length > 0;
  // Campus members see what their screens can play first: their campus and shared.
  const mineFirst = (id: string) => {
    const p = place.get(id);
    return p && usableAt(p.campusId, p.shared, homeCampusId) ? 0 : 1;
  };
  const list = Object.values(playlists).sort((a, b) => mineFirst(a.id) - mineFirst(b.id) || a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Playlists" subtitle="Slides that rotate on a screen, each for as long as you choose." />

      {canEdit && (
        <Card className="mb-6">
          <form action={createPlaylist} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="slug" value={slug} />
            <label className="block min-w-60 flex-1 text-sm">
              <span className="mb-1 block font-medium text-silver">New playlist</span>
              <input
                name="name"
                placeholder="Sunday morning, Christmas Eve, Welcome…"
                className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
              />
            </label>
            {hasCampuses && publishPlaces.length > 1 && (
              <div className="min-w-48">
                <Select label="For" name="campus_id" defaultValue={homeCampusId ?? ""}>
                  {publishPlaces.map((id) => (
                    <option key={id ?? "shared"} value={id ?? ""}>{campusName(campuses, id, "Every campus (shared)")}</option>
                  ))}
                </Select>
              </div>
            )}
            {hasCampuses && publishPlaces.length === 1 && <input type="hidden" name="campus_id" value={publishPlaces[0] ?? ""} />}
            <Button>Create playlist</Button>
          </form>
        </Card>
      )}

      {needsApproval && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-silver">
            Open any playlist to suggest changes, or start a new one. An editor approves them before they go on screens.
          </p>
          <ButtonLink href={`/o/${slug}/playlists/new`} variant="secondary">Suggest a new playlist</ButtonLink>
        </Card>
      )}

      {list.length === 0 ? (
        <Card>
          <p className="text-silver">No playlists yet.</p>
          <p className="mt-1 text-sm text-muted">A playlist is a set of graphics that take turns on a screen.</p>
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const length = p.slides.reduce((sum, s) => sum + s.durationSeconds, 0);
            const plans = (schedules ?? []).filter((s) => s.playlist_id === p.id);
            const isDefault = plans.some((s) => s.kind === "default");
            return (
              <li key={p.id}>
                <Link href={`/o/${slug}/playlists/${p.id}`} className="block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-cloud">
                  <Card className="flex gap-4 transition hover:border-cloud">
                    <div className="flex h-24 w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-md bg-black">
                      {p.slides[0]?.kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.slides[0].url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-[10px] text-muted">{p.slides.length ? "Video" : "Empty"}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="mt-1 text-xs text-muted">
                        {p.slides.length} slide{p.slides.length === 1 ? "" : "s"} · loops every {formatLength(length)}
                      </p>
                      {(hasCampuses || waiting.get(p.id)) && (
                        <p className="mt-1 flex flex-wrap gap-1">
                          {hasCampuses && place.has(p.id) && (
                            <CampusTag
                              label={campusName(campuses, place.get(p.id)!.campusId, "Every campus")}
                              shared={place.get(p.id)!.shared}
                            />
                          )}
                          {waiting.get(p.id) ? (
                            <span className="rounded bg-amber-400/90 px-1.5 py-0.5 text-[11px] font-semibold text-midnight">
                              {waiting.get(p.id)} suggested change{waiting.get(p.id) === 1 ? "" : "s"}
                            </span>
                          ) : null}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-muted">
                        {isDefault ? "Default on a screen" : plans.length ? `In ${plans.length} plan${plans.length === 1 ? "" : "s"}` : "Not scheduled yet"}
                      </p>
                    </div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
