import Link from "next/link";
import { ApprovalBadge, CampusTag } from "@/components/approval";
import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { campusName, usableAt } from "@/lib/access";
import { loadScreens, signPaths } from "@/lib/content/data";
import { screenSizes } from "@/lib/content/sizes";
import { loadWalls } from "@/lib/publish/walls-db";
import { wallGeometry, type Wall } from "@/lib/schedule/walls";
import { loadOrg } from "@/lib/tenant";
import { deleteMedia, renameMedia, setMediaPlace } from "./actions";
import { reviewMedia } from "../approvals/actions";
import { ConfirmButton } from "@/components/confirm-button";
import { Uploader, type SizeOption } from "./uploader";
import { CanvaRefreshButton } from "./canva/refresh-button";

export default async function LibraryPage(props: PageProps<"/o/[slug]/library">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const param = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const { supabase, org, userId, canUpload, canPublish, campuses, homeCampusId, uploadPlaces, publishPlaces, needsApproval } =
    await loadOrg(slug);

  const COLUMNS = "id, title, kind, storage_path, width_px, height_px, duration_ms, bytes, uploaded_by, created_at, campus_id, shared_across_campuses";
  type Row = {
    id: string; title: string | null; kind: string; storage_path: string; width_px: number | null; height_px: number | null;
    duration_ms: number | null; bytes: number | null; uploaded_by: string | null; created_at: string;
    campus_id: string | null; shared_across_campuses: boolean; design_id: string | null;
    approval_status: string; review_note: string | null;
    canva_design_id: string | null; canva_page: number | null; canva_fit: string | null; canva_synced_at: string | null;
  };
  const read = (cols: string) => supabase.from("media").select(cols).eq("org_id", org.id).order("created_at", { ascending: false });
  const [{ data: media }, screens, { data: usage }, walls] = await Promise.all([
    read(`${COLUMNS}, design_id, approval_status, review_note, canva_design_id, canva_page, canva_fit, canva_synced_at`).then(async (canva) => {
      if (!canva.error) return { data: (canva.data ?? []) as unknown as Row[] };
      // Until the Canva update is applied, read without its columns.
      const res = await read(`${COLUMNS}, design_id, approval_status, review_note`);
      const noCanva = { canva_design_id: null, canva_page: null, canva_fit: null, canva_synced_at: null };
      if (!res.error) return { data: ((res.data ?? []) as unknown as Row[]).map((m) => ({ ...m, ...noCanva })) };
      // Until the approvals (or designs) update is applied, read what exists.
      const older = await read(`${COLUMNS}, design_id`);
      const base = older.error ? await read(COLUMNS) : older;
      return {
        data: ((base.data ?? []) as unknown as Row[]).map((m) => ({ ...m, design_id: m.design_id ?? null, approval_status: "approved", review_note: null, ...noCanva })),
      };
    }),
    loadScreens(supabase, org.id),
    supabase.from("playlist_items").select("media_id").eq("org_id", org.id),
    loadWalls(supabase, org.id).catch(() => [] as Wall[]),
  ]);
  const urls = await signPaths(supabase, (media ?? []).map((m) => m.storage_path));
  const uses = new Map<string, number>();
  for (const u of usage ?? []) uses.set(u.media_id, (uses.get(u.media_id) ?? 0) + 1);

  const sizes: SizeOption[] = screenSizes(screens);
  // Screens side by side: one wide picture, split for each screen in Create.
  for (const w of walls) {
    if (w.members.length < 2 || w.members.some((m) => m.heightPx !== w.members[0].heightPx)) continue;
    const g = wallGeometry(w);
    sizes.push({
      label: `${w.name}: ${w.members.length} screens side by side (${g.widthPx}×${g.heightPx})`,
      widthPx: g.widthPx,
      heightPx: g.heightPx,
      groupKey: `g:${w.id}`,
      parts: w.members.length,
    });
  }

  // Multisite: filter by campus. "mine" = shared library plus your own campus.
  const hasCampuses = campuses.length > 0;
  const filter = param("campus") || (hasCampuses && homeCampusId ? "mine" : "all");
  const shown = (media ?? []).filter((m) => {
    if (filter === "all") return true;
    if (filter === "mine") return usableAt(m.campus_id, m.shared_across_campuses, homeCampusId);
    if (filter === "shared") return m.campus_id === null || m.shared_across_campuses;
    if (filter === "waiting") return m.approval_status !== "approved";
    return m.campus_id === filter;
  });
  const waiting = (media ?? []).filter((m) => m.approval_status === "pending").length;
  const tabs = [
    ...(hasCampuses && homeCampusId ? [{ key: "mine", label: `${campusName(campuses, homeCampusId)} + shared` }] : []),
    { key: "all", label: "Everything" },
    ...(hasCampuses ? [{ key: "shared", label: "Shared library" }, ...campuses.map((c) => ({ key: c.id, label: c.name }))] : []),
    ...(waiting > 0 ? [{ key: "waiting", label: `Waiting (${waiting})` }] : []),
  ];
  const placeLabel = (id: string | null) => campusName(campuses, id);

  return (
    <>
      <PageHeader
        title="Library"
        subtitle="Your graphics and videos, sized for your screens."
        action={
          <div className="flex gap-2">
            <ButtonLink href={`/o/${slug}/create`}>Create a graphic</ButtonLink>
            {canUpload && (
              <ButtonLink href={`/o/${slug}/library/canva`} variant="secondary">Import from Canva</ButtonLink>
            )}
            <ButtonLink href={`/o/${slug}/playlists`} variant="secondary">Playlists</ButtonLink>
          </div>
        }
      />

      {canUpload && (
        <Card className="mb-6">
          <Uploader
            slug={slug}
            orgId={org.id}
            sizes={sizes}
            places={hasCampuses ? uploadPlaces.map((id) => ({ id, label: placeLabel(id) })) : []}
            defaultPlace={homeCampusId}
            needsApproval={needsApproval}
          />
        </Card>
      )}

      {param("error") && <div className="mb-4"><Notice tone="error">{param("error")}</Notice></div>}
      {param("notice") && <div className="mb-4"><Notice>{param("notice")}</Notice></div>}

      {tabs.length > 1 && (
        <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={`/o/${slug}/library?campus=${t.key}`}
              className={`min-h-9 content-center rounded-full border px-3 text-sm ${
                filter === t.key ? "border-cloud bg-cloud/10 text-snow" : "border-line text-muted hover:text-snow"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}

      {shown.length === 0 ? (
        <Card>
          <p className="text-silver">No graphics yet.</p>
          <p className="mt-1 text-sm text-muted">Upload a welcome slide, directions or this week&apos;s announcements to get started.</p>
        </Card>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((m) => {
            const url = urls.get(m.storage_path);
            const mayPublish = canPublish(m.campus_id);
            const canChange = mayPublish || m.uploaded_by === userId;
            const count = uses.get(m.id) ?? 0;
            return (
              <li key={m.id}>
                <Card className="overflow-hidden p-0">
                  <div className="relative flex aspect-[4/5] items-center justify-center bg-midnight-3 p-4">
                    {url && m.kind === "video" ? (
                      <video src={url} className="max-h-full max-w-full rounded-[3px] bg-black object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" muted playsInline preload="metadata" />
                    ) : url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt={m.title ?? ""} className="max-h-full max-w-full rounded-[3px] object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" loading="lazy" />
                    ) : (
                      <span className="text-xs text-muted">File missing</span>
                    )}
                    <span className="absolute bottom-2 left-2">
                      <ApprovalBadge status={m.approval_status} note={m.review_note} />
                    </span>
                    {m.kind === "video" && (
                      <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
                        Video{m.duration_ms ? ` · ${Math.round(m.duration_ms / 1000)}s` : ""}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2 p-3">
                    {canChange ? (
                      <form action={renameMedia} className="flex gap-1">
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <input
                          name="title"
                          defaultValue={m.title ?? ""}
                          aria-label="Name"
                          placeholder="Untitled"
                          className="min-h-9 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 text-sm font-semibold hover:border-line focus:border-cloud focus:outline-none"
                        />
                        <button className="rounded-md px-2 text-xs text-muted hover:text-snow">Save</button>
                      </form>
                    ) : (
                      <p className="truncate text-sm font-semibold">{m.title ?? "Untitled"}</p>
                    )}
                    <p className="text-xs text-muted">
                      {m.width_px && m.height_px ? `${m.width_px}×${m.height_px}` : "Size unknown"}
                      {m.bytes ? ` · ${(m.bytes / 1024 / 1024).toFixed(1)} MB` : ""}
                      {count > 0 ? ` · in ${count} playlist slide${count === 1 ? "" : "s"}` : ""}
                    </p>
                    {hasCampuses && <CampusTag label={placeLabel(m.campus_id)} shared={m.shared_across_campuses} />}
                    {m.approval_status === "rejected" && m.review_note && (
                      <p className="text-xs text-red-300">Editor&apos;s note: {m.review_note}</p>
                    )}
                    {m.approval_status === "pending" && mayPublish && (
                      <form action={reviewMedia} className="flex gap-2">
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="return" value={`/o/${slug}/library`} />
                        <button name="decision" value="approve" className="min-h-9 rounded-lg bg-cloud px-3 text-xs font-semibold text-white">
                          Approve
                        </button>
                        <Link href={`/o/${slug}/approvals`} className="min-h-9 content-center text-xs text-muted hover:text-snow">
                          Review…
                        </Link>
                      </form>
                    )}
                    {hasCampuses && mayPublish && (
                      <details className="text-xs">
                        <summary className="min-h-9 cursor-pointer content-center text-muted hover:text-snow">Campus</summary>
                        <form action={setMediaPlace} className="mt-2 space-y-2">
                          <input type="hidden" name="slug" value={slug} />
                          <input type="hidden" name="id" value={m.id} />
                          <select
                            name="campus_id"
                            defaultValue={m.campus_id ?? ""}
                            aria-label="Belongs to"
                            className="min-h-9 w-full rounded-md border border-line bg-midnight px-2"
                          >
                            {publishPlaces.map((id) => <option key={id ?? "shared"} value={id ?? ""}>{placeLabel(id)}</option>)}
                          </select>
                          <label className="flex items-center gap-2">
                            <input type="checkbox" name="shared" defaultChecked={m.shared_across_campuses} />
                            Every campus may use it
                          </label>
                          <button className="min-h-9 rounded-md border border-line px-3 hover:border-cloud">Save</button>
                        </form>
                      </details>
                    )}
                    {m.design_id && (
                      <Link href={`/o/${slug}/create/${m.design_id}`} className="block min-h-9 content-center text-xs font-medium text-cloud hover:underline">
                        Edit design
                      </Link>
                    )}
                    {m.canva_design_id && canChange && (
                      <CanvaRefreshButton
                        slug={slug}
                        orgId={org.id}
                        mediaId={m.id}
                        designId={m.canva_design_id}
                        page={m.canva_page}
                        kind={m.kind === "video" ? "video" : "image"}
                        fit={(m.canva_fit as "fill" | "fit" | "original" | null) ?? "fill"}
                        widthPx={m.width_px}
                        heightPx={m.height_px}
                        syncedAt={m.canva_synced_at}
                      />
                    )}
                    {canChange && (
                      <form action={deleteMedia}>
                        <input type="hidden" name="slug" value={slug} />
                        <input type="hidden" name="id" value={m.id} />
                        <ConfirmButton
                          message={
                            count > 0
                              ? `This graphic is used in ${count} playlist slide${count === 1 ? "" : "s"}. Delete it and take it off those playlists?`
                              : "Delete this graphic?"
                          }
                        >
                          Delete
                        </ConfirmButton>
                      </form>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
