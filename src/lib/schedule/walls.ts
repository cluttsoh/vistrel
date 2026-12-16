// Screens hung side by side ("walls", stored as panel_groups). Pure functions
// shared by the browser preview and the publish worker, so both agree on
// which picture lands on which screen.
//
// Relative imports only: the publish worker bundles this file for Netlify.

/**
 * How the screens in a group get their pictures:
 *   separate: every screen has its own player and its own program. A design
 *             made for the group plays its matching slice on each screen.
 *   chained:  the screens are daisy-chained over HDMI and the first screen's
 *             player drives the whole wall as one wide canvas (set once in
 *             ViPlex Express). Only that player receives programs.
 */
export type Wiring = "separate" | "chained";

export interface WallMember {
  panelId: string;
  position: number;
  widthPx: number;
  heightPx: number;
}

export interface Wall {
  id: string;
  name: string;
  wiring: Wiring;
  /** Left to right. */
  members: WallMember[];
}

/** Where one screen sits in a wall: the nth of `size` screens, from the left. */
export interface WallSlot {
  groupId: string;
  size: number;
  position: number;
}

/** Slots a screen holds, one per wall it is in. */
export function slotsFor(panelId: string, walls: Wall[]): WallSlot[] {
  const out: WallSlot[] = [];
  for (const w of walls) {
    const ordered = [...w.members].sort((a, b) => a.position - b.position);
    const i = ordered.findIndex((m) => m.panelId === panelId);
    if (i >= 0) out.push({ groupId: w.id, size: ordered.length, position: i });
  }
  return out;
}

/** The chained wall a screen belongs to, if any. */
export function chainedWallOf(panelId: string, walls: Wall[]): Wall | null {
  return walls.find((w) => w.wiring === "chained" && w.members.some((m) => m.panelId === panelId)) ?? null;
}

/** First screen (leftmost) of a wall: its player drives a chained wall. */
export function leadOf(wall: Wall): WallMember {
  return [...wall.members].sort((a, b) => a.position - b.position)[0];
}

/** For a chained wall that isn't driven by this screen, the screen that drives it. */
export function chainedLeadFor(panelId: string, walls: Wall[]): string | null {
  const wall = chainedWallOf(panelId, walls);
  if (!wall || wall.members.length < 2) return null;
  const lead = leadOf(wall).panelId;
  return lead === panelId ? null : lead;
}

/** Pixel width of the whole wall and each screen's left edge on it. */
export function wallGeometry(wall: Wall): { widthPx: number; heightPx: number; offsets: number[] } {
  const ordered = [...wall.members].sort((a, b) => a.position - b.position);
  const offsets: number[] = [];
  let x = 0;
  for (const m of ordered) {
    offsets.push(x);
    x += m.widthPx;
  }
  return { widthPx: x, heightPx: ordered[0]?.heightPx ?? 0, offsets };
}

/** A slide that is one slice of a design made for screens side by side. */
export interface PartRef {
  designId: string;
  part: number;
  /** How many slices the design has. */
  parts: number;
}

/**
 * The slides one screen actually plays. Where a playlist holds a design made
 * for a wall the screen is part of (same number of screens), the screen plays
 * its own slice, whichever slice was added to the playlist. Adding several
 * slices of one design in a row counts once, so the wall shows the whole
 * picture together for the first slice's time.
 *
 * The result has the same length for every slot of a wall, so screens of one
 * wall stay in step slide for slide.
 */
export function slidesForSlot<T>(
  slides: T[],
  slots: WallSlot[],
  refOf: (slide: T) => PartRef | null,
  swap: (slide: T, designId: string, part: number) => T | null,
): T[] {
  const out: T[] = [];
  let lastDesign: string | null = null;
  for (const slide of slides) {
    const ref = refOf(slide);
    if (!ref || ref.parts < 2) {
      out.push(slide);
      lastDesign = null;
      continue;
    }
    const slot = slots.find((s) => s.size === ref.parts);
    if (!slot) {
      out.push(slide);
      lastDesign = null;
      continue;
    }
    if (lastDesign === ref.designId) continue;
    lastDesign = ref.designId;
    out.push(swap(slide, ref.designId, slot.position) ?? slide);
  }
  return out;
}

