"use server";

import { headers } from "next/headers";
import { imageMonthlyLimit, imagesConfigured, isImageStyle, runImageJob, type AiImageInput } from "@/lib/ai/image";
import { aiImagesLeft } from "@/lib/ai/usage";
import { signPaths } from "@/lib/content/data";
import { creditLine, downloadUrl, getPexelsPhoto, isPexelsImage, orientationFor, searchPexels, stockConfigured, type StockPhoto } from "@/lib/design/stock";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

/** A picture ready for the editor: stored in the church's folder, with a signed URL. */
export interface EditorPhoto {
  id: string;
  path: string;
  url: string;
  title: string;
  width: number | null;
  height: number | null;
  credit: string | null;
  creditUrl: string | null;
  kind: "stock" | "ai";
}

const STALE_MS = 5 * 60 * 1000;
const MAX_BYTES = 25 * 1024 * 1024;

export async function searchStockPhotos(input: { slug: string; query: string; page: number; width: number; height: number }): Promise<{ photos?: StockPhoto[]; more?: boolean; error?: string }> {
  const { canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "Making graphics needs a contributor role or higher." };
  if (!stockConfigured()) return { error: "Free photos aren't switched on yet." };
  try {
    const orientation = input.width > 0 && input.height > 0 ? orientationFor(input.width, input.height) : null;
    return await searchPexels(input.query, orientation, Math.max(1, Math.floor(input.page) || 1));
  } catch (err) {
    if ((err as Error).message === "busy") return { error: "Lots of people are searching right now. Try again in a few minutes." };
    console.error("stock search", err);
    return { error: "The photo search didn't answer. Please try again." };
  }
}

