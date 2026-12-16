"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";

export interface AccountState {
  error?: string;
  saved?: string;
}

// Everyone signs in first with an emailed (or staff-copied) link. Setting a
// password here means they never depend on email delivery again.
export async function saveAccount(_: AccountState, formData: FormData): Promise<AccountState> {
  const { supabase, userId } = await requireUser();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  const { error: nameError } = await supabase.from("profiles").update({ full_name: fullName || null }).eq("id", userId);
  if (nameError) return { error: "Couldn't save your name. Try again." };

  if (password) {
    if (password.length < 8) return { error: "Use at least 8 characters for your password." };
    if (password !== confirm) return { error: "The two passwords don't match." };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      if (error.code === "weak_password") return { error: "That password is too easy to guess. Try a longer one." };
      if (error.code === "same_password") return { error: "That's already your password." };
      if (error.code === "reauthentication_needed") return { error: "For safety, sign out, sign in with a fresh link, then set your password." };
      return { error: "Couldn't set your password. Try again." };
    }
    revalidatePath("/account");
    return { saved: "Saved. Next time you can sign in with your email and this password." };
  }
  revalidatePath("/account");
  return { saved: "Saved." };
}
