import { after, NextResponse, type NextRequest } from "next/server";
import { acceptableSourceUrl, hashToken, storeScreenshot } from "@/lib/health/screenshots";
import { createAdminClient } from "@/lib/supabase/admin";

// VNNOX posts screenshot results here: { playerId, playerTime, screenShotUrl }.
// Callbacks are NOT signed by NovaStar, so every noticeUrl we hand out carries
// a random one-time token; we keep only its hash on the panel_screenshots row.
// VNNOX wants an answer within 3 seconds, so we save the link, answer, and copy
// the picture afterwards (the publish worker finishes any copy that didn't).
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token || token.length < 32 || token.length > 100) {
    return NextResponse.json({ error: "missing token" }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
  } catch {
    // Not JSON: nothing we can use.
  }

  const db = createAdminClient();
  const { data: shot } = await db
    .from("panel_screenshots")
    .select("id, org_id, panel_id, status")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (!shot) return NextResponse.json({ error: "unknown token" }, { status: 404 });
  if (shot.status !== "waiting") return NextResponse.json({ ok: true }, { status: 200 });

  const url = acceptableSourceUrl(body.screenShotUrl);
  if (!url) {
    await db.from("panel_screenshots").update({ status: "failed", error: "The screen sent no picture." }).eq("id", shot.id);
    return NextResponse.json({ ok: true }, { status: 200 });
  }
  const playerTime = typeof body.playerTime === "string" ? body.playerTime.slice(0, 40) : null;
  await db
    .from("panel_screenshots")
    .update({ status: "received", source_url: url, player_time: playerTime, received_at: new Date().toISOString() })
    .eq("id", shot.id)
    .eq("status", "waiting");

  after(async () => {
    await storeScreenshot(db, { id: shot.id, org_id: shot.org_id, panel_id: shot.panel_id, source_url: url });
  });
  return NextResponse.json({ ok: true }, { status: 200 });
}
