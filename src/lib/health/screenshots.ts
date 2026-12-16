// Snapshots of what a screen is showing.
//
// Flow: a person taps "Take a snapshot" -> a row in panel_screenshots plus a
// publish job -> the worker asks VNNOX (real-time screen capture) with a
// noticeUrl carrying a random token -> VNNOX POSTs { playerId, playerTime,
// screenShotUrl } to /api/vnnox/callback -> we save the link and copy the
// picture into our own storage (VNNOX links expire after 2 hours).
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const KEEP_PER_SCREEN = 6;
/** After this long without a callback, tell people the screen didn't answer. */
export const WAIT_LIMIT_MS = 5 * 60_000;
const MAX_BYTES = 15 * 1024 * 1024;

export function newCallbackToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** VNNOX's screenshot links point at its own cloud storage over HTTPS. Refuse anything else. */
export function acceptableSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 4000) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/.test(u.hostname) || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function screenshotPath(orgId: string, panelId: string, id: string): string {
  return `${orgId}/screenshots/${panelId}/${id}.jpg`;
}

interface ReceivedRow {
  id: string;
  org_id: string;
  panel_id: string;
  source_url: string | null;
}

/** Copies one received picture into storage and prunes old ones. Returns true when stored. */
export async function storeScreenshot(db: SupabaseClient, row: ReceivedRow, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const url = acceptableSourceUrl(row.source_url);
  if (!url) {
    await db.from("panel_screenshots").update({ status: "failed", error: "The screen sent a picture link we can't use." }).eq("id", row.id);
    return false;
  }
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), redirect: "error" });
    if (!res.ok) throw new Error(`picture download answered ${res.status}`);
    const type = res.headers.get("content-type") ?? "image/jpeg";
    if (!type.startsWith("image/")) throw new Error("the link wasn't a picture");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) throw new Error("the picture was empty or too big");
    const path = screenshotPath(row.org_id, row.panel_id, row.id);
    const { error } = await db.storage.from("media").upload(path, bytes, { contentType: "image/jpeg", upsert: true });
    if (error) throw new Error(error.message);
    await db.from("panel_screenshots").update({ status: "ready", path, source_url: null, error: null }).eq("id", row.id);
  } catch (err) {
    await db
      .from("panel_screenshots")
      .update({ status: "failed", error: `Couldn't save the snapshot: ${(err as Error).message}` })
      .eq("id", row.id);
    return false;
  }
  await pruneScreenshots(db, row.panel_id);
  return true;
}

export async function pruneScreenshots(db: SupabaseClient, panelId: string): Promise<void> {
  const { data } = await db
    .from("panel_screenshots")
    .select("id, path")
    .eq("panel_id", panelId)
    .order("requested_at", { ascending: false })
    .range(KEEP_PER_SCREEN, KEEP_PER_SCREEN + 50);
  const old = data ?? [];
  if (old.length === 0) return;
  const paths = old.map((r) => r.path as string | null).filter((p): p is string => Boolean(p));
  if (paths.length > 0) await db.storage.from("media").remove(paths);
  await db.from("panel_screenshots").delete().in("id", old.map((r) => r.id as string));
}

/** Worker sweep: copy pictures the callback couldn't finish, and give up on silent screens. */
export async function processScreenshots(db: SupabaseClient, now = new Date(), fetchImpl: typeof fetch = fetch) {
  const { data, error } = await db
    .from("panel_screenshots")
    .select("id, org_id, panel_id, source_url")
    .eq("status", "received")
    .limit(10);
  if (error) return { stored: 0, skipped: error.message };
  let stored = 0;
  for (const row of (data ?? []) as ReceivedRow[]) if (await storeScreenshot(db, row, fetchImpl)) stored++;

  await db
    .from("panel_screenshots")
    .update({ status: "failed", error: "The screen didn't send a picture back. It may be offline." })
    .eq("status", "waiting")
    .lt("requested_at", new Date(now.getTime() - WAIT_LIMIT_MS).toISOString());
  return { stored };
}
