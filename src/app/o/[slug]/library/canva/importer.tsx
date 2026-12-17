"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Notice, Select } from "@/components/ui";
import type { CanvaDesign } from "@/lib/canva/client";
import type { Fit, ImportKind } from "@/lib/canva/plan";
import type { SizeOption } from "@/lib/content/sizes";
import { runCanvaImport } from "./run-import";

interface Props {
  slug: string;
  orgId: string;
  designs: CanvaDesign[];
  /** Design id -> graphics already in the library from it. */
  imported: Record<string, number>;
  sizes: SizeOption[];
  places: { id: string | null; label: string }[];
  defaultPlace: string | null;
  needsApproval: boolean;
}

export function CanvaImporter({ slug, orgId, designs, imported, sizes, places, defaultPlace, needsApproval }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<CanvaDesign | null>(null);
  const [sizeIndex, setSizeIndex] = useState(0);
  const [fit, setFit] = useState<Fit>("fill");
  const [kind, setKind] = useState<ImportKind>("image");
  const [pages, setPages] = useState<number[]>([]);
  const [place, setPlace] = useState<string>(defaultPlace ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: "info" | "warn" | "error"; text: string; reconnect?: boolean } | null>(null);

  const size = sizes[sizeIndex];
  const pageCount = selected?.pageCount ?? 1;

  function pick(d: CanvaDesign) {
    setSelected(d);
    setResult(null);
    setPages(d.pageCount && d.pageCount > 1 ? [1] : []);
    // Start with the screen size closest to the design's shape.
    if (d.thumbnail) {
      const shape = d.thumbnail.width / d.thumbnail.height;
      let best = 0;
      sizes.forEach((s, i) => {
        if (Math.abs(s.widthPx / s.heightPx - shape) < Math.abs(sizes[best].widthPx / sizes[best].heightPx - shape)) best = i;
      });
      setSizeIndex(best);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function togglePage(p: number) {
    setPages((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p].sort((a, b) => a - b)));
  }

  async function bringIn() {
    if (!selected) return;
    setResult(null);
    try {
      const res = await runCanvaImport(
        {
          slug, orgId, designId: selected.id, pages, kind, fit,
          widthPx: size.widthPx, heightPx: size.heightPx, campusId: place || null,
        },
        setBusy,
      );
      const what = res.count === 1 ? "1 graphic" : `${res.count} graphics`;
      setResult({ tone: res.warning ? "warn" : "info", text: `Added ${what} to your library.${res.warning ? ` ${res.warning}` : ""}` });
      router.refresh();
    } catch (err) {
      setResult({ tone: "error", text: (err as Error).message, reconnect: (err as { reconnect?: boolean }).reconnect });
    } finally {
      setBusy(null);
    }
  }

  const shapeWarning =
    selected?.thumbnail && Math.abs(selected.thumbnail.width / selected.thumbnail.height - size.widthPx / size.heightPx) > 0.02
      ? fit === "fill"
        ? "This design is a different shape from the screen, so its edges will be trimmed."
        : fit === "fit"
          ? "This design is a different shape from the screen, so it gets a soft blurred background."
          : "This design is a different shape from the screen. Panels will crop it to fill."
      : null;

  return (
    <>
      {selected && (
        <Card className="mb-6">
          <div className="grid gap-5 md:grid-cols-[180px_1fr]">
            <div className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-lg bg-midnight-3 p-3">
              {selected.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={selected.thumbnail.url} alt="" className="max-h-full max-w-full rounded-[3px] object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" />
              )}
            </div>
            <div className="space-y-4">
              <div>
                <p className="font-semibold">{selected.title || "Untitled design"}</p>
                <p className="text-xs text-muted">
                  {pageCount > 1 ? `${pageCount} pages` : "1 page"}
                  {imported[selected.id] ? ` · already in your library (${imported[selected.id]})` : ""}
                </p>
              </div>

              {pageCount > 1 && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-silver">Pages to bring in (each becomes its own graphic)</legend>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: Math.min(pageCount, 20) }, (_, i) => i + 1).map((p) => (
                      <label
                        key={p}
                        className={`flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-md border px-2 text-sm ${
                          pages.includes(p) ? "border-cloud bg-cloud/10 text-snow" : "border-line text-muted"
                        }`}
                      >
                        <input type="checkbox" className="sr-only" checked={pages.includes(p)} onChange={() => togglePage(p)} />
                        {p}
                      </label>
                    ))}
                  </div>
                  {pageCount > 20 && <p className="mt-1 text-xs text-muted">Up to 20 pages at a time.</p>}
                </fieldset>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Select label="Bring in as" value={kind} onChange={(e) => setKind(e.target.value as ImportKind)}>
                  <option value="image">Picture</option>
                  <option value="video">Video (for animated designs)</option>
                </Select>
                <Select label="Size for" value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
                  {sizes.map((s, i) => (
                    <option key={s.label} value={i}>{s.label}</option>
                  ))}
                </Select>
                {kind === "image" && (
                  <Select label="If the shape doesn't match" value={fit} onChange={(e) => setFit(e.target.value as Fit)}>
                    <option value="fill">Fill the screen (trim the edges)</option>
                    <option value="fit">Show it all (soft blurred background)</option>
                    <option value="original">Keep Canva&apos;s size</option>
                  </Select>
                )}
                {places.length > 1 && (
                  <Select label="Add to" value={place} onChange={(e) => setPlace(e.target.value)}>
                    {places.map((p) => (
                      <option key={p.id ?? "shared"} value={p.id ?? ""}>{p.label}</option>
                    ))}
                  </Select>
                )}
              </div>

              {kind === "image" && shapeWarning && <p className="text-xs text-amber-300">{shapeWarning}</p>}
              {kind === "video" && (
                <p className="text-xs text-muted">Canva makes the video at the closest standard size for this screen. Longer videos take a minute or two.</p>
              )}
              {needsApproval && <p className="text-xs text-muted">New graphics wait for an editor to approve them before they can go on screens.</p>}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={bringIn} disabled={busy !== null || (pageCount > 1 && pages.length === 0)}>
                  {busy ?? "Bring into library"}
                </Button>
                <button type="button" className="min-h-11 text-sm text-muted hover:text-snow" onClick={() => setSelected(null)} disabled={busy !== null}>
                  Cancel
                </button>
                {selected.editUrl && (
                  <a href={selected.editUrl} target="_blank" rel="noreferrer" className="min-h-11 content-center text-sm text-muted hover:text-snow">
                    Open in Canva
                  </a>
                )}
              </div>

              {result && (
                <Notice tone={result.tone}>
                  {result.text}{" "}
                  {result.tone !== "error" && <Link href={`/o/${slug}/library`} className="underline">See your library</Link>}
                  {result.reconnect && <a href={`/api/canva/connect?slug=${encodeURIComponent(slug)}`} className="underline">Connect Canva again</a>}
                </Notice>
              )}
            </div>
          </div>
        </Card>
      )}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {designs.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => pick(d)}
              disabled={busy !== null}
              className={`block w-full overflow-hidden rounded-2xl border bg-midnight-2 text-left transition hover:border-cloud ${
                selected?.id === d.id ? "border-cloud" : "border-line"
              }`}
            >
              <div className="relative flex aspect-[4/5] items-center justify-center bg-midnight-3 p-3">
                {d.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.thumbnail.url} alt="" className="max-h-full max-w-full rounded-[3px] object-contain shadow-[0_12px_22px_-10px_rgba(16,24,48,0.55)]" loading="lazy" />
                ) : (
                  <span className="text-xs text-muted">No preview</span>
                )}
                {imported[d.id] && (
                  <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
                    In library
                  </span>
                )}
              </div>
              <div className="p-3">
                <p className="truncate text-sm font-semibold">{d.title || "Untitled design"}</p>
                <p className="text-xs text-muted">
                  {d.pageCount && d.pageCount > 1 ? `${d.pageCount} pages · ` : ""}
                  {d.updatedAt ? `edited ${new Date(d.updatedAt * 1000).toLocaleDateString()}` : ""}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
