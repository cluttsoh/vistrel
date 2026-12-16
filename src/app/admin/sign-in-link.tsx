"use client";

import { useActionState, useState } from "react";
import { makeSignInLink, type LinkState } from "./setup-actions";

/**
 * "Copy sign-in link": for when the invite email didn't arrive. Makes a
 * one-time link (nothing is emailed) that staff paste into their own email or text.
 */
export function SignInLinkButton({ email, orgId }: { email: string; orgId?: string }) {
  const [state, action, pending] = useActionState<LinkState, FormData>(makeSignInLink, {});
  const [copied, setCopied] = useState(false);
  return (
    <div className="text-xs">
      {!state.link && (
        <form action={action}>
          <input type="hidden" name="email" value={email} />
          {orgId && <input type="hidden" name="org_id" value={orgId} />}
          <button className="font-medium text-cloud hover:underline disabled:opacity-50" disabled={pending}>
            {pending ? "Making link…" : "Sign-in link"}
          </button>
        </form>
      )}
      {state.error && <p className="mt-1 text-red-300">{state.error}</p>}
      {state.link && (
        <div className="mt-1 space-y-1">
          <input
            readOnly
            value={state.link}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded border border-line bg-midnight px-2 py-1 font-mono text-[11px] text-silver"
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="font-medium text-cloud hover:underline"
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <span className="text-muted">Works once and expires in about an hour. Send it only to {email}.</span>
          </div>
        </div>
      )}
    </div>
  );
}
