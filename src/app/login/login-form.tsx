"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { sendMagicLink, signInWithGoogle, signInWithPassword, type LoginState } from "./actions";

export function LoginForm({ next, initialError }: { next: string; initialError?: string }) {
  const [mode, setMode] = useState<"password" | "link">("password");
  const [pwState, pwAction, pwPending] = useActionState<LoginState, FormData>(signInWithPassword, {});
  const [linkState, linkAction, linkPending] = useActionState<LoginState, FormData>(sendMagicLink, {});
  const error = (mode === "password" ? pwState.error : linkState.error) ?? initialError;

  return (
    <div className="space-y-5">
      {error && <Notice tone="error">{error}</Notice>}

      {mode === "password" ? (
        <form action={pwAction} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={pwState.email} />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          <Button className="w-full" disabled={pwPending}>
            {pwPending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      ) : linkState.sent ? (
        <Notice>Check your email for a sign-in link. You can close this tab.</Notice>
      ) : (
        <form action={linkAction} className="space-y-4">
          <input type="hidden" name="next" value={next} />
          <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={linkState.email} />
          <Button className="w-full" disabled={linkPending}>
            {linkPending ? "Sending…" : "Email me a sign-in link"}
          </Button>
        </form>
      )}

      <button
        type="button"
        onClick={() => setMode(mode === "password" ? "link" : "password")}
        className="w-full text-center text-sm text-cyan hover:underline"
      >
        {mode === "password" ? "No password? Email me a link instead" : "Use my password instead"}
      </button>

      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>

      <form action={signInWithGoogle}>
        <input type="hidden" name="next" value={next} />
        <Button variant="secondary" className="w-full">Continue with Google</Button>
      </form>
    </div>
  );
}
