import Link from "next/link";
import { ApprovalBadge, CampusTag } from "@/components/approval";
import { Card, Notice, PageHeader } from "@/components/ui";
import { campusName } from "@/lib/access";
import { signPaths } from "@/lib/content/data";
import { loadOrg } from "@/lib/tenant";
import { reviewMedia, reviewRequest, withdrawRequest } from "./actions";

type MediaRow = {
  id: string;
  title: string | null;
  kind: string;
  storage_path: string;
  campus_id: string | null;
  uploaded_by: string | null;
  approval_status: string;
  review_note: string | null;
  created_at: string;
  profiles: { email: string; full_name: string | null } | null;
};
type RequestRow = {
  id: string;
  campus_id: string | null;
  playlist_id: string | null;
  name: string;
  items: { media_id: string; duration_seconds?: number }[];
  base_updated_at: string | null;
  note: string | null;
  status: string;
  requested_by: string | null;
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  profiles: { email: string; full_name: string | null } | null;
};

const who = (p: { email: string; full_name: string | null } | null) => p?.full_name || p?.email || "Someone";
const when = (iso: string, tz: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function ApprovalsPage(props: PageProps<"/o/[slug]/approvals">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const param = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const { supabase, org, userId, canPublish, campuses, canEdit, supportMode } = await loadOrg(slug);

  const [mediaRes, requestRes] = await Promise.all([
    supabase
      .from("media")
      .select("id, title, kind, storage_path, campus_id, uploaded_by, approval_status, review_note, created_at, profiles!media_uploaded_by_fkey(email, full_name)")
      .eq("org_id", org.id)
      .in("approval_status", ["pending", "rejected"])
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("content_requests")
      .select("id, campus_id, playlist_id, name, items, base_updated_at, note, status, requested_by, review_note, created_at, reviewed_at, profiles!content_requests_requested_by_fkey(email, full_name)")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (mediaRes.error || requestRes.error) {
    return (
      <>
        <PageHeader title="Approvals" subtitle="Volunteers suggest graphics and playlist changes; editors approve them." />
        <Notice tone="warn">Approvals turn on after the pending database update is applied.</Notice>
      </>
    );
  }
  const media = (mediaRes.data ?? []) as unknown as MediaRow[];
  const requests = (requestRes.data ?? []) as unknown as RequestRow[];

  const reviewMediaRows = media.filter((m) => m.approval_status === "pending" && canPublish(m.campus_id) && m.uploaded_by !== userId);
  const reviewRequests = requests.filter((r) => r.status === "pending" && canPublish(r.campus_id) && r.requested_by !== userId);
  const myMedia = media.filter((m) => m.uploaded_by === userId);
  const myRequests = requests.filter((r) => r.requested_by === userId).slice(0, 20);

  // Current playlists and slides, to show what a request would change.
  const playlistIds = [...new Set(reviewRequests.map((r) => r.playlist_id).filter(Boolean) as string[])];
  const [{ data: playlists }, { data: currentItems }] = await Promise.all([
    playlistIds.length
      ? supabase.from("playlists").select("id, name, updated_at").in("id", playlistIds)
      : Promise.resolve({ data: [] as { id: string; name: string; updated_at: string }[] }),
    playlistIds.length
      ? supabase.from("playlist_items").select("playlist_id, media_id").in("playlist_id", playlistIds).order("position")
      : Promise.resolve({ data: [] as { playlist_id: string; media_id: string }[] }),
  ]);
  const playlistById = new Map((playlists ?? []).map((p) => [p.id as string, p]));
  const proposedIds = reviewRequests.flatMap((r) => r.items.map((i) => i.media_id));
  const currentIds = (currentItems ?? []).map((i) => i.media_id as string);
  const thumbIds = [...new Set([...proposedIds, ...currentIds])];
  const { data: thumbs } = thumbIds.length
    ? await supabase.from("media").select("id, storage_path, kind, title, approval_status").in("id", thumbIds)
    : { data: [] as { id: string; storage_path: string; kind: string; title: string | null; approval_status: string }[] };
  const thumbById = new Map((thumbs ?? []).map((t) => [t.id as string, t]));
  const urls = await signPaths(supabase, [
    ...media.map((m) => m.storage_path),
    ...(thumbs ?? []).map((t) => t.storage_path as string),
  ]);
  const hasCampuses = campuses.length > 0;
  const place = (id: string | null) => campusName(campuses, id, "Shared");
  const approver = canEdit || supportMode === "assist";

  const Strip = ({ ids }: { ids: string[] }) => (
    <div className="flex gap-1 overflow-x-auto pb-1">
      {ids.length === 0 && <span className="text-xs text-muted">No slides</span>}
      {ids.map((id, i) => {
        const t = thumbById.get(id);
        const url = t ? urls.get(t.storage_path as string) : undefined;
        return (
          <div key={`${id}-${i}`} className="relative h-16 w-9 shrink-0 overflow-hidden rounded bg-black" title={(t?.title as string) ?? ""}>
            {url && t?.kind === "image" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="" className="h-full w-full object-cover" />
            )}
            {url && t?.kind === "video" && <video src={url} className="h-full w-full object-cover" muted preload="metadata" />}
            {t?.approval_status === "pending" && <span className="absolute inset-x-0 bottom-0 bg-amber-400 text-center text-[8px] font-bold text-night">NEW</span>}
          </div>
        );
      })}
    </div>
  );

  const NoteField = ({ placeholder }: { placeholder: string }) => (
    <input
      name="note"
      maxLength={500}
      placeholder={placeholder}
      aria-label="Note"
      className="min-h-10 min-w-0 flex-1 rounded-md border border-line bg-midnight px-2 text-sm text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
    />
  );

  return (
    <>
      <PageHeader title="Approvals" subtitle="Volunteers suggest graphics and playlist changes; editors approve them before they reach screens. Emergency messages never wait." />
      {param("error") && <div className="mb-4"><Notice tone="error">{param("error")}</Notice></div>}
      {param("notice") && <div className="mb-4"><Notice>{param("notice")}</Notice></div>}

      {approver && (
        <section className="mb-10 space-y-4">
          <h2 className="text-lg font-semibold">Waiting for you</h2>
          {reviewMediaRows.length === 0 && reviewRequests.length === 0 && (
            <Card><p className="text-sm text-muted">Nothing waiting. New suggestions show up here, and on your home page.</p></Card>
          )}

          {reviewRequests.map((r) => {
            const current = r.playlist_id ? playlistById.get(r.playlist_id) : undefined;
            const changedSince = current && r.base_updated_at && new Date(current.updated_at as string) > new Date(r.base_updated_at);
            return (
              <Card key={r.id} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{r.playlist_id ? `Changes to “${current?.name ?? r.name}”` : `New playlist “${r.name}”`}</p>
                  {hasCampuses && <CampusTag label={place(r.campus_id)} />}
                </div>
                <p className="text-xs text-muted">
                  From {who(r.profiles)} · {when(r.created_at, org.time_zone)}
                  {r.playlist_id && r.name !== current?.name ? ` · renames it to “${r.name}”` : ""}
                </p>
                {r.note && <p className="text-sm text-silver">“{r.note}”</p>}
                {changedSince && <Notice tone="warn">The playlist was changed after this was sent. Approving replaces it with this version.</Notice>}
                {r.playlist_id && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Now</p>
                    <Strip ids={(currentItems ?? []).filter((i) => i.playlist_id === r.playlist_id).map((i) => i.media_id as string)} />
                  </div>
                )}
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{r.playlist_id ? "Suggested" : "Slides"}</p>
                  <Strip ids={r.items.map((i) => i.media_id)} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form action={reviewRequest}>
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="id" value={r.id} />
                    <button name="decision" value="approve" className="min-h-10 rounded-md bg-cloud px-4 text-sm font-semibold text-white">
                      Approve and publish
                    </button>
                  </form>
                  <form action={reviewRequest} className="flex min-w-64 flex-1 gap-2">
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="id" value={r.id} />
                    <NoteField placeholder="What should change?" />
                    <button name="decision" value="reject" className="min-h-10 rounded-md border border-line px-3 text-sm hover:border-red-400">
                      Send back
                    </button>
                  </form>
                  {r.playlist_id && (
                    <Link href={`/o/${slug}/playlists/${r.playlist_id}`} className="text-sm text-cloud hover:underline">Open playlist</Link>
                  )}
                </div>
              </Card>
            );
          })}

          {reviewMediaRows.length > 0 && (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {reviewMediaRows.map((m) => {
                const url = urls.get(m.storage_path);
                return (
                  <li key={m.id}>
                    <Card className="overflow-hidden p-0">
                      <div className="flex aspect-[4/5] items-center justify-center bg-midnight-3 p-3">
                        {url && m.kind === "video" ? (
                          <video src={url} className="max-h-full max-w-full rounded-[3px] object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" muted playsInline controls preload="metadata" />
                        ) : url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={m.title ?? ""} className="max-h-full max-w-full rounded-[3px] object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" />
                        ) : (
                          <span className="text-xs text-muted">File missing</span>
                        )}
                      </div>
                      <div className="space-y-2 p-3">
                        <p className="truncate text-sm font-semibold">{m.title ?? "Untitled"}</p>
                        <p className="text-xs text-muted">{who(m.profiles)} · {when(m.created_at, org.time_zone)}</p>
                        {hasCampuses && <CampusTag label={place(m.campus_id)} />}
                        <form action={reviewMedia}>
                          <input type="hidden" name="slug" value={slug} />
                          <input type="hidden" name="id" value={m.id} />
                          <button name="decision" value="approve" className="min-h-10 w-full rounded-md bg-cloud text-sm font-semibold text-white">
                            Approve
                          </button>
                        </form>
                        <form action={reviewMedia} className="flex gap-1">
                          <input type="hidden" name="slug" value={slug} />
                          <input type="hidden" name="id" value={m.id} />
                          <NoteField placeholder="What to fix" />
                          <button name="decision" value="reject" className="min-h-10 rounded-md border border-line px-2 text-xs hover:border-red-400">
                            Send back
                          </button>
                        </form>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Your submissions</h2>
        {myMedia.length === 0 && myRequests.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">
              {approver
                ? "Your own work goes live directly."
                : "Nothing yet. Upload graphics in the Library, or open a playlist to suggest changes."}
            </p>
          </Card>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {myRequests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="min-w-40 flex-1">
                    <span className="font-medium">{r.playlist_id ? `Playlist “${r.name}”` : `New playlist “${r.name}”`}</span>
                    <span className="block text-xs text-muted">Sent {when(r.created_at, org.time_zone)}</span>
                    {r.review_note && <span className="block text-xs text-red-300">Editor&apos;s note: {r.review_note}</span>}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                      r.status === "pending"
                        ? "bg-amber-400/90 text-night"
                        : r.status === "approved"
                          ? "bg-emerald-600 text-white"
                          : r.status === "rejected"
                            ? "bg-red-700 text-white"
                            : "border border-line text-muted"
                    }`}
                  >
                    {r.status === "pending" ? "Waiting" : r.status === "approved" ? "Approved" : r.status === "rejected" ? "Needs changes" : "Withdrawn"}
                  </span>
                  {r.status === "pending" && (
                    <form action={withdrawRequest}>
                      <input type="hidden" name="slug" value={slug} />
                      <input type="hidden" name="id" value={r.id} />
                      <button className="min-h-9 text-xs text-muted hover:text-snow">Withdraw</button>
                    </form>
                  )}
                  {r.playlist_id && (
                    <Link href={`/o/${slug}/playlists/${r.playlist_id}`} className="text-xs text-cloud hover:underline">Open</Link>
                  )}
                </li>
              ))}
              {myMedia.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                  <span className="min-w-40 flex-1">
                    <span className="font-medium">Graphic “{m.title ?? "Untitled"}”</span>
                    <span className="block text-xs text-muted">Added {when(m.created_at, org.time_zone)}</span>
                    {m.review_note && <span className="block text-xs text-red-300">Editor&apos;s note: {m.review_note}</span>}
                  </span>
                  <ApprovalBadge status={m.approval_status} note={m.review_note} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </>
  );
}
