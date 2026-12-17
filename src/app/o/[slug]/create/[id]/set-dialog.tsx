"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DesignPreview } from "@/components/design/design-preview";
import type { Picture } from "@/components/design/assets";
import { Button } from "@/components/ui";
import { resizeDoc, SOCIAL_SIZES, syncFromSource, withLinks, type Measure, type SetTarget } from "@/lib/design/resize";
import type { Brand, DesignDoc } from "@/lib/design/types";
import { isMoving } from "@/lib/design/motion";
import { publishDesign, type PublishContext } from "./publish-design";

export interface SetSibling {
  id: string;
  name: string;
  doc: DesignDoc;
  canChange: boolean;
}

interface Outcome {
  name: string;
  id?: string;
  error?: string;
  note?: string;
}

const short = (label: string) => label.replace(/\s*\(\d+×\d+\)\s*$/, "").replace(/:.*$/, "").slice(0, 40);

/**
 * Series kits: make this design at the church's other screen sizes and for
 * sharing online in one go, kept as a linked set, and later send changes
 * (words, colours, pictures, movement) to every size at once.
 */
export function SetDialog({
  doc,
  name,
  designId,
  templateId,
  sizes,
  siblings,
  ctx,
  brand,
  images,
  ready,
  measure,
  canSave,
  onSourceSaved,
  onClose,
}: {
  doc: DesignDoc;
  name: string;
  designId: string | null;
  templateId: string | null;
  sizes: SetTarget[];
  siblings: SetSibling[];
  ctx: PublishContext;
  brand: Brand;
  images: Map<string, Picture>;
  ready: boolean;
  measure: Measure;
  canSave: boolean;
  onSourceSaved: (doc: DesignDoc, id: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const have = useMemo(() => new Set([`${doc.width}x${doc.height}:${!!doc.series?.social}`, ...siblings.map((s) => `${s.doc.width}x${s.doc.height}:${!!s.doc.series?.social}`)]), [doc, siblings]);
  const key = (t: SetTarget) => `${t.width}x${t.height}:${!!t.social}`;
  const screenTargets = sizes.filter((t) => !t.social);
  const all = [...screenTargets, ...SOCIAL_SIZES];
  const [picked, setPicked] = useState<Set<string>>(() => new Set(screenTargets.filter((t) => !have.has(key(t))).map((t) => t.key)));
  const toggle = (k: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  const ownLabel = () => {
    const match = sizes.find((t) => t.width === doc.width && t.height === doc.height && (t.partWidths.length > 1) === ((doc.screens?.length ?? 0) > 1));
    return short(match?.label ?? `${doc.width}×${doc.height}`);
  };

  async function saveSource(seriesId: string): Promise<{ doc: DesignDoc; id: string } | null> {
    const source = withLinks({ ...doc, series: { id: seriesId, label: doc.series?.label ?? ownLabel(), ...(doc.series?.social ? { social: true } : {}) } });
    const res = await publishDesign(source, { designId, name, templateId }, ctx, (t) => setBusy(`This design: ${t}`));
    onSourceSaved(source, res.id);
    return { doc: source, id: res.id };
  }

  async function makeSet() {
    const targets = all.filter((t) => picked.has(t.key) && !have.has(key(t)));
    if (!targets.length) return;
    const results: Outcome[] = [];
    try {
      const src = await saveSource(doc.series?.id ?? crypto.randomUUID());
      if (!src) return;
      for (const [i, t] of targets.entries()) {
        const label = short(t.label);
        const sized: DesignDoc = { ...resizeDoc(src.doc, t, measure), series: { id: src.doc.series!.id, label, ...(t.social ? { social: true } : {}) } };
        const title = `${name} · ${label}`.slice(0, 120);
        try {
          const res = await publishDesign(sized, { designId: null, name: title, templateId }, ctx, (s) => setBusy(`${i + 1} of ${targets.length}, ${label}: ${s}`));
          results.push({ name: title, id: res.id, note: [res.stillNote, res.warning].filter(Boolean).join(" ") || undefined });
        } catch (err) {
          results.push({ name: title, error: (err as Error).message });
        }
      }
    } catch (err) {
      results.push({ name, error: (err as Error).message });
    } finally {
      setBusy(null);
      setOutcomes(results);
    }
  }

  async function sendToSet() {
    const results: Outcome[] = [];
    try {
      const src = await saveSource(doc.series!.id);
      if (!src) return;
      const targets = siblings.filter((s) => s.canChange);
      for (const [i, s] of targets.entries()) {
        try {
          const synced = syncFromSource(src.doc, s.doc, measure);
          const res = await publishDesign(synced, { designId: s.id, name: s.name, templateId }, ctx, (t) => setBusy(`${i + 1} of ${targets.length}, ${s.name}: ${t}`));
          results.push({ name: s.name, id: res.id, note: [res.stillNote, res.warning].filter(Boolean).join(" ") || undefined });
        } catch (err) {
          results.push({ name: s.name, error: (err as Error).message });
        }
      }
      for (const s of siblings.filter((x) => !x.canChange)) results.push({ name: s.name, error: "You can't change this one. Ask an editor." });
    } catch (err) {
      results.push({ name, error: (err as Error).message });
    } finally {
      setBusy(null);
      setOutcomes(results);
    }
  }

  const toMake = all.filter((t) => picked.has(t.key) && !have.has(key(t))).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Sizes and set" onClick={() => !busy && onClose()}>
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-line bg-midnight-2 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Every size, one design</h2>
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>Close</Button>
        </div>

        {busy ? (
          <p className="rounded-xl bg-cloud/10 p-4 text-sm text-silver" role="status">{busy}</p>
        ) : outcomes ? (
          <div className="space-y-3">
            <ul className="space-y-2">
              {outcomes.map((o, i) => (
                <li key={i} className="rounded-lg border border-line p-3 text-sm">
                  <span className="font-medium">{o.name}</span>
                  {o.error ? (
                    <p className="text-xs text-red-300">{o.error}</p>
                  ) : (
                    <>
                      {" "}
                      {o.id && o.id !== designId && (
                        <Link href={`/o/${ctx.slug}/create/${o.id}`} className="text-xs text-cloud underline">Open</Link>
                      )}
                      <p className="text-xs text-muted">{o.note ?? "Saved."}</p>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">Sizes for screens are in your library. Sizes for sharing online are in Your designs: open one and press Download.</p>
            <Button onClick={() => window.location.reload()}>Done</Button>
          </div>
        ) : (
          <div className="space-y-6">
            {siblings.length > 0 && (
              <section>
                <h3 className="text-sm font-semibold">This design&apos;s set</h3>
                <p className="mt-1 text-xs text-muted">Changed the words, a time, the colours or the photo? Send it to every size. Each size keeps its own layout.</p>
                <ul className="mt-3 flex flex-wrap gap-3">
                  {siblings.map((s) => (
                    <li key={s.id} className="w-36">
                      <Link href={`/o/${ctx.slug}/create/${s.id}`} className="block overflow-hidden rounded-md bg-black ring-1 ring-line hover:ring-cloud">
                        <DesignPreview doc={s.doc} brand={brand} images={images} ready={ready} width={144} label={s.name} timeZone={ctx.timeZone} />
                      </Link>
                      <p className="mt-1 truncate text-xs">{s.doc.series?.label ?? s.name}</p>
                    </li>
                  ))}
                </ul>
                {canSave && (
                  <Button className="mt-3" onClick={sendToSet}>
                    Save and send changes to {siblings.length === 1 ? "the other size" : `all ${siblings.length} other sizes`}
                  </Button>
                )}
              </section>
            )}

            <section>
              <h3 className="text-sm font-semibold">{siblings.length ? "Add more sizes" : "Make this design in other sizes"}</h3>
              <p className="mt-1 text-xs text-muted">Each size is laid out for its shape: wide walls spread out across the screens, social posts fit the frame. They stay linked, so later changes go to all of them.</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <fieldset>
                  <legend className="mb-1 text-xs font-medium text-silver">Your screens</legend>
                  {screenTargets.map((t) => (
                    <Choice key={t.key} label={t.label} on={picked.has(t.key)} done={have.has(key(t))} onToggle={() => toggle(t.key)} />
                  ))}
                </fieldset>
                <fieldset>
                  <legend className="mb-1 text-xs font-medium text-silver">For sharing online (download)</legend>
                  {SOCIAL_SIZES.map((t) => (
                    <Choice key={t.key} label={`${t.label} (${t.width}×${t.height})`} on={picked.has(t.key)} done={have.has(key(t))} onToggle={() => toggle(t.key)} />
                  ))}
                </fieldset>
              </div>
              {canSave ? (
                <Button className="mt-4" onClick={makeSet} disabled={toMake === 0}>
                  {toMake === 0 ? "Pick a size" : `Save and make ${toMake} ${toMake === 1 ? "size" : "sizes"}`}
                </Button>
              ) : (
                <p className="mt-4 text-xs text-muted">Making sizes needs a contributor role or higher.</p>
              )}
              <p className="mt-2 text-xs text-muted">This saves the design you&apos;re on first. New screen sizes go to your library{isMoving(doc) ? " as looping videos" : ""}; contributors&apos; graphics wait for approval as usual.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function Choice({ label, on, done, onToggle }: { label: string; on: boolean; done: boolean; onToggle: () => void }) {
  return (
    <label className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-sm ${done ? "text-muted" : "text-snow hover:bg-midnight-3"}`}>
      <input type="checkbox" checked={done || on} disabled={done} onChange={onToggle} className="h-4 w-4 accent-cloud" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {done && <span className="text-[11px]">in the set</span>}
    </label>
  );
}
