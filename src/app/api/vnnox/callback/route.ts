import { NextResponse, type NextRequest } from "next/server";

// VNNOX posts screenshot results and status notices here. Callbacks are NOT
// signed by NovaStar, so every noticeUrl we hand out carries a one-time token
// that we match against the job that asked for it. Until screenshots are
// wired up, we only accept the call and log its shape.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "missing token" }, { status: 401 });
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Some notices may not be JSON; ignore for now.
  }

  // TODO(screenshots): look up publish_jobs by payload->>'callbackToken' with the
  // service role, copy the image (VNNOX links expire after 2 hours) into
  // storage, and mark the job done.
  console.log("vnnox callback", { tokenPrefix: token.slice(0, 6), keys: body && typeof body === "object" ? Object.keys(body) : [] });

  return NextResponse.json({ ok: true }, { status: 202 });
}
