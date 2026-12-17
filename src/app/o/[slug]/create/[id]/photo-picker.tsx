"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { IMAGE_STYLES, type ImageStyle } from "@/lib/ai/image-styles";
import type { StockPhoto } from "@/lib/design/stock";
import { checkAiImage, searchStockPhotos, startAiImage, takeStockPhoto, type EditorPhoto } from "../photo-actions";

export interface PickedPicture {
  path: string;
  title: string;
  width: number | null;
  height: number | null;
  /** photographer credit for free photos */
  credit?: string;
  /** a signed URL for pictures the page didn't know about yet */
  url?: string;
  /** set when a library video clip was picked as the background */
  video?: { seconds: number };
}

export interface PhotoTools {
  stock: boolean;
  /** where free photos come from, shown with the results as the source asks */
  stockSource?: { name: string; url: string } | null;
  ai: boolean;
  aiLeft: number;
}

type Tab = "library" | "video" | "stock" | "ai";

const IDEAS = ["sunrise over hills", "candles in a dark church", "autumn leaves", "worship hands raised", "open bible", "snowy pine forest", "ocean waves", "wheat field", "city lights at night", "spring flowers"];
const AI_IDEAS = ["a quiet sunrise over a misty valley", "warm candlelight with soft bokeh", "a starry night sky over a small chapel", "golden wheat field at harvest", "gentle watercolour olive branches", "an empty wooden cross on a hill at dawn"];

/**
 * Pictures for the design: the church's library, free stock photos (Pixabay or Pexels)
 * and AI-made backgrounds. Free photos and AI pictures are copied into the
 * church's own folder first, so the design can draw and save them.
 */
export function PhotoPicker({
  slug,
  canvas,
  pictures,
  urls,
  photos,
  tools,
  videos = [],
  onClose,
  onPick,
}: {
  slug: string;
  canvas: { width: number; height: number };
  pictures: { path: string; title: string; width: number | null; height: number | null }[];
  urls: Record<string, string>;
  photos: EditorPhoto[];
  tools: PhotoTools;
  /** library clips, offered only for the background */
  videos?: { path: string; title: string; seconds: number; url: string }[];
  onClose: () => void;
  onPick: (p: PickedPicture) => void;
}) {
  const [tab, setTab] = useState<Tab>("library");
  const [found, setFound] = useState<EditorPhoto[]>(photos);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pickPhoto = (p: EditorPhoto) => onPick({ path: p.path, title: p.title, width: p.width, height: p.height, credit: p.credit ?? undefined, url: p.url });
  const remember = (p: EditorPhoto) => setFound((list) => [p, ...list.filter((x) => x.id !== p.id)]);

  const tabs: { key: Tab; label: string }[] = [
    { key: "library", label: "Your pictures" },
    ...(videos.length ? [{ key: "video" as const, label: "Your video clips" }] : []),
    { key: "stock", label: "Free photos" },
    { key: "ai", label: "Make one with AI" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Choose a picture" onClick={onClose}>
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-midnight-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 pb-3 pt-4">
          <h2 className="text-lg font-semibold">Choose a picture</h2>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
        <div role="tablist" aria-label="Where the picture comes from" className="flex flex-wrap gap-1.5 px-5 pt-3">
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`min-h-9 rounded-full border px-3 text-sm ${tab === t.key ? "border-cloud bg-cloud/15 font-semibold text-snow" : "border-line text-silver hover:border-cloud"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {tab === "library" && (
            <LibraryTab slug={slug} pictures={pictures} urls={urls} photos={found} onPick={onPick} onPickPhoto={pickPhoto} />
          )}
          {tab === "video" && (
            <div className="space-y-3">
              <p className="text-xs text-muted">The clip plays on a loop behind your words, and the design saves as a video. Clips over 30 seconds play their first 30 seconds.</p>
              <Grid>
                {videos.map((v) => (
                  <li key={v.path}>
                    <button
                      onClick={() => onPick({ path: v.path, title: v.title, width: null, height: null, url: v.url, video: { seconds: v.seconds } })}
                      className="block w-full overflow-hidden rounded-lg text-left ring-1 ring-line hover:ring-cloud"
                    >
                      <video src={`${v.url}#t=0.1`} muted playsInline preload="metadata" className="aspect-square w-full bg-black object-cover" />
                      <span className="block truncate px-2 py-1 text-xs">{v.title}{v.seconds ? ` · ${Math.round(v.seconds)}s` : ""}</span>
                    </button>
                  </li>
                ))}
              </Grid>
            </div>
          )}
          {tab === "stock" &&
            (tools.stock ? (
              <StockTab slug={slug} canvas={canvas} source={tools.stockSource ?? null} onPicked={(p) => { remember(p); pickPhoto(p); }} />
            ) : (
              <Soon what="Free photos">Search thousands of free, high-quality photos without leaving the editor.</Soon>
            ))}
          {tab === "ai" &&
            (tools.ai ? (
              <AiTab slug={slug} canvas={canvas} left={tools.aiLeft} onPicked={(p) => { remember(p); pickPhoto(p); }} />
            ) : (
              <Soon what="AI backgrounds">Describe a background in a few words and get a picture made for your screen, with no words in it, ready for yours on top.</Soon>
            ))}
        </div>
      </div>
    </div>
  );
}

