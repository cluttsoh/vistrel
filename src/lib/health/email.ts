// Sends alert emails through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
//
// Supabase's built-in mailer only sends sign-in emails, and only to the
// project team, so alerts need their own sender. Set in Netlify:
//   RESEND_API_KEY      an API key from resend.com (after verifying vistrel.cloud)
//   ALERT_EMAIL_FROM    e.g. "Vistrel Cloud <alerts@vistrel.cloud>"
//   STAFF_ALERT_EMAILS  optional, comma separated: Vistrel staff copied on every outage
// The same Resend account can be Supabase Auth's custom SMTP, which fixes invite emails too.
//
// Relative imports only: the publish worker bundles this file.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailResult {
  ok: boolean;
  error?: string;
}

export function emailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RESEND_API_KEY && env.ALERT_EMAIL_FROM);
}

export const EMAIL_NOT_SET_UP = "Alert email isn't set up yet (RESEND_API_KEY and ALERT_EMAIL_FROM in Netlify).";

export async function sendEmail(
  message: EmailMessage,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<EmailResult> {
  if (!emailConfigured(env)) return { ok: false, error: EMAIL_NOT_SET_UP };
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.ALERT_EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, error: `Email service answered ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Email failed: ${(err as Error).message}` };
  }
}

export function staffAlertEmails(env: Record<string, string | undefined> = process.env): string[] {
  return (env.STAFF_ALERT_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  // Netlify sets URL to the site's main address at build and run time.
  return (env.NEXT_PUBLIC_SITE_URL || env.URL || "http://localhost:3000").replace(/\/$/, "");
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
