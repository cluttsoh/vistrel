// Turns the live widgets of a saved design into overlays on its pictures, for
// the publish worker. See src/lib/design/widgets.ts for the approach.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { DesignDoc, WidgetLayer } from "../design/types";
import { clockFormat, DATE_FORMAT, fitSize, playerFontIsSerif, widgetLayout, type Rect } from "../design/widgets";
import type { Overlay, OverlayBox } from "../vnnox/types";

/** Left edge and width of each picture a design is cut into. */
function partSpans(doc: DesignDoc): { x: number; w: number }[] {
  const screens = doc.screens && doc.screens.length > 1 ? doc.screens : [{ width: doc.width }];
  let x = 0;
  return screens.map((s) => {
    const span = { x, w: s.width };
    x += s.width;
    return span;
  });
}

function frac(r: Rect, span: { x: number; w: number }, height: number): OverlayBox {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const x = clamp((r.x - span.x) / span.w);
  const y = clamp(r.y / height);
  return { x, y, w: Math.min(1 - x, r.w / span.w), h: Math.min(1 - y, r.h / height) };
}

/**
 * Overlays for one picture of a design. A widget belongs to the picture its
 * centre is on. `signed` maps storage paths of countdown pages to URLs.
 */
export function overlaysForPart(
  doc: DesignDoc,
  part: number,
  timeZone: string,
  signed: Map<string, string>,
): Overlay[] {
  const span = partSpans(doc)[part];
  if (!span) return [];
  const out: Overlay[] = [];
  for (const layer of doc.layers ?? []) {
    if (layer.kind !== "widget" || layer.hidden) continue;
    const l = layer as WidgetLayer;
    const cx = l.x + l.w / 2;
    if (cx < span.x || cx >= span.x + span.w) continue;
    const lay = widgetLayout(l);
    const text = { color: l.valueColor, serif: playerFontIsSerif(l.font), bold: l.weight >= 600 };
    if (l.widget === "clock") {
      const hour12 = l.hour12 !== false;
      out.push({
        kind: "clock",
        ...text,
        box: frac(lay.rows[0], span, doc.height),
        fontSizePx: Math.round(fitSize(lay.rows[0], hour12 ? 8 : 5)),
        format: clockFormat(hour12),
        timeZone,
        background: l.plate,
      });
      if (lay.rows[1]) {
        out.push({
          kind: "clock",
          ...text,
          color: l.labelColor,
          box: frac(lay.rows[1], span, doc.height),
          fontSizePx: Math.round(fitSize(lay.rows[1], 15, 0.62)),
          format: DATE_FORMAT,
          timeZone,
          background: l.plate,
        });
      }
    } else if (l.widget === "weather") {
      if (l.lat == null || l.lon == null) continue;
      out.push({
        kind: "weather",
        ...text,
        box: frac(lay.value, span, doc.height),
        fontSizePx: Math.round(fitSize(lay.value, 16)),
        place: (l.place || "").slice(0, 100),
        lat: l.lat,
        lon: l.lon,
        fahrenheit: (l.unit ?? "F") === "F",
      });
    } else if (l.html) {
      const url = signed.get(l.html.path);
      if (!url) continue;
      out.push({ kind: "web", box: frac(lay.value, span, doc.height), url, md5: l.html.md5, sizeBytes: l.html.bytes });
    }
  }
  return out;
}

/** Storage paths of every countdown page a design uses. */
export function overlayPaths(doc: DesignDoc): string[] {
  return (doc.layers ?? []).flatMap((l) => (l.kind === "widget" && l.html && !l.hidden ? [l.html.path] : []));
}
