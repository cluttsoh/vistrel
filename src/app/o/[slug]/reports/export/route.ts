import { NextResponse, type NextRequest } from "next/server";
import { loadPlayReport, mediaTitle, screenName } from "@/lib/reports/data";
import { csvCell, resolveRange } from "@/lib/reports/range";
import { loadOrg } from "@/lib/tenant";

const UUID = /^[0-9a-f-]{36}$/i;
const KIND_LABEL = { content: "Graphic", emergency: "Emergency message", idle: "Nothing planned", off: "Screen turned off", offline: "Screen offline" } as const;

// Play report as a spreadsheet (CSV): one row per day, screen and graphic,
// with the same filters as the Reports page. Access is the caller's own.
export async function GET(request: NextRequest, ctx: RouteContext<"/o/[slug]/reports/export">) {
  const { slug } = await ctx.params;
  const { supabase, org } = await loadOrg(slug);
  const q = request.nextUrl.searchParams;
  const pick = (k: string) => (UUID.test(q.get(k) ?? "") ? q.get(k) : null);
  const range = resolveRange({ range: q.get("range") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined }, org.time_zone);

  const result = await loadPlayReport(
    supabase,
    org,
    { range, panelId: pick("panel"), campusId: pick("campus"), mediaId: pick("media"), detail: true },
    { thumbnails: false },
  );
  if (!result.ready) return new NextResponse("Play reports aren't set up yet.", { status: 404 });

  const { report, screens, media } = result;
  const lines = [
    ["Date", "Screen", "What", "Graphic", "Times shown", "Minutes on screen"].map(csvCell).join(","),
    ...(report.detail ?? []).map((d) =>
      [
        d.day,
        screenName(screens, d.panel_id),
        KIND_LABEL[d.kind],
        d.kind === "content" ? mediaTitle(media, d.media_id, d.label) : d.kind === "emergency" ? (d.label ?? "") : "",
        d.kind === "content" ? Math.round(d.plays) : "",
        Math.round((d.seconds / 60) * 10) / 10,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  const name = `${org.slug}-play-report-${range.fromDate}-to-${range.toDate}.csv`;
  return new NextResponse(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
}
