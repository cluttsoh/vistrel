"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queueScreenUpdate } from "@/lib/content/data";
import { accessToken, CanvaError, canvaConfig, disconnect, getDesign, getExport, startExport } from "@/lib/canva/client";
import { cleanPages, importTitle, mp4Format, pngFormat, type Fit, type ImportKind } from "@/lib/canva/plan";
import { sign, verify } from "@/lib/canva/seal";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

// Canva import, in three steps the browser drives (so no single server call
// runs long):
//   1. startCanvaImport  asks Canva to export the design, returns a signed ticket.
//   2. collectCanvaImport polls; when Canva is done, the server copies the
//      files into the church's storage folder (pictures to a temporary spot).
//   3. finishCanvaImport  after the browser has sized each picture to the
//      screen (same code as uploads), records the graphics as normal library
//      rows, through the same approval and campus rules as uploads. With a
//      graphic id it replaces that graphic in place ("Update from Canva").

interface Ticket {
  u: string; // user
  o: string; // org
  j: string; // Canva export job
  d: string; // design id
  t: string | null; // design title
  n: number; // pages in the design
  p: number[]; // pages exported (in order); empty = all
  k: ImportKind;
  f: Fit;
  w: number;
  h: number;
  c: string | null; // campus
  r: string | null; // graphic being replaced
  exp: number;
}

export interface StartInput {
  slug: string;
  designId: string;
  pages: number[];
  kind: ImportKind;
  fit: Fit;
  widthPx: number;
  heightPx: number;
  campusId: string | null;
  /** "Update from Canva": the library graphic to replace. */
  replaceId?: string | null;
}

export type Fail = { error: string; reconnect?: boolean };
type Result<T> = Fail | T;

/** Files in the church's folder that no library graphic uses (safe to delete). */
async function unreferenced(orgId: string, paths: string[]): Promise<string[]> {
  const own = paths.filter((p) => p.startsWith(`${orgId}/`) && !p.includes(".."));
  if (own.length === 0) return [];
  const { data } = await createAdminClient().from("media").select("storage_path").eq("org_id", orgId).in("storage_path", own);
  const used = new Set((data ?? []).map((r) => r.storage_path as string));
  return own.filter((p) => !used.has(p));
}

function failure(err: unknown): Fail {
  if (err instanceof CanvaError) return { error: err.message, reconnect: err.needsReconnect || undefined };
  console.error("canva import", err);
  return { error: "Something went wrong talking to Canva. Please try again." };
}

const sizeOk = (n: number) => Number.isInteger(n) && n >= 40 && n <= 16384;

export async function startCanvaImport(input: StartInput): Promise<Result<{ ticket: string; pageCount: number }>> {
  const cfg = canvaConfig();
  if (!cfg) return { error: "Canva import isn't switched on yet." };
  const { supabase, org, userId, canUpload, uploadPlaces, homeCampusId } = await loadOrg(input.slug);
  if (!canUpload) return { error: "You don't have permission to add graphics." };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.designId)) return { error: "That isn't a Canva design." };
  if (!sizeOk(input.widthPx) || !sizeOk(input.heightPx)) return { error: "Pick a screen size." };
  const kind: ImportKind = input.kind === "video" ? "video" : "image";
  const fit: Fit = ["fill", "fit", "original"].includes(input.fit) ? input.fit : "fill";

  let replaceId: string | null = null;
  if (input.replaceId) {
    // RLS decides whether the caller can see it; the update itself is checked again by RLS.
    const { data } = await supabase.from("media").select("id, canva_design_id").eq("id", input.replaceId).eq("org_id", org.id).maybeSingle();
    if (!data || data.canva_design_id !== input.designId) return { error: "That graphic didn't come from this Canva design." };
    replaceId = data.id as string;
  }
  const campusId = uploadPlaces.includes(input.campusId ?? null) ? (input.campusId ?? null) : homeCampusId;

  try {
    const token = await accessToken(cfg, userId);
    const design = await getDesign(token, input.designId);
    const pageCount = design.pageCount ?? 1;
    let pages = cleanPages(input.pages, design.pageCount);
    if (replaceId) pages = pages.slice(0, 1);
    if (pages.length === 0) pages = Array.from({ length: Math.min(pageCount, 20) }, (_, i) => i + 1);
    const screen = { widthPx: input.widthPx, heightPx: input.heightPx };
    const format = kind === "video" ? mp4Format({ screen, pages }) : pngFormat({ fit, screen, design: design.thumbnail, pages });
    const job = await startExport(token, design.id, format);
    if (job.status === "failed") return { error: job.error ?? "Canva couldn't export this design." };
    const ticket: Ticket = {
      u: userId, o: org.id, j: job.id, d: design.id, t: design.title, n: pageCount, p: pages,
      k: kind, f: fit, w: input.widthPx, h: input.heightPx, c: campusId, r: replaceId,
      exp: Date.now() + 60 * 60 * 1000,
    };
    return { ticket: sign(cfg.clientSecret, ticket), pageCount };
  } catch (err) {
    return failure(err);
  }
}

