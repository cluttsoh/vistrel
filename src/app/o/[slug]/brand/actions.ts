"use server";

import { revalidatePath } from "next/cache";
import { isHex } from "@/lib/design/color";
import { ownPath } from "@/lib/design/validate";
import { isFontKey } from "@/lib/design/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { discardUploads, isFreshUploadPath } from "@/lib/storage/discard";
import { loadOrg } from "@/lib/tenant";

export interface BrandInput {
  slug: string;
  displayName: string;
  tagline: string;
  primary: string;
  secondary: string;
  accent: string;
  dark: string;
  light: string;
  headingFont: string;
  bodyFont: string;
  /** a new logo the browser just uploaded, "" to remove it, or null to keep the current one */
  logoPath: string | null;
}

export async function saveBrand(input: BrandInput): Promise<{ error?: string }> {
  const { supabase, org, canEdit } = await loadOrg(input.slug);
  const admin = createAdminClient();
  const newLogo = input.logoPath && ownPath(input.logoPath, org.id) && input.logoPath.startsWith(`${org.id}/brand/`) && isFreshUploadPath(input.logoPath, org.id) ? input.logoPath : null;
  const fail = async (error: string) => {
    // Only leftovers nobody uses can go (never another file in the folder).
    if (newLogo) await discardUploads(org.id, [newLogo]);
    return { error };
  };
  if (!canEdit) return fail("Only editors can change the brand kit.");
  const colors = [input.primary, input.secondary, input.accent, input.dark, input.light];
  if (!colors.every(isHex)) return fail("Pick each colour again.");
  if (!isFontKey(input.headingFont) || !isFontKey(input.bodyFont)) return fail("Pick the fonts again.");
  if (input.logoPath && !newLogo) return fail("The logo isn't in your folder.");

  const { data: current } = await supabase.from("brand_kits").select("logo_path").eq("org_id", org.id).maybeSingle();
  const logo = input.logoPath === null ? (current?.logo_path ?? null) : newLogo;

  const hex6 = (c: string) => (c.length === 4 ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c).toUpperCase();
  const { error } = await supabase.from("brand_kits").upsert({
    org_id: org.id,
    display_name: input.displayName.trim().slice(0, 80) || null,
    tagline: input.tagline.trim().slice(0, 120) || null,
    color_primary: hex6(input.primary),
    color_secondary: hex6(input.secondary),
    color_accent: hex6(input.accent),
    color_dark: hex6(input.dark),
    color_light: hex6(input.light),
    heading_font: input.headingFont,
    body_font: input.bodyFont,
    logo_path: logo,
  });
  if (error) return fail("The brand kit couldn't be saved. Please try again.");

  // An old logo nobody points at any more can go.
  if (current?.logo_path && current.logo_path !== logo && ownPath(current.logo_path, org.id)) {
    await admin.storage.from("media").remove([current.logo_path]);
  }
  revalidatePath(`/o/${input.slug}/brand`);
  revalidatePath(`/o/${input.slug}/create`, "layout");
  return {};
}
