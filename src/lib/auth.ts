import "server-only";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type StaffRole = "platform_owner" | "support" | "installer" | "read_only";

/** The signed-in user's id and email, verified from the JWT. Redirects if signed out. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  return { supabase, userId: claims.sub as string, email: (claims.email as string | undefined) ?? "" };
}

export async function getStaffRole(): Promise<StaffRole | null> {
  const { supabase, userId } = await requireUser();
  const { data } = await supabase.from("platform_staff").select("role").eq("user_id", userId).maybeSingle();
  return (data?.role as StaffRole | undefined) ?? null;
}

/** Staff-only pages and actions. Pass the roles allowed; none = any staff. */
export async function requireStaff(...roles: StaffRole[]) {
  const ctx = await requireUser();
  const role = await getStaffRole();
  if (!role || (roles.length > 0 && !roles.includes(role))) redirect("/o");
  return { ...ctx, staffRole: role };
}
