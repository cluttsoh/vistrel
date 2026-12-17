"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Fit, ImportKind } from "@/lib/canva/plan";
import { runCanvaImport } from "./run-import";

interface Props {
  slug: string;
  orgId: string;
  mediaId: string;
  designId: string;
  page: number | null;
  kind: ImportKind;
  fit: Fit;
  widthPx: number | null;
  heightPx: number | null;
  syncedAt: string | null;
}

/** "Update from Canva": re-exports the same design page at the same size and swaps the file in place. */
export function CanvaRefreshButton({ slug, orgId, mediaId, designId, page, kind, fit, widthPx, heightPx, syncedAt }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string; reconnect?: boolean } | null>(null);

  async function refresh() {
    setNote(null);
    try {
      const res = await runCanvaImport(
        {
          slug, orgId, designId, kind, fit, replaceId: mediaId, campusId: null,
          pages: page ? [page] : [],
          widthPx: widthPx ?? 1080,
          heightPx: heightPx ?? 1920,
        },
        setBusy,
      );
      setNote({ tone: "ok", text: res.warning ?? "Updated from Canva." });
      router.refresh();
    } catch (err) {
      setNote({ tone: "error", text: (err as Error).message, reconnect: (err as { reconnect?: boolean }).reconnect });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={refresh}
        disabled={busy !== null}
        title={syncedAt ? `Last brought in ${new Date(syncedAt).toLocaleString()}` : undefined}
        className="min-h-9 content-center font-medium text-cloud hover:underline disabled:opacity-60"
      >
        {busy ?? "Update from Canva"}
      </button>
      {note && (
        <p className={note.tone === "error" ? "text-red-300" : "text-silver"}>
          {note.text}
          {note.reconnect && (
            <>
              {" "}
              <a href={`/o/${slug}/library/canva`} className="underline">Connect Canva</a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
