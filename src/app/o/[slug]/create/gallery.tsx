"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useCustomFonts, usePictures, useFontsReady } from "@/components/design/assets";
import { DesignPreview } from "@/components/design/design-preview";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, Select } from "@/components/ui";
import type { CanvasSize } from "@/lib/design/data";
import { blankDoc, CATEGORIES, PACKS, TEMPLATES, type PackId, type Shelf, type TemplateCategory } from "@/lib/design/templates";
import type { Brand, CustomFontKey, DesignDoc } from "@/lib/design/types";
import { isMoving } from "@/lib/design/motion";
import { addPack, deleteDesign, duplicateDesign } from "./actions";

export interface SavedDesign {
  id: string;
  name: string;
  parts: number;
  doc: DesignDoc;
  updatedAt: string;
  canChange: boolean;
  inLibrary: boolean;
}

interface Props {
  slug: string;
  brand: Brand;
  sizes: CanvasSize[];
  designs: SavedDesign[];
  urls: Record<string, string>;
  shelf: Shelf;
  canCreate: boolean;
  timeZone: string;
  /** the church's uploaded fonts */
  fonts: { key: CustomFontKey; label: string; url: string }[];
}

const CARD_W = 180;

export function Gallery({ slug, brand, sizes, designs, urls, shelf, canCreate, timeZone, fonts }: Props) {
  const builtIn = useFontsReady();
  const custom = useCustomFonts(fonts);
  const ready = builtIn && custom;
  const images = usePictures(urls);
  const [sizeKey, setSizeKey] = useState(sizes[0].key);
  const [category, setCategory] = useState<TemplateCategory | "all">("all");
  const size = sizes.find((s) => s.key === sizeKey) ?? sizes[0];

  const shelfTemplates = useMemo(() => TEMPLATES.filter((t) => t.shelves.includes(shelf)), [shelf]);
  const docs = useMemo(
    () => new Map(shelfTemplates.map((t) => [t.id, t.build(size.width, size.height, brand, { timeZone })])),
    [shelfTemplates, size.width, size.height, brand, timeZone],
  );
  const blank = useMemo(() => blankDoc(size.width, size.height, brand), [size.width, size.height, brand]);
  const shown = shelfTemplates.filter((t) => category === "all" || t.category === category);
  const usedCategories = CATEGORIES.filter((c) => shelfTemplates.some((t) => t.category === c.id));
  // Wide canvases get wider cards so the words stay readable.
  const cardW = size.width > size.height ? 340 : CARD_W;
  const packs = PACKS.map((p) => ({ ...p, templates: shelfTemplates.filter((t) => t.pack === p.id) })).filter((p) => p.templates.length > 0);
  const [pack, setPack] = useState<PackId>(() => {
    const m = new Date().getMonth();
    // Easter pack from January to April, Christmas the rest of the year.
    return m <= 3 && packs.some((p) => p.id === "easter") ? "easter" : (packs[0]?.id ?? "christmas");
  });
  const openPack = packs.find((p) => p.id === pack) ?? packs[0];
  const href = (template: string) => `/o/${slug}/create/new?template=${template}&size=${encodeURIComponent(size.key)}`;

  return (
    <div className="space-y-10">
      {designs.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Your designs</h2>
          <ul className="flex flex-wrap gap-4">
            {designs.map((d) => (
              <li key={d.id}>
                <Card className="overflow-hidden p-0" >
                  <Link href={`/o/${slug}/create/${d.id}`} className="block bg-black" aria-label={`Edit ${d.name}`}>
                    <DesignPreview doc={d.doc} brand={brand} images={images} ready={ready} width={d.doc.width > d.doc.height ? 300 : 150} label={d.name} timeZone={timeZone} />
                  </Link>
                  <div className="space-y-1 p-3" style={{ width: d.doc.width > d.doc.height ? 300 : 150 }}>
                    <p className="truncate text-sm font-semibold">{d.name}</p>
                    <p className="text-xs text-muted">
                      {d.doc.width}×{d.doc.height}
                      {d.parts > 1 && !d.doc.series?.social ? ` · ${d.parts} screens` : ""}
                      {isMoving(d.doc) ? " · moving" : ""}
                    </p>
                    {d.doc.series && (
                      <p className="truncate text-xs font-medium text-violet-ink" title="One design in several sizes, kept in step">
                        {d.doc.series.social ? "For sharing online" : "Set"}: {d.doc.series.label}
                      </p>
                    )}
                    {!d.inLibrary && !d.doc.series?.social && <p className="text-xs font-medium text-amber-300">Not in library yet: open and save</p>}
                    <div className="flex flex-wrap gap-3 pt-1">
                      <Link href={`/o/${slug}/create/${d.id}`} className="min-h-9 text-xs font-medium text-cloud hover:underline">Edit</Link>
                      {canCreate && (
                        <form action={duplicateDesign}>
                          <input type="hidden" name="slug" value={slug} />
                          <input type="hidden" name="id" value={d.id} />
                          <button className="min-h-9 text-xs font-medium text-muted hover:text-snow">Copy</button>
                        </form>
                      )}
                      {d.canChange && (
                        <form action={deleteDesign}>
                          <input type="hidden" name="slug" value={slug} />
                          <input type="hidden" name="id" value={d.id} />
                          <ConfirmButton message="Delete this design? Images you already saved stay in your library.">Delete</ConfirmButton>
                        </form>
                      )}
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      {openPack && (
        <section className="overflow-hidden rounded-3xl border border-warm-line bg-warm p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200/80">Seasonal packs</p>
              <h2 className="mt-1 text-2xl font-semibold">{openPack.name}</h2>
              <p className="mt-1 text-sm text-muted">{openPack.blurb} Every design comes in your colours, at the size you pick.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {packs.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPack(p.id)}
                  aria-pressed={p.id === openPack.id}
                  className={`min-h-10 rounded-full border px-4 text-sm font-medium ${p.id === openPack.id ? "border-amber-200/70 bg-amber-200/10 text-snow" : "border-line text-muted hover:text-snow"}`}
                >
                  {p.id === "christmas" ? "Christmas" : "Easter"}
                </button>
              ))}
              {canCreate && (
                <form action={addPack}>
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="pack" value={openPack.id} />
                  <input type="hidden" name="size" value={size.key} />
                  <button className="min-h-10 rounded-full bg-cloud px-5 text-sm font-semibold text-white hover:opacity-90">
                    Add all {openPack.templates.length} to my designs
                  </button>
                </form>
              )}
            </div>
          </div>
          <ul className="flex gap-4 overflow-x-auto pb-2">
            {openPack.templates.map((t) => {
              const doc = docs.get(t.id)!;
              const card = (
                <>
                  <div className="overflow-hidden rounded-xl ring-1 ring-white/10 transition group-hover:ring-cloud">
                    <DesignPreview doc={doc} brand={brand} images={images} ready={ready} width={cardW} label={`${t.name} template`} timeZone={timeZone} />
                  </div>
                  <p className="mt-2 text-sm font-medium">{t.name}</p>
                </>
              );
              return (
                <li key={t.id} className="shrink-0" style={{ width: cardW }}>
                  {canCreate ? <Link href={href(t.id)} className="group block">{card}</Link> : <div>{card}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Start from a template</h2>
            <p className="mt-1 text-sm text-muted">Shown in your brand colours, at the exact size of your screens.</p>
          </div>
          <div className="w-full sm:w-96">
            <Select label="Make it for" value={sizeKey} onChange={(e) => setSizeKey(e.target.value)}>
              {sizes.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </Select>
            {!sizes.some((s) => s.partWidths.length > 1) && (
              <p className="mt-1.5 text-xs text-muted">
                One picture across screens side by side?{" "}
                <Link href={`/o/${slug}/panels`} className="font-medium text-cloud hover:underline">Group them on Screens</Link> and the group shows up here.
              </p>
            )}
          </div>
        </div>

        <div role="tablist" aria-label="Template type" className="mb-5 flex gap-2 overflow-x-auto pb-1">
          {[{ id: "all" as const, label: "All" }, ...usedCategories].map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`min-h-10 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition ${
                category === c.id ? "border-cloud bg-cloud/15 text-snow" : "border-line text-muted hover:text-snow"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <ul className="flex flex-wrap gap-4">
          {canCreate && (
            <li>
              <Link href={href("blank")} className="group block">
                <div className="overflow-hidden rounded-xl ring-1 ring-line transition group-hover:ring-cloud">
                  <DesignPreview doc={blank} brand={brand} images={images} ready={ready} width={cardW} label="Blank design" />
                </div>
                <p className="mt-2 text-sm font-medium">Start blank</p>
              </Link>
            </li>
          )}
          {shown.map((t) => {
            const doc = docs.get(t.id)!;
            const card = (
              <>
                <div className="overflow-hidden rounded-xl ring-1 ring-line transition group-hover:ring-cloud">
                  <DesignPreview doc={doc} brand={brand} images={images} ready={ready} width={cardW} label={`${t.name} template`} timeZone={timeZone} />
                </div>
                <p className="mt-2 text-sm font-medium">{t.name}</p>
                <p className="text-xs text-muted">{CATEGORIES.find((c) => c.id === t.category)?.label}</p>
              </>
            );
            return (
              <li key={t.id} style={{ width: cardW }}>
                {canCreate ? (
                  <Link href={href(t.id)} className="group block">{card}</Link>
                ) : (
                  <div>{card}</div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
