"use client";

import { useMemo, useState } from "react";
import { useFontsReady, usePictures } from "@/components/design/assets";
import { DesignPreview } from "@/components/design/design-preview";
import { findBuiltIn } from "@/lib/design/catalog";
import { instantiate, readBrand } from "@/lib/design/library";
import { DEFAULT_BRAND, type Brand, type DesignDoc } from "@/lib/design/types";

/** Three made-up churches, so staff see how a pack looks in other colours. */
const SAMPLES: Brand[] = [
  { ...DEFAULT_BRAND, name: "Cedar Ridge Church" },
  { ...DEFAULT_BRAND, name: "Harbor Light Church", primary: "#1F3A5F", secondary: "#E07A5F", accent: "#F2CC8F", dark: "#0E1726", light: "#F7F4EE", headingFont: "playfair", bodyFont: "inter" },
  { ...DEFAULT_BRAND, name: "New Hope Fellowship", primary: "#6B2D5C", secondary: "#F0A04B", accent: "#F9D88C", dark: "#1C0F1A", light: "#FFF5EC", headingFont: "montserrat", bodyFont: "inter" },
];

export interface PreviewItem {
  key: string;
  name: string;
  /** a stored library design */
  doc?: DesignDoc;
  sourceBrand?: unknown;
  recolor?: boolean;
  /** or a built-in template id */
  templateId?: string;
}

export function PackPreviews({ items, urls, portrait = true }: { items: PreviewItem[]; urls: Record<string, string>; portrait?: boolean }) {
  const ready = useFontsReady();
  const images = usePictures(urls);
  const [sample, setSample] = useState(0);
  const [wide, setWide] = useState(!portrait);
  const brand = SAMPLES[sample];
  const W = wide ? 3240 : 1080;
  const H = 1920;
  const docs = useMemo(
    () =>
      items.map((it) => {
        if (it.templateId) return findBuiltIn(it.templateId)?.build(W, H, brand, { partWidths: wide ? [1080, 1080, 1080] : [W] }) ?? null;
        if (it.doc) return instantiate({ doc: it.doc, sourceBrand: readBrand(it.sourceBrand), recolor: it.recolor !== false }, W, H, brand, wide ? [1080, 1080, 1080] : [W]);
        return null;
      }),
    [items, brand, W, wide],
  );
  const cardW = wide ? 360 : 170;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">See it for</span>
        {SAMPLES.map((s, i) => (
          <button
            key={s.name}
            onClick={() => setSample(i)}
            aria-pressed={i === sample}
            className={`flex min-h-9 items-center gap-2 rounded-full border px-3 ${i === sample ? "border-cloud bg-cloud/10 text-snow" : "border-line text-muted hover:text-snow"}`}
          >
            <span className="flex">
              {[s.primary, s.secondary, s.accent].map((c) => (
                <span key={c} className="h-3 w-3 rounded-full ring-1 ring-black/10" style={{ background: c }} />
              ))}
            </span>
            {s.name}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <button onClick={() => setWide((v) => !v)} aria-pressed={wide} className={`min-h-9 rounded-full border px-3 ${wide ? "border-cloud bg-cloud/10 text-snow" : "border-line text-muted hover:text-snow"}`}>
          {wide ? "3 screens side by side" : "One portrait poster"}
        </button>
      </div>
      <ul className="flex gap-4 overflow-x-auto pb-2">
        {items.map((it, i) => (
          <li key={it.key} className="shrink-0" style={{ width: cardW }}>
            <div className="overflow-hidden rounded-xl bg-black ring-1 ring-line">
              {docs[i] ? <DesignPreview doc={docs[i]!} brand={brand} images={images} ready={ready} width={cardW} label={it.name} timeZone="America/New_York" /> : <div className="p-4 text-xs text-muted">Can&apos;t show this one.</div>}
            </div>
            <p className="mt-2 truncate text-sm font-medium">{it.name}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One church design as it is, for the "add a design" picker. */
export function DesignThumb({ doc, url, brand }: { doc: DesignDoc; url: Record<string, string>; brand: Brand }) {
  const ready = useFontsReady();
  const images = usePictures(url);
  const w = doc.width > doc.height ? 220 : 110;
  return <DesignPreview doc={doc} brand={brand} images={images} ready={ready} width={w} label="Design" timeZone="America/New_York" />;
}
