"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Notice, Select } from "@/components/ui";
import { md5Of } from "@/lib/content/md5";
import { createClient } from "@/lib/supabase/client";
import { registerMedia } from "./actions";

export interface SizeOption {
  label: string;
  widthPx: number;
  heightPx: number;
}

type Fit = "fill" | "fit" | "original";

interface Props {
  slug: string;
  orgId: string;
  sizes: SizeOption[];
  /** Where uploads can go when the church has campuses (id null = shared library). */
  places?: { id: string | null; label: string }[];
  defaultPlace?: string | null;
  /** Contributors: uploads wait for an editor's approval. */
  needsApproval?: boolean;
}

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4";
const MAX_BYTES = 500 * 1024 * 1024;

/**
 * Uploads straight from the browser to the org's private storage folder
 * (storage RLS checks membership), then records the file. Pictures are
 * resized here to the screen's exact pixels, so panels never scale them.
 */
export function Uploader({ slug, orgId, sizes, places = [], defaultPlace = null, needsApproval = false }: Props) {
  const [place, setPlace] = useState<string>(defaultPlace ?? "");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [sizeIndex, setSizeIndex] = useState(0);
  const [fit, setFit] = useState<Fit>("fill");
  const [busy, setBusy] = useState<string | null>(null);
  const [messages, setMessages] = useState<{ tone: "info" | "warn" | "error"; text: string }[]>([]);

  const size = sizes[sizeIndex];

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const supabase = createClient();
    const notes: typeof messages = [];
    for (const [i, file] of [...files].entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      try {
        notes.push(...(await uploadOne(supabase, file)));
      } catch (err) {
        notes.push({ tone: "error", text: `${file.name}: ${(err as Error).message}` });
      }
    }
    setBusy(null);
    setMessages(notes);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  async function uploadOne(supabase: ReturnType<typeof createClient>, file: File) {
    const notes: typeof messages = [];
    if (!ACCEPT.split(",").includes(file.type)) throw new Error("use JPG, PNG, WebP, GIF or MP4.");
    if (file.size > MAX_BYTES) throw new Error("files can be up to 500 MB.");

    const title = file.name.replace(/\.[^.]+$/, "");
    let blob: Blob = file;
    let mime = file.type;
    let dims: { w: number | null; h: number | null; ms: number | null } = { w: null, h: null, ms: null };

    if (file.type.startsWith("image/") && file.type !== "image/gif" && fit !== "original") {
      blob = await fitImage(file, size.widthPx, size.heightPx, fit);
      mime = "image/jpeg";
      dims = { w: size.widthPx, h: size.heightPx, ms: null };
    } else if (file.type.startsWith("image/")) {
      const bmp = await createImageBitmap(file);
      dims = { w: bmp.width, h: bmp.height, ms: null };
      bmp.close();
    } else {
      dims = await videoInfo(file);
    }

    if (dims.w && dims.h && Math.abs(dims.w / dims.h - size.widthPx / size.heightPx) > 0.02) {
      notes.push({
        tone: "warn",
        text: `${file.name} is ${dims.w}×${dims.h}, a different shape from ${size.label}. It will be cropped to fill the screen.`,
      });
    }

    const md5 = await md5Of(blob);
    const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
    const path = `${orgId}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("media")
      .upload(path, blob, { contentType: mime, upsert: false, cacheControl: "31536000" });
    if (upErr) throw new Error(upErr.message);

    const res = await registerMedia({
      slug,
      storagePath: path,
      kind: mime.startsWith("video/") ? "video" : "image",
      mimeType: mime,
      widthPx: dims.w,
      heightPx: dims.h,
      durationMs: dims.ms,
      bytes: blob.size,
      md5,
      title,
      campusId: place || null,
    });
    if (res.error) throw new Error(res.error);
    return notes;
  }

  return (
    <div className="space-y-4">
      {places.length > 1 && (
        <Select label="Add to" value={place} onChange={(e) => setPlace(e.target.value)}>
          {places.map((p) => (
            <option key={p.id ?? "shared"} value={p.id ?? ""}>
              {p.label}
            </option>
          ))}
        </Select>
      )}
      {needsApproval && (
        <p className="text-sm text-muted">New graphics wait for an editor to approve them before they can go on screens.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Select label="Size for" value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
          {sizes.map((s, i) => (
            <option key={s.label} value={i}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select label="Pictures that don't match" value={fit} onChange={(e) => setFit(e.target.value as Fit)}>
          <option value="fill">Fill the screen (trim the edges)</option>
          <option value="fit">Show it all (soft blurred background)</option>
          <option value="original">Keep the original file</option>
        </Select>
        <Button type="button" onClick={() => input.current?.click()} disabled={busy !== null} className="min-h-11">
          Upload graphics
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        aria-label="Choose graphics to upload"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <button
        type="button"
        disabled={busy !== null}
        className="flex min-h-28 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line bg-midnight px-4 text-center text-sm text-muted hover:border-cloud"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
      >
        <span className="font-medium text-silver">{busy ?? "Drop graphics or videos here"}</span>
        <span className="mt-1 text-xs">
          JPG, PNG, WebP or GIF pictures are sized to exactly {size.widthPx}×{size.heightPx}. MP4 videos upload as they are.
        </span>
      </button>
      {messages.map((m, i) => (
        <Notice key={i} tone={m.tone}>
          {m.text}
        </Notice>
      ))}
    </div>
  );
}

/** Renders a picture at exactly w×h. "fit" letterboxes over a blurred copy of itself. */
async function fitImage(file: File, w: number, h: number, mode: "fill" | "fit"): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("this browser can't resize pictures.");
  ctx.imageSmoothingQuality = "high";

  const cover = Math.max(w / bmp.width, h / bmp.height);
  const drawScaled = (scale: number) => {
    const dw = bmp.width * scale;
    const dh = bmp.height * scale;
    ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };

  if (mode === "fill") {
    drawScaled(cover);
  } else {
    ctx.filter = "blur(40px) brightness(0.55)";
    drawScaled(cover * 1.1);
    ctx.filter = "none";
    drawScaled(Math.min(w / bmp.width, h / bmp.height));
  }
  bmp.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't encode the picture."))), "image/jpeg", 0.92),
  );
}

function videoInfo(file: File): Promise<{ w: number | null; h: number | null; ms: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth || null, h: v.videoHeight || null, ms: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null });
      URL.revokeObjectURL(url);
    };
    v.onerror = () => {
      resolve({ w: null, h: null, ms: null });
      URL.revokeObjectURL(url);
    };
    v.src = url;
  });
}
