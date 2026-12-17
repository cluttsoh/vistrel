import { fitImage, videoInfo } from "@/lib/content/fit";
import { md5Of } from "@/lib/content/md5";
import { createClient } from "@/lib/supabase/client";
import {
  abandonCanvaImport,
  collectCanvaImport,
  finishCanvaImport,
  startCanvaImport,
  type CollectedFile,
  type FinishedFile,
  type StartInput,
} from "./actions";

export type Progress = (text: string) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs one Canva import end to end in the browser: start the export, wait for
 * Canva, size each picture to the screen exactly like a normal upload, then
 * record it. Throws Error (with `reconnect` set when Canva needs signing in again).
 */
export async function runCanvaImport(input: StartInput & { orgId: string }, progress: Progress) {
  progress("Asking Canva to export the design…");
  const started = await startCanvaImport(input);
  if ("error" in started) throw Object.assign(new Error(started.error), { reconnect: started.reconnect });

  let files: CollectedFile[] = [];
  const deadline = Date.now() + 4 * 60 * 1000;
  for (let wait = 1500; ; wait = Math.min(wait * 1.4, 5000)) {
    await sleep(wait);
    const res = await collectCanvaImport(input.slug, started.ticket);
    if ("error" in res) throw Object.assign(new Error(res.error), { reconnect: res.reconnect });
    if (res.status === "ready") {
      files = res.files;
      break;
    }
    if (Date.now() > deadline) throw new Error("Canva is taking a long time. Please try again in a few minutes.");
    progress(input.kind === "video" ? "Canva is making the video…" : "Canva is exporting…");
  }

  const supabase = createClient();
  const made: FinishedFile[] = [];
  try {
    for (const [i, f] of files.entries()) {
      progress(files.length > 1 ? `Sizing page ${i + 1} of ${files.length} for your screen…` : "Sizing it for your screen…");
      if (f.kind === "video") {
        const dims = await videoInfo(f.url);
        made.push({
          page: f.page, storagePath: f.path, mimeType: "video/mp4", widthPx: dims.w, heightPx: dims.h,
          durationMs: dims.ms, bytes: f.bytes ?? 0, md5: f.md5 ?? "",
        });
        continue;
      }
      const res = await fetch(f.url);
      if (!res.ok) throw new Error("The exported picture couldn't be loaded. Please try again.");
      let blob = await res.blob();
      let mime = "image/png";
      let w: number;
      let h: number;
      if (input.fit === "original") {
        const bmp = await createImageBitmap(blob);
        w = bmp.width;
        h = bmp.height;
        bmp.close();
      } else {
        blob = await fitImage(blob, input.widthPx, input.heightPx, input.fit);
        mime = "image/jpeg";
        w = input.widthPx;
        h = input.heightPx;
      }
      const path = `${input.orgId}/${crypto.randomUUID()}.${mime === "image/jpeg" ? "jpg" : "png"}`;
      const { error } = await supabase.storage.from("media").upload(path, blob, { contentType: mime, upsert: false, cacheControl: "31536000" });
      if (error) throw new Error(error.message);
      made.push({
        page: f.page, storagePath: path, tempPath: f.path, mimeType: mime, widthPx: w, heightPx: h,
        durationMs: null, bytes: blob.size, md5: await md5Of(blob),
      });
    }
  } catch (err) {
    await abandonCanvaImport(input.slug, started.ticket, [...files.map((f) => f.path), ...made.map((m) => m.storagePath)]);
    throw err;
  }

  progress("Adding to your library…");
  const done = await finishCanvaImport(input.slug, started.ticket, made);
  if ("error" in done) throw new Error(done.error);
  return done;
}
