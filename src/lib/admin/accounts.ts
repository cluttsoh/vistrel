import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

// Accounts and invitations, shared by the staff admin and the church Settings page.
//
// Email delivery: Supabase's built-in mailer only reaches a few addresses an hour
// (and, without custom SMTP, only the project's own team). So every invite
// reports honestly whether an email went out, and staff can always copy a
// one-time sign-in link to send themselves.

export function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

export const ORG_ROLES = ["owner", "admin", "editor", "contributor"] as const;
export type OrgRoleName = (typeof ORG_ROLES)[number];
export const STAFF_ROLES = ["platform_owner", "support", "installer", "read_only"] as const;
export type StaffRoleName = (typeof STAFF_ROLES)[number];

export function cleanEmail(value: FormDataEntryValue | null): string {
  const email = String(value ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That doesn't look like a valid email address.");
  return email;
}

export function isOrgRole(value: unknown): value is OrgRoleName {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value);
}

export function isStaffRole(value: unknown): value is StaffRoleName {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export type EmailOutcome = "sent" | "existing" | "not_sent";

export interface AccountResult {
  userId: string | null;
  email: EmailOutcome;
  /** Plain words for the page, when the email didn't go out. */
  note?: string;
}

/** Plain words for why Supabase didn't send an invite email. */
export function inviteFailureNote(code: string | undefined, status: number | undefined): string {
  if (code === "over_email_send_rate_limit" || status === 429) {
    return "The invite email wasn't sent: the email limit for this hour was reached. Copy a sign-in link and send it yourself.";
  }
  if (code === "email_address_not_authorized") {
    return "The invite email wasn't sent: the email service only delivers to approved addresses until custom SMTP is set up. Copy a sign-in link and send it yourself.";
  }
  return "The invite email wasn't sent. Copy a sign-in link and send it yourself.";
}

/** Finds an existing account by email (profiles mirror auth.users). */
export async function findUserId(email: string, admin: SupabaseClient = createAdminClient()): Promise<string | null> {
  const { data } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/**
 * Makes sure the person has an account and tries to email them an invitation.
 * Existing accounts get no email: their invitation shows up the next time they sign in.
 */
export async function ensureAccount(email: string): Promise<AccountResult> {
  const admin = createAdminClient();
  const existing = await findUserId(email, admin);
  if (existing) {
    return {
      userId: existing,
      email: "existing",
      note: "They already have an account, so no email was sent. It shows up next time they sign in, or copy a sign-in link for them.",
    };
  }
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${siteUrl()}/auth/callback?next=/o`,
  });
  if (!error) return { userId: data.user?.id ?? null, email: "sent" };

  console.warn("invite email failed", { code: error.code, status: error.status });
  // The email failed, but the account must still exist so a copied link works.
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  const userId = created.data.user?.id ?? (await findUserId(email, admin));
  return { userId, email: "not_sent", note: inviteFailureNote(error.code, error.status) };
}

/**
 * A one-time sign-in link that lands on /o (which accepts invitations). Nothing
 * is emailed; staff copy it into their own email or text message. It works once
 * and expires after the project's email link lifetime (1 hour by default).
 */
export async function createSignInLink(email: string): Promise<string> {
  const admin = createAdminClient();
  let result = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (result.error) {
    // No account yet: an invite link creates it.
    result = await admin.auth.admin.generateLink({ type: "invite", email });
  }
  if (result.error || !result.data.properties?.hashed_token) {
    throw new Error(result.error?.message ?? "Couldn't make a sign-in link.");
  }
  const { hashed_token, verification_type } = result.data.properties;
  const params = new URLSearchParams({ token_hash: hashed_token, type: verification_type, next: "/o" });
  return `${siteUrl()}/auth/confirm?${params}`;
}

/** Audit entry written with the service role on behalf of a staff member. */
export async function writeStaffAudit(
  entry: {
    orgId: string | null;
    actorId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
  },
  admin: SupabaseClient = createAdminClient(),
) {
  await admin.from("audit_log").insert({
    org_id: entry.orgId,
    actor_id: entry.actorId,
    actor_is_staff: true,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    details: entry.details ?? {},
  });
}

/** Postgres "undefined column": the staff_setup migration hasn't been applied yet. */
export function isMissingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}
