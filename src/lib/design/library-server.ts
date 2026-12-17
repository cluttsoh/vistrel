import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { findBuiltIn } from "./catalog";
import type { CanvasSize } from "./data";
import { isLibraryTemplateId, libraryTemplate, LIB_TEMPLATE } from "./library";
import { copyLibraryPictures, loadLibraryItem } from "./library-load";
import type { Shelf, Template } from "./templates";
import type { Brand, DesignDoc } from "./types";

/** A built-in template or a published library design, if this church may use it. */
export async function resolveTemplate(id: string | null | undefined, shelf: Shelf): Promise<Template | undefined> {
  if (!id) return undefined;
  if (!isLibraryTemplateId(id)) return findBuiltIn(id);
  const found = await loadLibraryItem(createAdminClient(), id.slice(LIB_TEMPLATE.length)).catch(() => null);
  if (!found || !found.shelves.includes(shelf)) return undefined;
  return libraryTemplate(found.item, found.shelves);
}

/** Builds a template for a church at one canvas size, ready to store as its design. */
export async function buildForChurch(template: Template, size: CanvasSize, brand: Brand, org: { id: string; time_zone?: string | null }): Promise<DesignDoc> {
  let doc = template.build(size.width, size.height, brand, { timeZone: org.time_zone || undefined, partWidths: size.partWidths });
  if (isLibraryTemplateId(template.id)) doc = await copyLibraryPictures(createAdminClient(), org.id, doc);
  if (size.partWidths.length > 1) doc.screens = size.partWidths.map((w, i) => ({ width: w, label: size.partLabels[i] }));
  return doc;
}
