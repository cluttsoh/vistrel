"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export interface LoginState {
  error?: string;
  sent?: boolean;
  email?: string;
}

// Supabase auth error codes -> plain words. Anything unknown gets a generic message
// and is logged so we can see it in the Netlify function logs.
function linkError(code: string | undefined, status: number | undefined): string {
  if (code === "over_email_send_rate_limit" || status === 429) {
    return "Too many sign-in emails were sent just now. Wait a minute and try again, or use your password.";
  }
  if (code === "otp_disabled" || code === "signup_disabled" || code === "user_not_found") {
    return "There's no Vistrel Cloud account for that email yet. Ask your admin for an invitation.";
  }
  if (code === "email_address_invalid" || code === "validation_failed") {
    return "That doesn't look like a valid email address.";
  }
  return "We couldn't send a sign-in link right now. Try your password, or try again in a minute.";
}

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  // Only allow same-site relative paths.
  return next.startsWith("/") && !next.startsWith("//") ? next : "/o";
}

async function origin() {
  const h = await headers();
  return process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}

export async function signInWithPassword(_: LoginState, formData: FormData): Promise<LoginState> {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: String(formData.get("password") ?? ""),
  });
  if (error) {
    if (error.code === "email_not_confirmed") {
      return { email, error: "This account hasn't been confirmed yet. Use the link in your invitation email first." };
    }
    return { email, error: "That email and password didn't match. Try again, or email me a sign-in link." };
  }
  redirect(safeNext(formData.get("next")));
}

export async function sendMagicLink(_: LoginState, formData: FormData): Promise<LoginState> {
  const supabase = await createClient();
  const next = safeNext(formData.get("next"));
  const email = String(formData.get("email") ?? "").trim();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      // Invite-only: never create an account from the sign-in page.
      shouldCreateUser: false,
      emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    console.warn("magic link failed", { code: error.code, status: error.status });
    return { email, error: linkError(error.code, error.status) };
  }
  return { sent: true, email };
}

export async function signInWithGoogle(formData: FormData) {
  const supabase = await createClient();
  const next = safeNext(formData.get("next"));
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}
