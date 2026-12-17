import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { authorizeUrl, canvaConfig, redirectUri } from "@/lib/canva/client";
import { OAUTH_COOKIE, pkcePair, randomState } from "@/lib/canva/seal";



// Starts "Connect Canva": remembers a one-time state + PKCE verifier in a
// short-lived cookie, then sends the person to Canva to approve access.
export async function GET(request: NextRequest) {
  await requireUser();
  const { origin, searchParams } = request.nextUrl;
  const slug = searchParams.get("slug") ?? "";
  const back = /^[a-z0-9-]{1,80}$/.test(slug) ? `/o/${slug}/library/canva` : "/o";
  const cfg = canvaConfig();
  if (!cfg) return NextResponse.redirect(`${origin}${back}`);

  const { verifier, challenge } = pkcePair();
  const state = randomState();
  const redirect = redirectUri(origin);
  const res = NextResponse.redirect(authorizeUrl(cfg, { challenge, state, redirect }));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, verifier, back, redirect }), {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax",
    path: "/api/canva",
    maxAge: 600,
  });
  return res;
}
