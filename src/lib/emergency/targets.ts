// Which players an emergency message goes to, and what picture each needs.
// A chained wall is one player showing one wide picture; every other screen
// is its own player. Pure: relative imports only.

import { leadOf, wallGeometry, type Wall } from "../schedule/walls";

export interface ScreenLike {
  id: string;
  name: string;
  widthPx: number;
  heightPx: number;
}

export interface Output {
  /** The screen whose player receives the alert. */
  playerPanelId: string;
  /** Every screen this output lights up. */
  panelIds: string[];
  label: string;
  widthPx: number;
  heightPx: number;
  sizeKey: string;
  wallId: string | null;
}

export const sizeKey = (w: number, h: number) => `${w}x${h}`;

export function emergencyOutputs(screens: ScreenLike[], walls: Wall[]): Output[] {
  const byId = new Map(screens.map((s) => [s.id, s]));
  const covered = new Set<string>();
  const out: Output[] = [];
  for (const wall of walls) {
    if (wall.wiring !== "chained" || wall.members.length < 2) continue;
    if (!wall.members.every((m) => byId.has(m.panelId))) continue;
    const g = wallGeometry(wall);
    const ids = [...wall.members].sort((a, b) => a.position - b.position).map((m) => m.panelId);
    ids.forEach((id) => covered.add(id));
    out.push({
      playerPanelId: leadOf(wall).panelId,
      panelIds: ids,
      label: `${wall.name} (${ids.length} screens)`,
      widthPx: g.widthPx,
      heightPx: g.heightPx,
      sizeKey: sizeKey(g.widthPx, g.heightPx),
      wallId: wall.id,
    });
  }
  for (const s of screens) {
    if (covered.has(s.id)) continue;
    out.push({
      playerPanelId: s.id,
      panelIds: [s.id],
      label: s.name,
      widthPx: s.widthPx,
      heightPx: s.heightPx,
      sizeKey: sizeKey(s.widthPx, s.heightPx),
      wallId: null,
    });
  }
  return out;
}

/** Distinct picture sizes the chosen outputs need. */
export function neededSizes(outputs: Output[]): { key: string; widthPx: number; heightPx: number }[] {
  const seen = new Map<string, { key: string; widthPx: number; heightPx: number }>();
  for (const o of outputs) if (!seen.has(o.sizeKey)) seen.set(o.sizeKey, { key: o.sizeKey, widthPx: o.widthPx, heightPx: o.heightPx });
  return [...seen.values()];
}

/**
 * The part of the alert picture one screen shows: the whole picture, or its
 * own slice of a chained wall's wide picture.
 */
export function sliceFor(
  screenId: string,
  outputs: Output[],
  walls: Wall[],
): { sizeKey: string; offsetPx: number; canvasWidthPx: number } | null {
  const o = outputs.find((x) => x.panelIds.includes(screenId));
  if (!o) return null;
  if (!o.wallId) return { sizeKey: o.sizeKey, offsetPx: 0, canvasWidthPx: o.widthPx };
  const wall = walls.find((w) => w.id === o.wallId);
  if (!wall) return null;
  const g = wallGeometry(wall);
  const i = o.panelIds.indexOf(screenId);
  return { sizeKey: o.sizeKey, offsetPx: g.offsets[i] ?? 0, canvasWidthPx: g.widthPx };
}
