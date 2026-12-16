import "server-only";

// Approval emails. In-app notices always work (Approvals tab and badge);
// email goes out only once Resend is set up (RESEND_API_KEY + ALERT_EMAIL_FROM).

import { emailConfigured, escapeHtml, sendEmail, siteUrl } from "@/lib/health/email";
import { createAdminClient } from "@/lib/supabase/admin";

interface Note {
  subject: string;
  lines: string[];
  linkPath: string;
  linkLabel: string;
}

function render(note: Note) {
  const url = `${siteUrl()}${note.linkPath}`;
  return {
    subject: note.subject,
    text: `${note.lines.join("\n\n")}\n\n${note.linkLabel}: ${url}\n`,
    html:
      note.lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("") +
      `<p><a href="${escapeHtml(url)}">${escapeHtml(note.linkLabel)}</a></p>`,
  };
}

async function emailsOf(userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const { data } = await createAdminClient().from("profiles").select("email").in("id", userIds);
  return [...new Set((data ?? []).map((p) => (p.email as string).toLowerCase()))];
}

/** Tells the people who can approve at that campus (church-wide approvers included). */
export async function emailApprovers(orgId: string, campusId: string | null, actorId: string, note: Note) {
  if (!emailConfigured()) return;
  try {
    const { data } = await createAdminClient()
      .from("memberships")
      .select("user_id, campus_id")
      .eq("org_id", orgId)
      .in("role", ["owner", "admin", "editor"]);
    const ids = (data ?? [])
      .filter((m) => m.campus_id === null || m.campus_id === campusId)
      .map((m) => m.user_id as string)
      .filter((id) => id !== actorId);
    const message = render(note);
    for (const to of await emailsOf([...new Set(ids)])) await sendEmail({ to, ...message });
  } catch (err) {
    console.error("emailApprovers failed", err);
  }
}

/** Tells the person who asked how it went. */
export async function emailRequester(userId: string | null, actorId: string, note: Note) {
  if (!emailConfigured() || !userId || userId === actorId) return;
  try {
    const message = render(note);
    for (const to of await emailsOf([userId])) await sendEmail({ to, ...message });
  } catch (err) {
    console.error("emailRequester failed", err);
  }
}
