"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { aiConfigured, monthlyLimit, runAiJob, type AiJobInput } from "@/lib/ai/run";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { shelfFor } from "@/lib/design/templates";
import { aiUsedThisMonth } from "@/lib/ai/usage";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

const STALE_MS = 4 * 60 * 1000;

async function ownOrigin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return null;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function startAiGraphic(input: { slug: string; prompt: string; size: string }): Promise<{ id?: string; error?: string }> {
  const { supabase, org, userId, canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "Making graphics needs a contributor role or higher." };
  if (!aiConfigured()) return { error: "AI graphics aren't switched on yet." };
  const prompt = input.prompt.replace(/\s+/g, " ").trim().slice(0, 500);
  if (prompt.length < 4) return { error: "Tell us a little about the graphic you need." };

  const admin = createAdminClient();
  const limit = monthlyLimit();
  if ((await aiUsedThisMonth(org.id)) >= limit) {
    return { error: `Your church has used all ${limit} AI graphics for this month. They reset on the 1st. You can still start from any template.` };
  }
  const { count: running } = await admin
    .from("ai_generations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", org.id)
    .in("status", ["queued", "working"])
    .gte("created_at", new Date(Date.now() - STALE_MS).toISOString());
  if ((running ?? 0) >= 3) return { error: "A few graphics are still being made. Give them a moment, then try again." };

  const [{ brand }, sizes] = await Promise.all([loadBrand(supabase, org), loadCanvasSizes(supabase, org.id)]);
  const size = sizes.find((s) => s.key === input.size) ?? sizes[0];
  const timeZone = org.time_zone || "America/New_York";
  const now = new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  const jobInput: AiJobInput = {
    brand,
    width: size.width,
    height: size.height,
    partWidths: size.partWidths,
    partLabels: size.partLabels,
    shelf: shelfFor(org.kind),
    kind: org.kind,
    timeZone,
    now,
  };
  const { data: job, error } = await admin
    .from("ai_generations")
    .insert({ org_id: org.id, user_id: userId, prompt, input: jobInput })
    .select("id")
    .single();
  if (error || !job) return { error: "That didn't go through. Please try again." };

  // Hand the job to the background function (it may take longer than a page
  // request is allowed). Where there's no Netlify (local development), run it here.
  let handedOff = false;
  const origin = await ownOrigin();
  if (origin) {
    try {
      const res = await fetch(`${origin}/.netlify/functions/ai-graphic-background`, {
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
  if (!handedOff) await runAiJob(admin, job.id as string);
  return { id: job.id as string };
}

export async function checkAiGraphic(input: { slug: string; id: string }): Promise<{ status: "working" | "done" | "failed"; designId?: string; error?: string }> {
  const { org, userId } = await loadOrg(input.slug);
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { status: "failed", error: "That request is gone." };
  const admin = createAdminClient();
  const { data } = await admin
    .from("ai_generations")
    .select("status, design_id, error, created_at")
    .eq("id", input.id)
    .eq("org_id", org.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return { status: "failed", error: "That request is gone." };
  if (data.status === "done" && data.design_id) {
    revalidatePath(`/o/${input.slug}/create`);
    return { status: "done", designId: data.design_id as string };
  }
  if (data.status === "failed") return { status: "failed", error: (data.error as string) ?? "Something went wrong." };
  if (Date.now() - new Date(data.created_at as string).getTime() > STALE_MS) {
    await admin
      .from("ai_generations")
      .update({ status: "failed", error: "Timed out", finished_at: new Date().toISOString() })
      .eq("id", input.id)
      .in("status", ["queued", "working"]);
    return { status: "failed", error: "This one took too long. Please try again." };
  }
  return { status: "working" };
}