async function openTicket(slug: string, raw: string) {
  const cfg = canvaConfig();
  if (!cfg) return null;
  const ctx = await loadOrg(slug);
  const t = verify<Ticket>(cfg.clientSecret, raw);
  if (!t || t.u !== ctx.userId || t.o !== ctx.org.id || !ctx.canUpload) return null;
  return { cfg, ctx, t };
}

export interface CollectedFile {
  page: number | null;
  /** Pictures: temporary copy the browser sizes. Videos: the final file. */
  path: string;
  url: string;
  kind: ImportKind;
  /** Videos only (pictures are hashed after sizing). */
  md5?: string;
  bytes?: number;
}

const MAX_IMAGE = 60 * 1024 * 1024;
const MAX_VIDEO = 500 * 1024 * 1024;

export async function collectCanvaImport(
  slug: string,
  raw: string,
): Promise<Result<{ status: "working" } | { status: "ready"; files: CollectedFile[] }>> {
  const opened = await openTicket(slug, raw);
  if (!opened) return { error: "This import expired. Please start it again." };
  const { cfg, ctx, t } = opened;
  try {
    const token = await accessToken(cfg, ctx.userId);
    const job = await getExport(token, t.j);
    if (job.status === "in_progress") return { status: "working" };
    if (job.status === "failed" || job.urls.length === 0) return { error: job.error ?? "Canva couldn't export this design." };

    const admin = createAdminClient();
    const files: CollectedFile[] = [];
    try {
      for (const [i, url] of job.urls.slice(0, 20).entries()) {
        if (!url.startsWith("https://")) throw new Error("Canva sent an unexpected download link.");
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error("The export from Canva couldn't be downloaded. Please try again.");
        const body = Buffer.from(await res.arrayBuffer());
        if (body.length > (t.k === "video" ? MAX_VIDEO : MAX_IMAGE)) throw new Error("That design is too large to bring in.");
        const path = t.k === "video" ? `${ctx.org.id}/${randomUUID()}.mp4` : `${ctx.org.id}/canva-tmp/${randomUUID()}.png`;
        const mime = t.k === "video" ? "video/mp4" : "image/png";
        const { error } = await admin.storage.from("media").upload(path, body, { contentType: mime, upsert: false, cacheControl: "31536000" });
        if (error) throw new Error("The design couldn't be saved to your library. Please try again.");
        const { data: signed } = await admin.storage.from("media").createSignedUrl(path, 60 * 30);
        files.push({
          page: t.p[i] ?? (job.urls.length > 1 ? i + 1 : (t.p[0] ?? null)),
          path,
          url: signed?.signedUrl ?? "",
          kind: t.k,
          ...(t.k === "video" ? { md5: createHash("md5").update(body).digest("hex"), bytes: body.length } : {}),
        });
      }
    } catch (err) {
      if (files.length) await admin.storage.from("media").remove(files.map((f) => f.path));
      throw err;
    }
    return { status: "ready", files };
  } catch (err) {
    return failure(err);
  }
}

export interface FinishedFile {
  page: number | null;
  /** The final file in the church's folder. */
  storagePath: string;
  /** Pictures: the temporary copy to delete. */
  tempPath?: string | null;
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
  durationMs: number | null;
  bytes: number;
  md5: string;
}

const MIME = new Set(["image/jpeg", "image/png", "video/mp4"]);

