"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useFontsReady, usePictures } from "@/components/design/assets";
import { DesignPreview } from "@/components/design/design-preview";
import { Button, Card, Field, Notice } from "@/components/ui";
import { contrast } from "@/lib/design/color";
import { findTemplate } from "@/lib/design/templates";
import { FONT_KEYS, FONTS, type Brand, type FontKey } from "@/lib/design/types";
import { createClient } from "@/lib/supabase/client";
import { saveBrand } from "./actions";

interface Props {
  slug: string;
  orgId: string;
  orgName: string;
  initial: Brand;
  urls: Record<string, string>;
  canEdit: boolean;
}

const COLOR_FIELDS: { key: keyof Pick<Brand, "primary" | "secondary" | "accent" | "dark" | "light">; label: string; hint: string }[] = [
  { key: "primary", label: "Main colour", hint: "Backgrounds and big areas" },
  { key: "secondary", label: "Second colour", hint: "Glows, badges, highlights" },
  { key: "accent", label: "Accent", hint: "Small words, times, arrows" },
  { key: "dark", label: "Darkest", hint: "Deep backgrounds" },
  { key: "light", label: "Lightest", hint: "Headlines on dark" },
];

const PREVIEWS = ["way-three", "way-hero", "service-times", "event-date"];

/** Turns any logo (PNG, JPG, WebP or SVG) into a transparent PNG up to 1200 px. */
async function logoToPng(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file couldn't be read as a picture."));
      i.src = url;
    });
    const w0 = img.naturalWidth || 1200;
    const h0 = img.naturalHeight || 1200;
    const s = Math.min(1, 1200 / Math.max(w0, h0)) || 1;
    // SVGs with no size report 0: draw them at 1200 on the long side.
    const scale = img.naturalWidth ? s : 1;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * scale));
    c.height = Math.max(1, Math.round(h0 * scale));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("The logo couldn't be prepared."))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BrandForm({ slug, orgId, orgName, initial, urls: initialUrls, canEdit }: Props) {
  const router = useRouter();
  const ready = useFontsReady();
  const [brand, setBrand] = useState<Brand>(initial);
  const [urls, setUrls] = useState(initialUrls);
  const images = usePictures(urls);
  const [pendingLogo, setPendingLogo] = useState<{ blob: Blob; preview: string } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Brand>(key: K, value: Brand[K]) => setBrand((b) => ({ ...b, [key]: value }));

  // The preview draws the new logo under a temporary key until it is saved.
  const previewBrand = useMemo<Brand>(
    () => ({ ...brand, logoPath: pendingLogo ? "__pending__" : removeLogo ? null : brand.logoPath }),
    [brand, pendingLogo, removeLogo],
  );
  const previewUrls = useMemo(() => (pendingLogo ? { ...urls, __pending__: pendingLogo.preview } : urls), [urls, pendingLogo]);
  const previewImages = usePictures(previewUrls);
  const docs = useMemo(
    () => PREVIEWS.map((id) => findTemplate(id)!).map((t) => ({ id: t.id, name: t.name, doc: t.build(1080, 1920, previewBrand) })),
    [previewBrand],
  );

  async function chooseLogo(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) {
      setMessage({ tone: "error", text: "Use a PNG, JPG, WebP or SVG logo. A PNG with a transparent background looks best." });
      return;
    }
    try {
      const blob = await logoToPng(file);
      if (pendingLogo) URL.revokeObjectURL(pendingLogo.preview);
      setPendingLogo({ blob, preview: URL.createObjectURL(blob) });
      setRemoveLogo(false);
      setMessage(null);
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message });
    }
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      let logoPath: string | null = null;
      if (pendingLogo) {
        logoPath = `${orgId}/brand/${crypto.randomUUID()}.png`;
        const { error } = await createClient().storage.from("media").upload(logoPath, pendingLogo.blob, { contentType: "image/png", upsert: false, cacheControl: "31536000" });
        if (error) throw new Error(error.message);
      } else if (removeLogo) {
        logoPath = "";
      }
      const res = await saveBrand({
        slug,
        displayName: brand.name === orgName ? "" : brand.name,
        tagline: brand.tagline,
        primary: brand.primary,
        secondary: brand.secondary,
        accent: brand.accent,
        dark: brand.dark,
        light: brand.light,
        headingFont: brand.headingFont,
        bodyFont: brand.bodyFont,
        logoPath,
      });
      if (res.error) throw new Error(res.error);
      if (pendingLogo && logoPath) {
        setUrls((u) => ({ ...u, [logoPath!]: pendingLogo.preview }));
        setBrand((b) => ({ ...b, logoPath }));
        setPendingLogo(null);
      }
      if (removeLogo) {
        setBrand((b) => ({ ...b, logoPath: null }));
        setRemoveLogo(false);
      }
      setMessage({ tone: "info", text: "Brand kit saved. Every template now uses it." });
      router.refresh();
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message || "The brand kit couldn't be saved." });
    } finally {
      setBusy(false);
    }
  }

  const logoUrl = pendingLogo?.preview ?? (!removeLogo && brand.logoPath ? urls[brand.logoPath] : undefined);
  const lowContrast = contrast(brand.light, brand.dark) < 4.5;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Logo</h2>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-28 w-28 items-center justify-center rounded-xl border border-line" style={{ background: `linear-gradient(180deg, ${brand.primary}, ${brand.dark})` }}>
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt="Your logo" className="max-h-24 max-w-24 object-contain" />
              ) : (
                <span className="text-xs text-white/70">No logo</span>
              )}
            </div>
            <div className="space-y-2 text-sm">
              <p className="text-muted">A white or light logo with a transparent background works best on LED panels.</p>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" type="button" onClick={() => fileInput.current?.click()}>{logoUrl ? "Replace logo" : "Upload logo"}</Button>
                  {logoUrl && (
                    <Button variant="ghost" type="button" onClick={() => { setPendingLogo(null); setRemoveLogo(true); }}>Remove</Button>
                  )}
                </div>
              )}
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label="Choose a logo" onChange={(e) => chooseLogo(e.target.files?.[0])} />
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Colours</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {COLOR_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center gap-3 text-sm">
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl ring-1 ring-white/20" style={{ background: brand[f.key] }}>
                  <input
                    type="color"
                    value={brand[f.key]}
                    disabled={!canEdit}
                    onChange={(e) => set(f.key, e.target.value.toUpperCase())}
                    className="absolute inset-0 cursor-pointer opacity-0"
                    aria-label={f.label}
                  />
                </span>
                <span>
                  <span className="block font-medium text-silver">{f.label}</span>
                  <span className="block text-xs text-muted">{f.hint} · {brand[f.key]}</span>
                </span>
              </label>
            ))}
          </div>
          {lowContrast && <p className="mt-3 text-xs text-amber-200">Lightest and darkest are close in brightness, so words may be hard to read across the room.</p>}
        </Card>

        <Card>
          <h2 className="mb-3 text-lg font-semibold">Fonts and words</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FontSelect label="Headlines" value={brand.headingFont} onChange={(v) => set("headingFont", v)} disabled={!canEdit} />
            <FontSelect label="Details" value={brand.bodyFont} onChange={(v) => set("bodyFont", v)} disabled={!canEdit} />
            <Field label="Name on graphics" value={brand.name} maxLength={80} disabled={!canEdit} onChange={(e) => set("name", e.target.value)} hint="Shorten it if it's long." />
            <Field label="Service times line" value={brand.tagline} maxLength={120} disabled={!canEdit} onChange={(e) => set("tagline", e.target.value)} hint="Shown at the foot of some templates." />
          </div>
        </Card>

        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {canEdit && (
          <Button onClick={save} disabled={busy} className="w-full sm:w-auto">{busy ? "Saving…" : "Save brand kit"}</Button>
        )}
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold">Preview</h2>
        <div className="grid grid-cols-2 gap-4">
          {docs.map((d) => (
            <figure key={d.id}>
              <div className="overflow-hidden rounded-xl ring-1 ring-line">
                <DesignPreview doc={d.doc} brand={previewBrand} images={pendingLogo ? previewImages : images} ready={ready} width={220} label={`${d.name} preview`} className="w-full" />
              </div>
              <figcaption className="mt-1 text-xs text-muted">{d.name}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}

function FontSelect({ label, value, onChange, disabled }: { label: string; value: FontKey; onChange: (v: FontKey) => void; disabled: boolean }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-silver">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as FontKey)}
        className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow focus:border-cloud focus:outline-none"
        style={{ fontFamily: `"${FONTS[value].family}", sans-serif` }}
      >
        {FONT_KEYS.map((k) => (
          <option key={k} value={k}>{FONTS[k].label}</option>
        ))}
      </select>
    </label>
  );
}