/** Copies a Pexels photo into the church's folder so the design can draw and save it. */
export async function takeStockPhoto(input: { slug: string; id: string; width: number; height: number }): Promise<{ photo?: EditorPhoto; error?: string }> {
  const { supabase, org, userId, canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "Making graphics needs a contributor role or higher." };
  if (!stockConfigured()) return { error: "Free photos aren't switched on yet." };
  const admin = createAdminClient();

  // Already brought in for this church? Use it again.
  const { data: had } = await admin
    .from("design_assets")
    .select("id, storage_path, width_px, height_px, title, credit, credit_url")
    .eq("org_id", org.id)
    .eq("kind", "stock")
    .eq("source_id", input.id)
    .eq("status", "ready")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let row = had;
  if (!row) {
    const p = await getPexelsPhoto(input.id);
    if (!p) return { error: "That photo isn't available any more." };
    const url = downloadUrl(p.original, p.width, p.height, Math.max(64, input.width), Math.max(64, input.height));
    if (!isPexelsImage(url)) return { error: "That photo isn't available any more." };
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) return { error: "The photo couldn't be downloaded. Please try again." };
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_BYTES) return { error: "That photo is too large." };
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const path = `${org.id}/assets/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await admin.storage.from("media").upload(path, body, { contentType: type.split(";")[0], upsert: false, cacheControl: "31536000" });
    if (upErr) return { error: "The photo couldn't be saved. Please try again." };
    const scale = Math.min(1, Number(new URL(url).searchParams.get("w")) / p.width || 1);
    const { data: ins, error } = await admin
      .from("design_assets")
      .insert({
        org_id: org.id,
        kind: "stock",
        status: "ready",
        storage_path: path,
        width_px: Math.round(p.width * scale),
        height_px: Math.round(p.height * scale),
        title: (p.alt || `Photo by ${p.photographer}`).slice(0, 200),
        credit: creditLine(p),
        credit_url: p.pageUrl.slice(0, 500),
        source_id: p.id,
        created_by: userId,
      })
      .select("id, storage_path, width_px, height_px, title, credit, credit_url")
      .single();
    if (error || !ins) {
      await admin.storage.from("media").remove([path]);
      return { error: "The photo couldn't be saved. Please try again." };
    }
    row = ins;
  }
  const urls = await signPaths(supabase, [row.storage_path as string]);
  const url = urls.get(row.storage_path as string);
  if (!url) return { error: "The photo couldn't be opened. Please try again." };
  return { photo: toPhoto(row, url, "stock") };
}

function toPhoto(
  row: { id: unknown; storage_path: unknown; width_px: unknown; height_px: unknown; title: unknown; credit: unknown; credit_url: unknown },
  url: string,
  kind: "stock" | "ai",
): EditorPhoto {
  return {
    id: row.id as string,
    path: row.storage_path as string,
    url,
    title: (row.title as string | null) ?? (kind === "ai" ? "AI background" : "Photo"),
    width: (row.width_px as number | null) ?? null,
    height: (row.height_px as number | null) ?? null,
    credit: (row.credit as string | null) ?? null,
    creditUrl: (row.credit_url as string | null) ?? null,
    kind,
  };
}

async function ownOrigin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return null;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function startAiImage(input: { slug: string; prompt: string; style: string; width: number; height: number }): Promise<{ id?: string; error?: string }> {
  const { org, userId, canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "Making graphics needs a contributor role or higher." };
  if (!imagesConfigured()) return { error: "AI backgrounds aren't switched on yet." };
  const prompt = input.prompt.replace(/\s+/g, " ").trim().slice(0, 400);
  if (prompt.length < 3) return { error: "Describe the picture in a few words." };
  if (!isImageStyle(input.style)) return { error: "Pick a style." };
  if ((await aiImagesLeft(org.id)) <= 0) {
    return { error: `Your church has made all ${imageMonthlyLimit()} AI backgrounds for this month. They reset on the 1st. Free photos are unlimited.` };
  }
  const admin = createAdminClient();
  const { count: running } = await admin
    .from("design_assets")
    .select("id", { count: "exact", head: true })
    .eq("org_id", org.id)
    .eq("kind", "ai")
    .in("status", ["queued", "working"])
    .gte("created_at", new Date(Date.now() - STALE_MS).toISOString());
  if ((running ?? 0) >= 3) return { error: "A few pictures are still being made. Give them a moment, then try again." };

  const jobInput: AiImageInput = {
    style: input.style,
    width: Math.max(64, Math.min(16384, Math.round(input.width))),
    height: Math.max(64, Math.min(16384, Math.round(input.height))),
    kind: org.kind,
  };
  const { data: job, error } = await admin
    .from("design_assets")
    .insert({ org_id: org.id, kind: "ai", status: "queued", prompt, input: jobInput, title: `AI: ${prompt}`.slice(0, 200), created_by: userId })
    .select("id")
    .single();
  if (error || !job) return { error: "That didn't go through. Please try again." };

  let handedOff = false;
  const origin = await ownOrigin();
  if (origin) {
    try {
      const res = await fetch(`${origin}/.netlify/functions/ai-image-background`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: job.id }),
        signal: AbortSignal.timeout(5000),
      });
      handedOff = res.status === 202;
    } catch {
      handedOff = false;
    }
  }
  if (!handedOff) await runImageJob(admin, job.id as string);
  return { id: job.id as string };
}

export async function checkAiImage(input: { slug: string; id: string }): Promise<{ status: "working" | "done" | "failed"; photo?: EditorPhoto; error?: string }> {
  const { supabase, org, userId } = await loadOrg(input.slug);
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { status: "failed", error: "That request is gone." };
  const admin = createAdminClient();
  const { data } = await admin
    .from("design_assets")
    .select("id, status, storage_path, width_px, height_px, title, credit, credit_url, error, created_at")
    .eq("id", input.id)
    .eq("org_id", org.id)
    .eq("created_by", userId)
    .eq("kind", "ai")
    .maybeSingle();
  if (!data) return { status: "failed", error: "That request is gone." };
  if (data.status === "ready" && data.storage_path) {
    const url = (await signPaths(supabase, [data.storage_path as string])).get(data.storage_path as string);
    if (!url) return { status: "failed", error: "The picture couldn't be opened. Please try again." };
    return { status: "done", photo: toPhoto(data, url, "ai") };
  }
  if (data.status === "failed") return { status: "failed", error: (data.error as string) ?? "Something went wrong." };
  if (Date.now() - new Date(data.created_at as string).getTime() > STALE_MS) {
    await admin
      .from("design_assets")
      .update({ status: "failed", error: "Timed out", finished_at: new Date().toISOString() })
      .eq("id", input.id)
      .in("status", ["queued", "working"]);
    return { status: "failed", error: "This one took too long. Please try again." };
  }
  return { status: "working" };
}
