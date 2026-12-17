// Exact picture sizes for screens hung side by side. Every screen model has a
// fixed pixel size, so a row of N screens is simply N widths wide and one
// screen tall. Shared by the Screens page, the group editor, the uploader and
// the downloadable size guide.

/** The most screens we offer to put side by side. */
export const MAX_SIDE_BY_SIDE = 6;

export interface WallSize {
  count: number;
  widthPx: number;
  heightPx: number;
}

/** 1 to `max` identical screens side by side. */
export function wallSizeChart(widthPx: number, heightPx: number, max = MAX_SIDE_BY_SIDE): WallSize[] {
  return Array.from({ length: max }, (_, i) => ({ count: i + 1, widthPx: widthPx * (i + 1), heightPx }));
}

export interface ScreenShape {
  /** The model name when the screens have one ("Vistrel Poster Pro P1.8"), else the screen names. */
  label: string;
  widthPx: number;
  heightPx: number;
  /** How many of the church's screens have this shape. */
  screens: number;
}

/** One entry per distinct screen size the church owns, most common first. */
export function screenShapes(panels: { model?: string | null; name: string; widthPx: number; heightPx: number }[]): ScreenShape[] {
  const out: (ScreenShape & { models: Set<string>; names: string[] })[] = [];
  for (const p of panels) {
    let s = out.find((x) => x.widthPx === p.widthPx && x.heightPx === p.heightPx);
    if (!s) {
      s = { label: "", widthPx: p.widthPx, heightPx: p.heightPx, screens: 0, models: new Set(), names: [] };
      out.push(s);
    }
    s.screens++;
    if (p.model?.trim()) s.models.add(p.model.trim());
    s.names.push(p.name);
  }
  return out
    .sort((a, b) => b.screens - a.screens)
    .map(({ models, names, ...s }) => ({
      ...s,
      label: models.size ? [...models].join(" / ") : names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", "),
    }));
}

/** "1080 × 1920" with thin spaces, as shown to people. */
export function px(widthPx: number, heightPx: number): string {
  return `${widthPx.toLocaleString("en-US")} × ${heightPx.toLocaleString("en-US")}`;
}

/**
 * How far to keep words and faces from the line where two screens meet, in
 * pixels. Panel frames leave a small gap there, so text across it reads badly.
 */
export function seamMargin(screenWidthPx: number): number {
  return Math.round(screenWidthPx * 0.05);
}

/** Why a set of screens can't make one picture, or null when they can. */
export function wallProblem(screens: { name: string; heightPx: number }[]): string | null {
  if (screens.length < 2) return null;
  const odd = screens.find((s) => s.heightPx !== screens[0].heightPx);
  if (!odd) return null;
  return `${odd.name} is ${odd.heightPx}px tall and ${screens[0].name} is ${screens[0].heightPx}px. Screens side by side must be the same height (the same model, or models with the same height) to share one picture.`;
}

/** Left edge of each screen across the whole picture. */
export function sliceOffsets(partWidths: number[]): number[] {
  const out: number[] = [];
  let x = 0;
  for (const w of partWidths) {
    out.push(x);
    x += w;
  }
  return out;
}
