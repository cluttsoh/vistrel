"use client";

import type { ReactNode } from "react";

/** A small submit button that asks first. Used inside server-action forms. */
export function ConfirmButton({ message, children }: { message: string; children: ReactNode }) {
  return (
    <button
      className="min-h-9 text-xs font-medium text-red-300 hover:text-red-200"
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}
