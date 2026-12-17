"use client";

import { useRef, useState } from "react";
import { loadCustomFont } from "@/components/design/assets";
import { createClient } from "@/lib/supabase/client";
import { customFamily, FONT_KEYS, FONTS, registerCustomFont, type AnyFontKey, type CustomFontKey } from "@/lib/design/types";
import { addFont, type CustomFont } from "../font-actions";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };
const UPLOAD = "__upload__";

export interface FontUpload {
  slug: string;
  orgId: string;
  canUpload: boolean;
  onAdded: (font: CustomFont) => void;
}

/** The font menu for a text item: built-in fonts, the church's own, and "Upload a font…". */
export function FontPicker({ value, onChange, custom, upload }: {
  value: AnyFontKey;
  onChange: (key: AnyFontKey) => void;
  custom: { key: CustomFontKey; label: string }[];
  upload: FontUpload;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const family = value.startsWith("c:") ? customFamily(value as CustomFontKey) : FONTS[value as keyof typeof FONTS]?.family;

  async function take(f: File) {
    setError(null);
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!TYPES[ext]) return setError("Pick a font file ending in .woff2, .woff, .ttf or .otf.");
    if (f.size > MAX_BYTES) return setError("That font file is over 5 MB. Most fonts are much smaller; try the .woff2 version.");
    setBusy(true);
    try {
      // Make sure the browser can actually read it before it goes anywhere.
      try {
        await new FontFace("Vistrel Font Check", await f.arrayBuffer()).load();
      } catch {
        return setError("That file doesn't look like a working font.");
      }
      const path = `${upload.orgId}/fonts/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await createClient().storage.from("media").upload(path, f, { contentType: TYPES[ext], upsert: false, cacheControl: "31536000" });
      if (upErr) return setError("The font couldn't be uploaded. If this keeps happening, ask your Vistrel team to run the latest database update.");
      const res = await addFont({ slug: upload.slug, path, name: f.name });
      if (!res.font) return setError(res.error ?? "The font couldn't be saved.");
      registerCustomFont(res.font.key, res.font.label);
      await loadCustomFont(res.font.key, res.font.url);
      upload.onAdded(res.font);
      onChange(res.font.key);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <div className="text-xs text-muted">
      <label className="block">
        Font
        <select
          value={value}
          disabled={busy}
          onChange={(e) => (e.target.value === UPLOAD ? file.current?.click() : onChange(e.target.value as AnyFontKey))}
          className="mt-1 min-h-10 w-full rounded-lg border border-line bg-midnight px-2 text-sm text-snow"
          style={family ? { fontFamily: `"${family}", sans-serif` } : undefined}
        >
          <optgroup label="Built in">
            {FONT_KEYS.map((key) => (
              <option key={key} value={key}>{FONTS[key].label}</option>
            ))}
          </optgroup>
          {custom.length > 0 && (
            <optgroup label="Your church's fonts">
              {custom.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </optgroup>
          )}
          {upload.canUpload && <option value={UPLOAD}>Upload a font…</option>}
        </select>
      </label>
      <input
        ref={file}
        type="file"
        accept=".woff2,.woff,.ttf,.otf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void take(f);
        }}
      />
      {busy && <p className="mt-1">Adding your font…</p>}
      {error && <p className="mt-1 text-warn">{error}</p>}
      {upload.canUpload && !error && !busy && (
        <p className="mt-1">Only upload fonts your church has the right to use. Once added, everyone at your church can pick it.</p>
      )}
    </div>
  );
}
