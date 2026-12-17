/**
 * AI backgrounds for the graphics editor. One queued row in design_assets
 * (kind 'ai') becomes one picture in the church's folder, made by an OpenAI
 * image model. On Netlify the AI Gateway supplies OPENAI_API_KEY and
 * OPENAI_BASE_URL by itself (billed as Netlify credits); a key set in the
 * site's environment variables is used instead when present.
 *
 * Runs in a Netlify background function (image models can take longer than a
 * page request is allowed), or inline as a fallback. Relative imports and no
 * Next.js APIs, so the Netlify bundler can use it.
 */
import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_STYLES, type ImageStyle } from "./image-styles";

export { IMAGE_STYLES, isImageStyle, type ImageStyle } from "./image-styles";

export interface AiImageInput {
  style: ImageStyle;
  /** canvas size the background is for */
  width: number;
  height: number;
  /** organization kind: church, school, business */
  kind: string;
}

export function imagesConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.OPENAI_API_KEY;
}

/** AI backgrounds each church may make per calendar month. */
export function imageMonthlyLimit(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.AI_IMAGES_MONTHLY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 30;
}

/** The model's own sizes: the closest shape to the screen; the editor crops to fit. */
export function imageSize(width: number, height: number): "1024x1536" | "1536x1024" | "1024x1024" {
  const r = width / height;
  return r > 1.15 ? "1536x1024" : r < 0.87 ? "1024x1536" : "1024x1024";
}

/**
 * The words sent to the model. Backgrounds sit behind words on an LED sign,
 * so we ask for no lettering and calm space, and keep it right for a church.
 */
export function imagePrompt(prompt: string, input: AiImageInput): string {
  const where = input.kind === "school" ? "a school" : input.kind === "business" ? "a business" : "a church";
  const shape = input.width / input.height > 1.15 ? "wide landscape" : input.width / input.height < 0.87 ? "tall portrait" : "square";
  return [
    `A ${shape} background picture for a bright LED display sign at ${where}.`,
    `Subject: ${prompt.replace(/\s+/g, " ").trim()}.`,
    `Style: ${IMAGE_STYLES[input.style].words}.`,
    "Leave calm, uncluttered areas where headline text can sit on top.",
    "Absolutely no text, letters, numbers, words, signs, logos or watermarks anywhere in the picture.",
    "Tasteful and welcoming for all ages. Vivid but not oversaturated colours that look good on a bright screen.",
  ].join(" ");
}

const FRIENDLY = "The AI couldn't make this picture. Try different words, or search free photos instead.";

/** Claims a queued job, asks the model, stores the picture and records the outcome. */
export async function runImageJob(db: SupabaseClient, jobId: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  const { data: job } = await db
    .from("design_assets")
    .update({ status: "working", started_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("kind", "ai")
    .eq("status", "queued")
    .select("id, org_id, prompt, input")
    .maybeSingle();
  if (!job) return;

  const fail = async (error: string, detail?: string) => {
    if (detail) console.error("ai-image", jobId, detail);
    await db.from("design_assets").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", jobId);
  };
  if (!imagesConfigured(env)) return fail("AI backgrounds aren't switched on yet.");

  const input = job.input as AiImageInput;
  const client = new OpenAI({ apiKey: env.OPENAI_API_KEY, baseURL: env.OPENAI_BASE_URL || undefined, timeout: 240_000, maxRetries: 1 });
  let bytes: Buffer;
  try {
    const res = await client.images.generate({
      model: env.AI_IMAGE_MODEL || "gpt-image-2",
      prompt: imagePrompt(job.prompt as string, input),
      size: imageSize(input.width, input.height),
      quality: (env.AI_IMAGE_QUALITY as "low" | "medium" | "high" | undefined) || "medium",
      output_format: "jpeg",
      output_compression: 92,
      n: 1,
    });
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) return fail(FRIENDLY, "no image in response");
    bytes = Buffer.from(b64, "base64");
  } catch (err) {
    const e = err as { status?: number; code?: string; message?: string };
    if (e.status === 400 && /safety|moderation|policy/i.test(`${e.code} ${e.message}`)) {
      return fail("The AI wouldn't make that picture. Try describing it differently.");
    }
    return fail(FRIENDLY, `${e.status ?? ""} ${e.message ?? err}`);
  }

  const [w, h] = imageSize(input.width, input.height).split("x").map(Number);
  const path = `${job.org_id}/assets/${crypto.randomUUID()}.jpg`;
  const { error: upErr } = await db.storage.from("media").upload(path, bytes, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
  if (upErr) return fail(FRIENDLY, upErr.message);
  await db
    .from("design_assets")
    .update({ status: "ready", storage_path: path, width_px: w, height_px: h, finished_at: new Date().toISOString() })
    .eq("id", jobId);
}
