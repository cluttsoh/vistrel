/**
 * Turns a design with movement into one looping MP4 per screen, in the
 * browser. Frames are drawn with the same renderer as the editor and encoded
 * to H.264 with WebCodecs (via mediabunny), which NovaStar players play as a
 * normal video. Browsers without H.264 encoding get `null` from canMakeVideo.
 */
import { ALL_FORMATS, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output, UrlSource, canEncodeVideo } from "mediabunny";
import { isMoving, loopSeconds, MOTION_FPS } from "./motion";
import { renderDoc, type RenderAssets } from "./render";
import type { DesignDoc } from "./types";

export interface VideoPart {
  blob: Blob;
  width: number;
  height: number;
  durationMs: number;
}

/** Bits per second for a frame size: sharp on LED without huge files. */
export function videoBitrate(width: number, height: number): number {
  return Math.round(Math.min(16_000_000, Math.max(4_000_000, width * height * MOTION_FPS * 0.12)));
}

/** Whether this browser can save every screen of the design as video. */
export async function canMakeVideo(widths: number[], height: number): Promise<boolean> {
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined") return false;
  if (height % 2 || widths.some((w) => w % 2)) return false; // H.264 needs even sizes
  try {
    for (const w of new Set(widths)) {
      if (!(await canEncodeVideo("avc", { width: w, height, bitrate: videoBitrate(w, height), frameRate: MOTION_FPS }))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens a background clip and gives its frames for each saved frame in turn.
 * The clip repeats if the loop is longer than it is.
 */
async function openClip(url: string | undefined, frames: number) {
  if (!url) throw new Error("The background video couldn't be opened. Reload the page and try again.");
  const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("This browser can't read that video. Try Chrome or Edge, or pick another clip.");
    const length = Math.max(0.1, await track.computeDuration());
    const times = Array.from({ length: frames }, (_, i) => (i / MOTION_FPS) % length);
    const sink = new CanvasSink(track, { poolSize: 2 });
    return { input, frames: sink.canvasesAtTimestamps(times) };
  } catch (err) {
    input.dispose();
    throw err;
  }
}

/**
 * Draws every frame of one loop at full size and encodes each screen's slice.
 * `onProgress` gets 0..1.
 */
export async function makeVideos(
  doc: DesignDoc,
  assets: RenderAssets,
  screens: { width: number }[],
  onProgress?: (p: number) => void,
  /** signed URL of the background clip, when the design has one */
  backgroundUrl?: string,
): Promise<VideoPart[]> {
  if (!isMoving(doc)) throw new Error("This design doesn't move.");
  const W = doc.width;
  const H = doc.height;
  const frames = Math.round(loopSeconds(doc) * MOTION_FPS);
  const clip = doc.photo?.video ? await openClip(backgroundUrl, frames) : null;
  const full = document.createElement("canvas");
  full.width = W;
  full.height = H;
  const ctx = full.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the design.");

  const outs = screens.map((s) => {
    const canvas = document.createElement("canvas");
    canvas.width = s.width;
    canvas.height = H;
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const source = new CanvasSource(canvas, { codec: "avc", bitrate: videoBitrate(s.width, H), keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: MOTION_FPS });
    return { canvas, ctx: canvas.getContext("2d")!, output, source, width: s.width };
  });
  await Promise.all(outs.map((o) => o.output.start()));

  try {
    for (let i = 0; i < frames; i++) {
      const t = i / MOTION_FPS;
      let frameAssets = assets;
      if (clip && doc.photo) {
        const next = await clip.frames.next();
        const frame = next.done ? null : next.value;
        if (frame) frameAssets = { ...assets, images: new Map(assets.images).set(doc.photo.path, frame.canvas as HTMLCanvasElement) };
      }
      renderDoc(ctx, doc, frameAssets, { scale: 1, t });
      let x = 0;
      for (const o of outs) {
        o.ctx.drawImage(full, x, 0, o.width, H, 0, 0, o.width, H);
        x += o.width;
      }
      await Promise.all(outs.map((o) => o.source.add(t, 1 / MOTION_FPS)));
      if (onProgress && i % 10 === 0) onProgress(i / frames);
      // let the page breathe so the progress text updates
      if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    for (const o of outs) o.source.close();
    await Promise.all(outs.map((o) => o.output.finalize()));
  } catch (err) {
    await Promise.all(outs.map((o) => o.output.cancel().catch(() => null)));
    throw err;
  } finally {
    clip?.input.dispose();
  }
  onProgress?.(1);
  const durationMs = Math.round((frames / MOTION_FPS) * 1000);
  return outs.map((o) => {
    const buf = (o.output.target as BufferTarget).buffer;
    if (!buf) throw new Error("The video couldn't be made.");
    return { blob: new Blob([buf], { type: "video/mp4" }), width: o.width, height: H, durationMs };
  });
}
