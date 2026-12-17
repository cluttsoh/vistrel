/**
 * AI graphics, the job runner. One queued row in ai_generations becomes one
 * design in "Your designs", made from our own templates in the church's brand
 * kit. Runs in a Netlify background function (the model can take longer than
 * a normal page request is allowed), or inline as a fallback.
 *
 * Relative imports and no Next.js APIs, so the Netlify bundler can use it.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ANSWER_SCHEMA, applyAnswer, describeTemplate, readAnswer, systemPrompt } from "../design/ai-fill";
import { isLibraryTemplateId } from "../design/library";
import { churchLibrary, copyLibraryPictures } from "../design/library-load";
import type { Shelf } from "../design/templates";
import type { Brand } from "../design/types";

export const AI_MODEL = "claude-opus-5-5";

/** Everything the job needs, captured when the staffer pressed the button. */
export interface AiJobInput {
  brand: Brand;
  width: number;
  height: number;
  partWidths: number[];
  partLabels: string[];
  shelf: Shelf;
  kind: string;
  timeZone: string;
  /** "Wednesday, December 16, 2026, 9:04 PM" in the church's time zone */
  now: string;
}

export function aiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.ANTHROPIC_API_KEY;
}

/** Generations each church may make per calendar month. */
export function monthlyLimit(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.AI_GRAPHICS_MONTHLY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 40;
}

const FRIENDLY = "The AI couldn't make this one. Please try again, or start from a template.";

/**
 * Claims the job (only a queued job can be claimed, so running it twice is
 * harmless), asks the model, builds the design and records the outcome.
 */
export async function runAiJob(db: SupabaseClient, jobId: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  const { data: job } = await db
    .from("ai_generations")
    .update({ status: "working", started_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("status", "queued")
    .select("id, org_id, user_id, prompt, input")
    .maybeSingle();
  if (!job) return;

  const fail = async (error: string, detail?: string) => {
    if (detail) console.error("ai-graphics", jobId, detail);
    await db.from("ai_generations").update({ status: "failed", error, finished_at: new Date().toISOString() }).eq("id", jobId);
  };

  if (!env.ANTHROPIC_API_KEY) return fail("AI graphics aren't switched on yet.");
  const input = job.input as AiJobInput;
  // Built-in templates plus every pack Vistrel has published for this kind of organization.
  const { templates, packs } = await churchLibrary(db, input.shelf);
  const packNames = new Map(packs.map((p) => [p.id, p.name]));
  const opts = { timeZone: input.timeZone, partWidths: input.partWidths };
  const built = new Map(templates.map((t) => [t.id, t.build(input.width, input.height, input.brand, opts)]));
  const catalog = templates.map((t) => describeTemplate(t, built.get(t.id)!, t.pack ? packNames.get(t.pack) : undefined)).join("\n\n");
  const wide = input.width / input.height > 1.15;

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: ANSWER_SCHEMA as unknown as Record<string, unknown> } },
      system: [
        {
          type: "text",
          text: `${systemPrompt(input.brand, input.kind)}\n\nTemplates (slot numbers are fixed; refer to them exactly):\n\n${catalog}`,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [
        {
          role: "user",
          content: `Right now it is ${input.now} (${input.timeZone}).\nThe screen is ${input.width}×${input.height} px${wide ? `, ${input.partWidths.length} screens side by side` : ""}.\n\nRequest: ${String(job.prompt)}`,
        },
      ],
    });
  } catch (e) {
    return fail(e instanceof Anthropic.RateLimitError ? "The AI is busy right now. Please try again in a minute." : FRIENDLY, String(e));
  }

  const usage = { input_tokens: response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0), output_tokens: response.usage.output_tokens };
  if (response.stop_reason === "refusal") {
    await db.from("ai_generations").update(usage).eq("id", jobId);
    return fail("The AI declined this request. Try describing it differently.");
  }
  const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text ?? "";
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const answer = readAnswer(raw, new Set(templates.map((t) => t.id)));
  if (!answer) {
    await db.from("ai_generations").update(usage).eq("id", jobId);
    return fail(FRIENDLY, `unreadable answer (${response.stop_reason}): ${text.slice(0, 300)}`);
  }

  const template = templates.find((t) => t.id === answer.templateId)!;
  let doc = applyAnswer(built.get(template.id)!, answer);
  if (isLibraryTemplateId(template.id)) doc = await copyLibraryPictures(db, job.org_id, doc);
  if (input.partWidths.length > 1) doc.screens = input.partWidths.map((w, i) => ({ width: w, label: input.partLabels[i] ?? `Screen ${i + 1}` }));
  const name = (answer.title || template.name).slice(0, 120);

  const { data: design, error } = await db
    .from("designs")
    .insert({
      org_id: job.org_id,
      name,
      template_id: template.id,
      width_px: input.width,
      height_px: input.height,
      parts: input.partWidths.length,
      doc,
      created_by: job.user_id,
    })
    .select("id")
    .single();
  if (error || !design) {
    await db.from("ai_generations").update(usage).eq("id", jobId);
    return fail("The design couldn't be saved. Please try again.", error?.message);
  }

  await db
    .from("ai_generations")
    .update({ ...usage, status: "done", design_id: design.id, template_id: template.id, note: answer.note || null, finished_at: new Date().toISOString() })
    .eq("id", jobId);
}
