"use client";

/**
 * Drawing a design at full size and saving it: one JPEG per screen, or one
 * looping MP4 per screen for designs with movement. Shared by Save, by making
 * a set of sizes, and by sending changes to the rest of a set. Social sizes
 * (doc.series.social) keep only the design: they're downloaded, not sent to
 * screens.
 */
import { grainTile, loadDesignFonts, loadPictures } from "@/components/design/assets";
import { md5Of } from "@/lib/content/md5";
import { renderDoc, type RenderAssets } from "@/lib/design/render";
import { docPaths, type Brand, type DesignDoc } from "@/lib/design/types";
import { canMakeVideo, makeVideos } from "@/lib/design/video";
import { isMoving } from "@/lib/design/motion";
import type { WeatherNow } from "@/lib/design/widgets";
import { createClient } from "@/lib/supabase/client";
import { saveDesign, type RenderedPart } from "../actions";

export interface PublishContext {
  slug: string;
  orgId: string;
  brand: Brand;
  timeZone: string;
  urls: Record<string, string>;
  weather?: Record<string, WeatherNow>;
}

export interface PublishResult {
  id: string;
  warning?: string;
  /** saved as a still because this browser can't make video */
  stillNote?: string;
  video: boolean;
  screens: number;
}

async function assetsFor(doc: DesignDoc, ctx: PublishContext): Promise<RenderAssets> {
  await loadDesignFonts();
  const needed: Record<string, string> = {};
  const clip = doc.photo?.video ? doc.photo.path : null;
  for (const p of [...docPaths(doc), ...(ctx.brand.logoPath ? [ctx.brand.logoPath] : [])]) if (ctx.urls[p] && p !== clip) needed[p] = ctx.urls[p];
  const pics = await loadPictures(needed);
  return { images: pics, brand: ctx.brand, noise: grainTile(), live: { now: new Date(), timeZone: ctx.timeZone, weather: ctx.weather, forPanel: true } };
}

function clipUrl(doc: DesignDoc, ctx: PublishContext): string | undefined {
  return doc.photo?.video ? ctx.urls[doc.photo.path] : undefined;
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture couldn't be made."))), "image/jpeg", 0.93));
}

export async function publishDesign(
  doc: DesignDoc,
  opts: { designId: string | null; name: string; templateId: string | null },
  ctx: PublishContext,
  onStatus: (text: string) => void = () => {},
): Promise<PublishResult> {
  const W = doc.width;
  const H = doc.height;
  const social = !!doc.series?.social;
  const uploaded: string[] = [];
  const supabase = createClient();
  try {
    const parts: RenderedPart[] = [];
    const screens = doc.screens && doc.screens.length > 1 ? doc.screens : [{ width: W, label: "Screen" }];
    let stillNote: string | undefined;
    let video = false;

    if (!social) {
      onStatus("Drawing at full size…");
      const assets = await assetsFor(doc, ctx);
      const upload = async (blob: Blob, ext: "jpg" | "mp4") => {
        const path = `${ctx.orgId}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from("media")
          .upload(path, blob, { contentType: ext === "mp4" ? "video/mp4" : "image/jpeg", upsert: false, cacheControl: "31536000" });
        if (error) throw new Error(error.message);
        uploaded.push(path);
        return { path, md5: await md5Of(blob) };
      };

      video = isMoving(doc) ? await canMakeVideo(screens.map((s) => s.width), H) : false;
      if (isMoving(doc) && !video) {
        stillNote = "This browser can't make video, so it saved as a still picture. Open the design in Chrome, Edge or Safari and save again to keep the movement.";
      }
      if (isMoving(doc) && video) {
        const clips = await makeVideos(doc, assets, screens, (p) => onStatus(`Making the moving version… ${Math.round(p * 100)}%`), clipUrl(doc, ctx));
        for (const [i, clip] of clips.entries()) {
          onStatus(screens.length > 1 ? `Saving screen ${i + 1} of ${screens.length}…` : "Saving to your library…");
          const { path, md5 } = await upload(clip.blob, "mp4");
          parts.push({ part: i, label: screens[i].label, storagePath: path, md5, bytes: clip.blob.size, widthPx: clip.width, heightPx: H, kind: "video", durationMs: clip.durationMs });
        }
      } else {
        const full = document.createElement("canvas");
        full.width = W;
        full.height = H;
        const c = full.getContext("2d");
        if (!c) throw new Error("This browser can't draw the design.");
        renderDoc(c, doc, assets, { scale: 1 });
        let x = 0;
        for (const [i, s] of screens.entries()) {
          onStatus(screens.length > 1 ? `Saving screen ${i + 1} of ${screens.length}…` : "Saving to your library…");
          const part = document.createElement("canvas");
          part.width = s.width;
          part.height = H;
          part.getContext("2d")!.drawImage(full, x, 0, s.width, H, 0, 0, s.width, H);
          x += s.width;
          const blob = await toJpeg(part);
          const { path, md5 } = await upload(blob, "jpg");
          parts.push({ part: i, label: s.label, storagePath: path, md5, bytes: blob.size, widthPx: s.width, heightPx: H });
        }
      }
    }

    const res = await saveDesign({ slug: ctx.slug, designId: opts.designId, name: opts.name, templateId: opts.templateId, width: W, height: H, doc, parts });
    uploaded.length = 0; // the server cleans up on failure
    if (res.error || !res.id) throw new Error(res.error ?? "The design couldn't be saved.");
    return { id: res.id, warning: res.warning, stillNote, video, screens: social ? 0 : screens.length };
  } catch (err) {
    if (uploaded.length) await supabase.storage.from("media").remove(uploaded);
    const msg = (err as Error).message || "Something went wrong.";
    throw new Error(/tainted|insecure|security/i.test(msg) ? "A picture couldn't be read. Reload the page and try again." : msg);
  }
}

/** The whole design as one file to download: a JPEG, or an MP4 when it moves. */
export async function downloadDesign(doc: DesignDoc, fileName: string, ctx: PublishContext, onStatus: (text: string) => void = () => {}): Promise<void> {
  const assets = await assetsFor(doc, { ...ctx, weather: ctx.weather });
  // Downloads are for sharing, so live values are drawn in (no player on top).
  assets.live = { ...assets.live!, forPanel: false };
  let blob: Blob;
  let ext: string;
  if (isMoving(doc) && (await canMakeVideo([doc.width], doc.height))) {
    const [clip] = await makeVideos(doc, assets, [{ width: doc.width }], (p) => onStatus(`Making the video… ${Math.round(p * 100)}%`), clipUrl(doc, ctx));
    blob = clip.blob;
    ext = "mp4";
  } else {
    const c = document.createElement("canvas");
    c.width = doc.width;
    c.height = doc.height;
    renderDoc(c.getContext("2d")!, doc, assets, { scale: 1 });
    blob = await toJpeg(c);
    ext = "jpg";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${fileName.replace(/[^\w\- ]+/g, "").trim().slice(0, 80) || "design"}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
