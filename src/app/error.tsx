"use client";

// Shown when a page or a button's action fails unexpectedly. In production the
// server's own message is hidden, so this explains the usual causes in plain
// words and offers a way back. (Layout and look: the redesign may restyle this.)

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-5 py-16">
      <h1 className="mb-2 text-2xl font-bold">That didn&apos;t go through</h1>
      <p className="mb-6 text-sm text-muted">
        Your role may not allow this, or the connection dropped for a moment. Nothing on your screens has changed.
        Try again, or go back and pick another option.
      </p>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => retry()} className="rounded-xl bg-cloud px-4 py-2 text-sm font-semibold text-white hover:bg-cloud-hover">
          Try again
        </button>
        <Link href="/o" className="rounded-xl border border-line px-4 py-2 text-sm font-semibold">
          Back to the start
        </Link>
      </div>
      {digest && <p className="mt-8 text-xs text-muted">If this keeps happening, tell Vistrel support this code: {digest}</p>}
    </main>
  );
}
