"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { saveAccount, type AccountState } from "./actions";

export function AccountForm({ fullName }: { fullName: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(saveAccount, {});
  return (
    <form action={action} className="space-y-4">
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.saved && <Notice>{state.saved}</Notice>}
      <Field label="Your name" name="full_name" defaultValue={fullName} autoComplete="name" />
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} hint="Leave blank to keep your current way of signing in." />
      <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" />
      <Button className="w-full" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
    </form>
  );
}
