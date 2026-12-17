import { DEFAULT_SIZE } from "./data";

export interface SizeOption {
  label: string;
  widthPx: number;
  heightPx: number;
}

/** One size per distinct screen shape, named after the screens that have it. */
export function screenSizes(screens: { name: string; widthPx: number; heightPx: number }[]): SizeOption[] {
  const sizes: SizeOption[] = [];
  for (const s of screens) {
    const found = sizes.find((z) => z.widthPx === s.widthPx && z.heightPx === s.heightPx);
    if (found) found.label = `${found.label.split(" (")[0]}, ${s.name} (${s.widthPx}×${s.heightPx})`;
    else sizes.push({ label: `${s.name} (${s.widthPx}×${s.heightPx})`, widthPx: s.widthPx, heightPx: s.heightPx });
  }
  if (sizes.length === 0) {
    sizes.push({ label: `Portrait poster (${DEFAULT_SIZE.widthPx}×${DEFAULT_SIZE.heightPx})`, ...DEFAULT_SIZE });
  }
  return sizes;
}