function Soon({ what, children }: { what: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-cloud/10 p-5 text-sm text-silver">
      <p className="font-semibold text-snow">{what} are almost ready</p>
      <p className="mt-1">{children}</p>
      <p className="mt-2 text-xs text-muted">Your Vistrel team is switching this on. Until then, upload your own pictures in the Library.</p>
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{children}</ul>;
}

function LibraryTab({
  slug,
  pictures,
  urls,
  photos,
  onPick,
  onPickPhoto,
}: {
  slug: string;
  pictures: { path: string; title: string; width: number | null; height: number | null }[];
  urls: Record<string, string>;
  photos: EditorPhoto[];
  onPick: (p: PickedPicture) => void;
  onPickPhoto: (p: EditorPhoto) => void;
}) {
  if (pictures.length === 0 && photos.length === 0) {
    return (
      <p className="text-sm text-muted">
        No pictures yet. <Link href={`/o/${slug}/library`} className="text-cloud underline">Upload photos in the Library</Link>, or try Free photos above.
      </p>
    );
  }
  return (
    <div className="space-y-5">
      {photos.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-silver">Photos you found before</h3>
          <Grid>
            {photos.map((p) => (
              <li key={p.id}>
                <button onClick={() => onPickPhoto(p)} className="block w-full overflow-hidden rounded-lg text-left ring-1 ring-line hover:ring-cloud">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                  <span className="block truncate px-2 py-1 text-xs">{p.kind === "ai" ? "Made with AI" : p.credit ?? p.title}</span>
                </button>
              </li>
            ))}
          </Grid>
        </section>
      )}
      {pictures.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium text-silver">Your library</h3>
          <Grid>
            {pictures.map((p) => (
              <li key={p.path}>
                <button onClick={() => onPick(p)} className="block w-full overflow-hidden rounded-lg text-left ring-1 ring-line hover:ring-cloud">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urls[p.path]} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                  <span className="block truncate px-2 py-1 text-xs">{p.title}</span>
                </button>
              </li>
            ))}
          </Grid>
        </section>
      )}
    </div>
  );
}

