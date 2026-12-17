import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { CanvaError, canvaConfig, connect } from "@/lib/canva/client";
import { OAUTH_COOKIE } from "@/lib/canva/seal";

// Canva sends the person back here after they approve (or decline) access.
export async function GET(request: NextRequest) {
  const { userId } = await requireUser();
  const { origin, searchParams } = request.nextUrl;
  let saved: { state?: string; verifier?: string; back?: string; redirect?: string } = {};
  try {
    saved = JSON.parse(request.cookies.get(OAUTH_COOKIE)?.value ?? "{}");
  } catch {
    saved = {};
  }
  const back = saved.back && /^\/o(\/[a-z0-9-]{1,80}\/library\/canva)?$/.test(saved.back) ? saved.back : "/o";
  const done = (params: Record<string, string>) => {
    const res = NextResponse.redirect(`${origin}${back}?${new URLSearchParams(params)}`);
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/canva" });
    return res;
  };

  const cfg = canvaConfig();
  const code = searchParams.get("code");
  if (searchParams.get("error")) return done({ error: "Canva wasn't connected. You can try again any time." });
  if (!cfg || !code || !saved.state || !saved.verifier || !saved.redirect || searchParams.get("state") !== saved.state) {
    return done({ error: "That Canva sign-in expired. Please press Connect Canva again." });
  }
  try {
    await connect(cfg, userId, code, saved.verifier, saved.redirect);
  } catch (err) {
    const message = err instanceof CanvaError ? "Canva didn't accept the sign-in. Please try again." : (err as Error).message;
    return done({ error: message });
  }
  return done({ notice: "Canva is connected. Pick a design to bring into your library." });
}