export async function finishCanvaImport(
  slug: string,
  raw: string,
  items: FinishedFile[],
): Promise<Result<{ count: number; warning?: string }>> {
  const opened = await openTicket(slug, raw);
  if (!opened) return { error: "This import expired. Please start it again." };
  const { ctx, t } = opened;
  const { supabase, org, userId, needsApproval } = ctx;
  const admin = createAdminClient();
  const own = (p: string) => p.startsWith(`${org.id}/`) && !p.includes("..");
  const temps = items.map((i) => i.tempPath).filter((p): p is string => !!p && own(p) && p.startsWith(`${org.id}/canva-tmp/`));
  const finals = items.map((i) => i.storagePath).filter((p) => own(p) && !p.startsWith(`${org.id}/canva-tmp/`));
  const cleanup = async (paths: string[]) => {
    const gone = await unreferenced(org.id, paths);
    if (gone.length) await admin.storage.from("media").remove(gone);
  };

  if (items.length === 0 || items.length > Math.max(1, t.p.length) || finals.length !== items.length || items.some((i) => !MIME.has(i.mimeType))) {
    await cleanup([...temps, ...finals]);
    return { error: "The import didn't come through as expected. Please try again." };
  }
  const now = new Date().toISOString();
  const fileRow = (i: FinishedFile) => ({
    storage_path: i.storagePath,
    kind: i.mimeType.startsWith("video/") ? ("video" as const) : ("image" as const),
    mime_type: i.mimeType,
    width_px: i.widthPx,
    height_px: i.heightPx,
    duration_ms: i.durationMs,
    bytes: i.bytes,
    md5: /^[a-f0-9]{32}$/.test(i.md5) ? i.md5 : null,
    canva_design_id: t.d,
    canva_page: i.page,
    canva_fit: t.k === "video" ? null : t.f,
    canva_synced_at: now,
  });

  if (t.r) {
    const item = items[0];
    const { data: old } = await supabase.from("media").select("storage_path").eq("id", t.r).maybeSingle();
    // RLS: editors (for that campus) or the person who added it. Contributors' changes go back to "waiting".
    const { data, error } = await supabase.from("media").update(fileRow(item)).eq("id", t.r).select("id").maybeSingle();
    await cleanup(temps);
    if (error || !data) {
      await cleanup(finals);
      return { error: "You don't have permission to update this graphic." };
    }
    if (old?.storage_path && own(old.storage_path) && old.storage_path !== item.storagePath) await cleanup([old.storage_path]);
    const { count } = await supabase.from("playlist_items").select("id", { count: "exact", head: true }).eq("media_id", t.r);
    if (count) await queueScreenUpdate(org.id, "graphic updated from Canva", userId);
    revalidatePath(`/o/${slug}/library`);
    return { count: 1, ...(needsApproval ? { warning: "Updated. An editor approves the new version before it goes on screens." } : {}) };
  }

  const rows = items.map((i) => ({
    ...fileRow(i),
    org_id: org.id,
    uploaded_by: userId,
    title: importTitle(t.t, i.page, t.n),
    ...(t.c ? { campus_id: t.c } : {}),
  }));
  const { error } = await supabase.from("media").insert(rows);
  await cleanup(temps);
  if (error) {
    await cleanup(finals);
    const missing = error.code === "42703" || error.code === "PGRST204";
    return { error: missing ? "Canva import needs a database update first. Ask your Vistrel contact." : "The graphics couldn't be added to your library." };
  }
  revalidatePath(`/o/${slug}/library`);
  return {
    count: rows.length,
    ...(needsApproval ? { warning: "An editor approves new graphics before they can go on screens." } : {}),
  };
}

/** Drops temporary copies if the browser gives up part-way. */
export async function abandonCanvaImport(slug: string, raw: string, paths: string[]) {
  const opened = await openTicket(slug, raw);
  if (!opened) return;
  const gone = await unreferenced(opened.ctx.org.id, paths);
  if (gone.length) await createAdminClient().storage.from("media").remove(gone);
}

export async function disconnectCanva(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { userId } = await loadOrg(slug);
  const cfg = canvaConfig();
  if (cfg) await disconnect(cfg, userId);
  redirect(`/o/${slug}/library/canva?${new URLSearchParams({ notice: "Canva is disconnected." })}`);
}