function StockTab({ slug, canvas, source, onPicked }: { slug: string; canvas: { width: number; height: number }; source: { name: string; url: string } | null; onPicked: (p: EditorPhoto) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StockPhoto[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef("");

  async function search(q: string, nextPage = 1) {
    setBusy("search");
    setError(null);
    asked.current = q;
    const res = await searchStockPhotos({ slug, query: q, page: nextPage, width: canvas.width, height: canvas.height });
    setBusy(null);
    if (res.error) return setError(res.error);
    setResults((prev) => (nextPage > 1 && prev ? [...prev, ...(res.photos ?? [])] : res.photos ?? []));
    setMore(!!res.more);
    setPage(nextPage);
  }

  async function take(p: StockPhoto) {
    setBusy(p.id);
    setError(null);
    const res = await takeStockPhoto({ slug, id: p.id, width: canvas.width, height: canvas.height });
    setBusy(null);
    if (res.error || !res.photo) return setError(res.error ?? "That didn't work. Please try again.");
    onPicked(res.photo);
  }

  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) search(query.trim());
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search free photos, e.g. sunrise, candles, harvest"
          aria-label="Search free photos"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-midnight px-3 text-sm text-snow focus:border-cloud focus:outline-none"
        />
        <Button type="submit" disabled={busy === "search" || !query.trim()}>{busy === "search" ? "Searching…" : "Search"}</Button>
      </form>
      {!results && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {IDEAS.map((i) => (
            <button key={i} onClick={() => { setQuery(i); search(i); }} className="min-h-8 rounded-full border border-line px-2.5 text-xs text-silver hover:border-cloud">
              {i}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {results && results.length === 0 && <p className="mt-4 text-sm text-muted">No photos for that. Try a simpler word.</p>}
      {results && results.length > 0 && (
        <div className="mt-4">
          <Grid>
            {results.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => take(p)}
                  disabled={!!busy}
                  className="relative block w-full overflow-hidden rounded-lg text-left ring-1 ring-line hover:ring-cloud disabled:opacity-60"
                  style={{ background: p.avgColor ?? undefined }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumb} alt={p.alt} className="aspect-square w-full object-cover" loading="lazy" />
                  {busy === p.id && <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-semibold text-white">Bringing it in…</span>}
                </button>
                <a href={p.photographerUrl} target="_blank" rel="noreferrer" className="mt-1 block truncate text-[11px] text-muted hover:underline">
                  {p.photographer}
                </a>
              </li>
            ))}
          </Grid>
          {more && (
            <div className="mt-4 text-center">
              <Button variant="secondary" onClick={() => search(asked.current, page + 1)} disabled={!!busy}>More photos</Button>
            </div>
          )}
        </div>
      )}
      {source && (
        <p className="mt-5 text-xs text-muted">
          Photos from{" "}
          <a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.name}</a>. Free to use; we keep the photographer&apos;s name with each photo.
        </p>
      )}
    </div>
  );
}

function AiTab({ slug, canvas, left, onPicked }: { slug: string; canvas: { width: number; height: number }; left: number; onPicked: (p: EditorPhoto) => void }) {
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState<ImageStyle>("photo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(left);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  async function make() {
    setBusy(true);
    setError(null);
    const res = await startAiImage({ slug, prompt, style, width: canvas.width, height: canvas.height });
    if (res.error || !res.id) {
      setBusy(false);
      return setError(res.error ?? "That didn't go through. Please try again.");
    }
    setRemaining((n) => Math.max(0, n - 1));
    for (let i = 0; i < 150 && live.current; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      const st = await checkAiImage({ slug, id: res.id });
      if (st.status === "done" && st.photo) {
        setBusy(false);
        return onPicked(st.photo);
      }
      if (st.status === "failed") {
        setBusy(false);
        setRemaining((n) => n + 1);
        return setError(st.error ?? "Something went wrong.");
      }
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <label className="block text-sm text-silver">
        Describe the background
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          maxLength={400}
          placeholder="e.g. a quiet sunrise over a misty valley"
          className="mt-1 w-full rounded-lg border border-line bg-midnight px-3 py-2 text-sm text-snow focus:border-cloud focus:outline-none"
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {AI_IDEAS.map((i) => (
          <button key={i} onClick={() => setPrompt(i)} className="min-h-8 rounded-full border border-line px-2.5 text-xs text-silver hover:border-cloud">
            {i}
          </button>
        ))}
      </div>
      <div>
        <p className="mb-1 text-xs text-muted">Style</p>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(IMAGE_STYLES) as ImageStyle[]).map((k) => (
            <button
              key={k}
              aria-pressed={style === k}
              onClick={() => setStyle(k)}
              className={`min-h-9 rounded-md border px-3 text-xs ${style === k ? "border-cloud bg-cloud/20 text-snow" : "border-line text-silver hover:border-cloud"}`}
            >
              {IMAGE_STYLES[k].label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={make} disabled={busy || prompt.trim().length < 3 || remaining <= 0}>{busy ? "Making your picture… (about 30 seconds)" : "Make the picture"}</Button>
        <span className="text-xs text-muted">{remaining} left this month</span>
      </div>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <p className="text-xs text-muted">The picture is made without any words in it, so your own headline sits cleanly on top. Check it before it goes on screens, as with any graphic.</p>
    </div>
  );
}
