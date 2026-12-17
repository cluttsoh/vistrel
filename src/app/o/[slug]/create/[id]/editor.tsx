"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { grainTile, useCustomFonts, useFontsReady, usePictures } from "@/components/design/assets";
import { Button, Notice } from "@/components/ui";
import { darken, lighten, mix } from "@/lib/design/color";
import { layerBox, renderDoc, type Box } from "@/lib/design/render";
import { align, distribute, snapMove, snapTargets, union, type AlignHow, type Guide } from "@/lib/design/arrange";
import { placeBox, SCENERY, SCENERY_GROUPS, sceneryItem, type SceneryGroup } from "@/lib/design/scenery";
import { makeWidget, platePresets } from "@/lib/design/widget-presets";
import { weatherKey, wallToInstant, type WeatherNow } from "@/lib/design/widgets";
import {
  FONT_KEYS,
  FONTS,
  fontInfo,
  newId,
  type CustomFontKey,
  type ArtLayer,
  type Brand,
  type DesignDoc,
  type Layer,
  type Paint,
  type PictureAdjust,
  type TextLayer,
  type WidgetKind,
  type WidgetLayer,
} from "@/lib/design/types";
import type { EditorPhoto } from "../photo-actions";
import { MotionControls } from "./motion-controls";
import { PhotoPicker, type PhotoTools, type PickedPicture } from "./photo-picker";
import { downloadDesign, publishDesign } from "./publish-design";
import { isMoving } from "@/lib/design/motion";
import { makePoster } from "./video-background";
import { createClient } from "@/lib/supabase/client";
import { FontPicker, type FontUpload } from "./font-picker";
import type { CustomFont } from "../font-actions";
import { SetDialog, type SetSibling } from "./set-dialog";
import type { SetTarget } from "@/lib/design/resize";

export interface LibraryVideo {
  path: string;
  title: string;
  seconds: number;
  url: string;
}

export interface LibraryPicture {
  path: string;
  title: string;
  width: number | null;
  height: number | null;
}

interface Props {
  slug: string;
  orgId: string;
  timeZone: string;
  brand: Brand;
  initialDoc: DesignDoc;
  initialName: string;
  designId: string | null;
  templateId: string | null;
  canSave: boolean;
  canOverwrite: boolean;
  pictures: LibraryPicture[];
  urls: Record<string, string>;
  /** free photos and AI backgrounds brought in before */
  photos: EditorPhoto[];
  photoTools: PhotoTools;
  /** the church's screen sizes, for making a set */
  sizes: SetTarget[];
  /** the other sizes of this design's set */
  siblings: SetSibling[];
  /** fonts the church uploaded */
  fonts: CustomFont[];
  /** video clips in the library, for a moving background */
  videos: LibraryVideo[];
}

type Handle = "se" | "e" | "s";

interface Gesture {
  id: string;
  mode: "move" | Handle;
  /** everything being dragged (the selection), as it was at the start */
  group: Layer[];
  groupBox: Box;
  startX: number;
  startY: number;
  orig: Layer;
  box: Box;
  before: DesignDoc;
  moved: boolean;
}

const HISTORY = 80;

interface History {
  doc: DesignDoc;
  past: DesignDoc[];
  future: DesignDoc[];
  merge: { key: string; at: number } | null;
}

type HistoryAction =
  | { type: "commit"; next: DesignDoc | ((d: DesignDoc) => DesignDoc); mergeKey?: string; now: number }
  | { type: "live"; next: (d: DesignDoc) => DesignDoc }
  | { type: "gesture"; before: DesignDoc }
  | { type: "undo" }
  | { type: "redo" };

/** Undo history. Typing or sliding the same control within a second is one step. */
function historyReducer(s: History, a: HistoryAction): History {
  switch (a.type) {
    case "commit": {
      const doc = typeof a.next === "function" ? a.next(s.doc) : a.next;
      if (doc === s.doc) return s;
      const merge = !!a.mergeKey && s.merge?.key === a.mergeKey && a.now - s.merge.at < 1200;
      return {
        doc,
        past: merge ? s.past : [...s.past.slice(-HISTORY + 1), s.doc],
        future: [],
        merge: a.mergeKey ? { key: a.mergeKey, at: a.now } : null,
      };
    }
    case "live":
      return { ...s, doc: a.next(s.doc) };
    case "gesture":
      return { doc: s.doc, past: [...s.past.slice(-HISTORY + 1), a.before], future: [], merge: null };
    case "undo":
      if (!s.past.length) return s;
      return { doc: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.doc, ...s.future], merge: null };
    case "redo":
      if (!s.future.length) return s;
      return { doc: s.future[0], past: [...s.past, s.doc], future: s.future.slice(1), merge: null };
  }
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  return measureCtx;
}

function paintCss(p: Paint): string {
  if (p.kind === "solid") return p.color;
  const stops = p.stops.map((s) => `${s.color} ${Math.round(s.at * 100)}%`).join(", ");
  if (p.kind === "linear") return `linear-gradient(${p.angle}deg, ${stops})`;
  return `radial-gradient(circle at ${Math.round(p.cx * 100)}% ${Math.round(p.cy * 100)}%, ${stops})`;
}

type PresetGroup = "Your colours" | "Soft & pastel" | "Pinks & purples" | "Warm" | "Bright" | "Cool & calm" | "Dark" | "Seasons";
const PRESET_GROUPS: PresetGroup[] = ["Your colours", "Soft & pastel", "Pinks & purples", "Warm", "Bright", "Cool & calm", "Dark", "Seasons"];

function backgroundPresets(b: Brand): { name: string; group: PresetGroup; paint: Paint }[] {
  const lin = (angle: number, ...c: string[]): Paint => ({ kind: "linear", angle, stops: c.map((color, i) => ({ at: i / (c.length - 1), color })) });
  const rad = (cx: number, cy: number, r: number, ...c: string[]): Paint => ({ kind: "radial", cx, cy, r, stops: c.map((color, i) => ({ at: i / (c.length - 1), color })) });
  const solid = (color: string): Paint => ({ kind: "solid", color });
  return [
    // Built from the church's brand kit.
    { group: "Your colours", name: "Brand deep", paint: lin(180, darken(b.primary, 0.35), darken(b.primary, 0.6), b.dark) },
    { group: "Your colours", name: "Brand glow", paint: rad(0.5, 0, 1.25, mix(b.secondary, "#8A5E34", 0.4), darken(b.secondary, 0.6), darken(b.secondary, 0.88)) },
    { group: "Your colours", name: "Brand light", paint: lin(180, lighten(b.primary, 0.85), lighten(b.secondary, 0.75)) },
    { group: "Your colours", name: "Brand blend", paint: lin(160, b.primary, b.secondary) },
    { group: "Your colours", name: "Brand accent", paint: lin(180, lighten(b.accent, 0.2), darken(b.accent, 0.45)) },
    { group: "Your colours", name: "Brand primary", paint: solid(b.primary) },
    { group: "Your colours", name: "Brand dark", paint: solid(b.dark) },
    { group: "Your colours", name: "Brand cream", paint: solid(b.light) },

    { group: "Soft & pastel", name: "Blush", paint: lin(180, "#FFF1F3", "#F9D3DC") },
    { group: "Soft & pastel", name: "Peach", paint: lin(180, "#FFF3E8", "#FBCFB0") },
    { group: "Soft & pastel", name: "Lavender", paint: lin(180, "#F4EEFF", "#D9C8F5") },
    { group: "Soft & pastel", name: "Mint", paint: lin(180, "#EEFBF4", "#BFE8D2") },
    { group: "Soft & pastel", name: "Baby blue", paint: lin(180, "#EEF6FF", "#C3DDF7") },
    { group: "Soft & pastel", name: "Butter", paint: lin(180, "#FFFBEA", "#F6E7A8") },
    { group: "Soft & pastel", name: "Cotton candy", paint: lin(135, "#FFD6E8", "#D7E3FF") },
    { group: "Soft & pastel", name: "Cream", paint: lin(180, "#FFF8EC", "#F3E3C8") },

    { group: "Pinks & purples", name: "Rose", paint: lin(180, "#F7A8C4", "#C2457A") },
    { group: "Pinks & purples", name: "Magenta", paint: lin(180, "#E66BB4", "#9C1F6E") },
    { group: "Pinks & purples", name: "Berry", paint: lin(180, "#B0306A", "#4E0F33") },
    { group: "Pinks & purples", name: "Orchid", paint: lin(160, "#E3A3F0", "#8A3FB5") },
    { group: "Pinks & purples", name: "Plum", paint: lin(180, "#7A3E8E", "#2E1238") },
    { group: "Pinks & purples", name: "Pink sunset", paint: lin(180, "#FFC3A0", "#FF8FAB", "#B03A82") },
    { group: "Pinks & purples", name: "Rose gold", paint: lin(135, "#F6D5C8", "#D9998A", "#9E5C55") },
    { group: "Pinks & purples", name: "Royal purple", paint: rad(0.5, 0.2, 1.2, "#7B4BC4", "#3D1F78", "#1A0B38") },

    { group: "Warm", name: "Sunrise", paint: lin(180, "#FCE6C4", "#F0B676", "#B5643A", "#3E2419") },
    { group: "Warm", name: "Golden hour", paint: lin(180, "#FFE29A", "#F5A65B", "#C8553D") },
    { group: "Warm", name: "Coral", paint: lin(180, "#FFB199", "#F2665E") },
    { group: "Warm", name: "Terracotta", paint: lin(180, "#E08E62", "#9C4A2A") },
    { group: "Warm", name: "Honey", paint: lin(180, "#F6C860", "#C9862C") },
    { group: "Warm", name: "Ember", paint: lin(180, "#3A1A10", "#6E2E15", "#2A1008") },
    { group: "Warm", name: "Dusk", paint: lin(180, "#1A2430", "#3A3A3E", "#C9773F", "#F2B465", "#1B1715") },
    { group: "Warm", name: "Warm sand", paint: lin(180, "#F5E6D3", "#D9BC94") },

    { group: "Bright", name: "Sunshine", paint: lin(180, "#FFE45C", "#FFB300") },
    { group: "Bright", name: "Tangerine", paint: lin(180, "#FFA751", "#FF5E3A") },
    { group: "Bright", name: "Hot pink", paint: lin(160, "#FF5FA2", "#E0247A") },
    { group: "Bright", name: "Electric", paint: lin(135, "#00C6FF", "#3B6BFF") },
    { group: "Bright", name: "Lime", paint: lin(180, "#C6F35C", "#4CB944") },
    { group: "Bright", name: "Aqua", paint: lin(180, "#5EF2D6", "#00A7B5") },
    { group: "Bright", name: "Festival", paint: lin(135, "#FF8A00", "#FF3EC9", "#7B4BFF") },
    { group: "Bright", name: "Red", paint: lin(180, "#FF4D4D", "#C3122C") },

    { group: "Cool & calm", name: "Winter sky", paint: lin(180, "#DCEEF7", "#9CC7E0", "#3E6F93", "#183650") },
    { group: "Cool & calm", name: "Ocean", paint: lin(180, "#0D3B5E", "#0F5C86", "#062338") },
    { group: "Cool & calm", name: "Sage", paint: lin(180, "#DDE8D7", "#9DB59A") },
    { group: "Cool & calm", name: "Seafoam", paint: lin(180, "#C9F0E8", "#6CC3B5") },
    { group: "Cool & calm", name: "Slate", paint: lin(180, "#5C6B7F", "#2C3645") },
    { group: "Cool & calm", name: "Evergreen", paint: rad(0.5, 0.3, 1.1, "#1F5A48", "#123629", "#0A1F18") },
    { group: "Cool & calm", name: "Sky", paint: lin(180, "#A8D8FF", "#5B9BE6") },
    { group: "Cool & calm", name: "Stone", paint: solid("#E7E5E0") },

    { group: "Dark", name: "Midnight", paint: lin(165, "#111827", "#0A0F1A") },
    { group: "Dark", name: "Candlelight", paint: rad(0.5, 1, 1.2, "#3B2A1A", "#16213A", "#070B16") },
    { group: "Dark", name: "Charcoal", paint: lin(180, "#2B2B2E", "#111113") },
    { group: "Dark", name: "Deep navy", paint: lin(180, "#16264A", "#0A1226") },
    { group: "Dark", name: "Wine", paint: lin(180, "#5A1428", "#22060F") },
    { group: "Dark", name: "Forest night", paint: lin(180, "#16352B", "#07140F") },
    { group: "Dark", name: "Stage light", paint: rad(0.5, 0, 1.0, "#4A4F6A", "#14172A", "#05060D") },
    { group: "Dark", name: "Black", paint: solid("#000000") },

    { group: "Seasons", name: "Spring", paint: lin(180, "#FDE2EC", "#E7F6D8") },
    { group: "Seasons", name: "Easter morning", paint: lin(180, "#FFF4D6", "#F9C9D9", "#B9A3E3") },
    { group: "Seasons", name: "Summer", paint: lin(180, "#7FD8F7", "#FFE08A") },
    { group: "Seasons", name: "Fall harvest", paint: lin(180, "#F2B05E", "#C1592B", "#5E2A14") },
    { group: "Seasons", name: "Thanksgiving", paint: lin(180, "#E9C46A", "#B5651D") },
    { group: "Seasons", name: "Christmas red", paint: rad(0.5, 0.3, 1.2, "#B3242F", "#6E1018", "#2C060A") },
    { group: "Seasons", name: "Christmas green", paint: rad(0.5, 0.3, 1.2, "#2E7D57", "#14462F", "#081F15") },
    { group: "Seasons", name: "Snowy", paint: lin(180, "#FFFFFF", "#DDE9F3") },
  ];
}

/** Ready-made looks in groups, for the page background and for boxes and circles. */
function PresetPicker({ presets, label, onPick }: { presets: { name: string; group: PresetGroup; paint: Paint }[]; label: string; onPick: (p: Paint) => void }) {
  const [group, setGroup] = useState<PresetGroup>("Your colours");
  return (
    <div>
      <p className="mb-2 text-xs text-muted">Tap a look to use it, then fine-tune the colours below.</p>
      <div role="tablist" aria-label={`Ready-made ${label} looks`} className="mb-3 flex flex-wrap gap-1.5">
        {PRESET_GROUPS.map((g) => (
          <button
            key={g}
            role="tab"
            aria-selected={group === g}
            onClick={() => setGroup(g)}
            className={`min-h-8 rounded-full border px-2.5 text-xs ${group === g ? "border-cloud bg-cloud/15 font-semibold text-snow" : "border-line text-silver hover:border-cloud"}`}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {presets.filter((p) => p.group === group).map((p) => (
          <button
            key={p.name}
            title={p.name}
            aria-label={`${p.name} ${label}`}
            onClick={() => onPick(p.paint)}
            className="aspect-[3/4] rounded-md ring-1 ring-line hover:ring-cloud"
            style={{ background: paintCss(p.paint) }}
          />
        ))}
      </div>
    </div>
  );
}

/** Extra ready-made colours under every colour picker, beyond the brand kit. */
const MORE_COLOURS = [
  "#FFFFFF", "#F5F5F4", "#D6D3D1", "#78716C", "#292524", "#000000",
  "#FFE4EC", "#F9A8C4", "#EC4899", "#BE185D", "#831843", "#FFD6C9",
  "#FB7185", "#E11D48", "#9F1239", "#FFEDD5", "#FDBA74", "#F97316",
  "#C2410C", "#FEF3C7", "#FCD34D", "#EAB308", "#A16207", "#ECFCCB",
  "#A3E635", "#16A34A", "#14532D", "#CCFBF1", "#2DD4BF", "#0F766E",
  "#E0F2FE", "#7DD3FC", "#0284C7", "#1E3A8A", "#EDE9FE", "#C4B5FD",
  "#8B5CF6", "#6D28D9", "#4C1D95", "#F5D0FE", "#D946EF", "#86198F",
];

function arrowLabel(d: number) {
  return ({ 0: "Ahead", 45: "Ahead right", 90: "Right", 135: "Down right", 180: "Down", 225: "Down left", 270: "Left", 315: "Ahead left" } as Record<number, string>)[d] ?? `${d}°`;
}

const ARROW_GLYPH: Record<number, string> = { 315: "↖", 0: "↑", 45: "↗", 270: "←", 90: "→", 225: "↙", 180: "↓", 135: "↘" };

export function Editor({ slug, orgId, timeZone, brand, initialDoc, initialName, designId: initialId, templateId, canSave, canOverwrite, pictures, urls: pageUrls, photos, photoTools, sizes, siblings, fonts, videos }: Props) {
  const router = useRouter();
  const builtInFonts = useFontsReady();
  const [myFonts, setMyFonts] = useState(fonts);
  const customFontsReady = useCustomFonts(myFonts);
  const fontsReady = builtInFonts && customFontsReady;
  const fontUpload: FontUpload = useMemo(
    () => ({ slug, orgId, canUpload: canSave, onAdded: (f) => setMyFonts((all) => (all.some((x) => x.key === f.key) ? all : [...all, f])) }),
    [slug, orgId, canSave],
  );
  // Pictures brought in while editing (free photos, AI) join the page's signed URLs.
  const [extraUrls, setExtraUrls] = useState<Record<string, string>>({});
  const urls = useMemo(() => ({ ...pageUrls, ...extraUrls }), [pageUrls, extraUrls]);
  // Video clips play in a <video>, not as pictures.
  const videoPaths = useMemo(() => new Set(videos.map((v) => v.path)), [videos]);
  const pictureUrls = useMemo(() => Object.fromEntries(Object.entries(urls).filter(([p]) => !videoPaths.has(p) && !p.endsWith(".mp4"))), [urls, videoPaths]);
  const pictures_ = usePictures(pictureUrls);

  const [hist, dispatch] = useReducer(historyReducer, { doc: initialDoc, past: [], future: [], merge: null });
  const { doc, past, future } = hist;
  // The selection: one item, or several with Shift. The last one picked is shown in the inspector.
  const [sel, setSel] = useState<string[]>([]);
  const selected = sel[sel.length - 1] ?? null;
  const setSelected = useCallback((id: string | null) => setSel(id ? [id] : []), []);
  const [name, setName] = useState(initialName);
  const [designId, setDesignId] = useState(initialId);
  const [savedDoc, setSavedDoc] = useState<DesignDoc | null>(initialId ? initialDoc : null);
  const [savedName, setSavedName] = useState(initialName);
  const [status, setStatus] = useState<{ tone: "info" | "error" | "warn"; text: string; link?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<null | "layer" | "background">(null);
  const [guides, setGuides] = useState<Guide[]>([]);

  const W = doc.width;
  const H = doc.height;
  const k = Math.min(W / 1080, H / 1920);
  const dirty = doc !== savedDoc || name !== savedName;

  // ---- history -----------------------------------------------------------
  const commit = useCallback(
    (next: DesignDoc | ((d: DesignDoc) => DesignDoc), mergeKey?: string) =>
      dispatch({ type: "commit", next, mergeKey, now: Date.now() }),
    [],
  );
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  const updateLayer = useCallback(
    (id: string, patch: Partial<Layer>, mergeKey?: string) => {
      commit((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) }), mergeKey ? `${id}:${mergeKey}` : undefined);
    },
    [commit],
  );

  const layer = doc.layers.find((l) => l.id === selected) ?? null;

  // ---- live widgets ------------------------------------------------------
  const ticking = doc.layers.some((l) => l.kind === "widget" && !l.hidden && l.widget !== "weather");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const weatherSpots = [...new Set(doc.layers.filter((l): l is WidgetLayer => l.kind === "widget" && l.widget === "weather" && l.lat != null && l.lon != null).map(weatherKey))].join("|");
  const [weather, setWeather] = useState<Record<string, WeatherNow>>({});
  useEffect(() => {
    if (!weatherSpots) return;
    let live = true;
    for (const key of weatherSpots.split("|")) {
      const [lat, lon, unit] = key.split(",");
      // Open-Meteo: free, no key. Only for the editor's preview; the panel gets its own.
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&temperature_unit=${unit === "C" ? "celsius" : "fahrenheit"}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const c = j?.current;
          if (live && c && typeof c.temperature_2m === "number") setWeather((w) => ({ ...w, [key]: { temp: c.temperature_2m, code: Number(c.weather_code) || 0 } }));
        })
        .catch(() => null);
    }
    return () => {
      live = false;
    };
  }, [weatherSpots]);

  // ---- movement preview --------------------------------------------------
  const [playing, setPlaying] = useState(true);
  const [motionT, setMotionT] = useState(0);
  const moving = isMoving(doc) && playing;

  // A video background plays in a hidden <video>; its current frame is drawn like a picture.
  const clipPath = doc.photo?.video ? doc.photo.path : null;
  const clipUrl = clipPath ? urls[clipPath] ?? videos.find((v) => v.path === clipPath)?.url : undefined;
  const [clipEl, setClipEl] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!clipUrl) return;
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = clipUrl;
    const ready = () => setClipEl(v);
    v.addEventListener("loadeddata", ready, { once: true });
    v.load();
    return () => {
      v.removeEventListener("loadeddata", ready);
      v.pause();
      v.removeAttribute("src");
      v.load();
      setClipEl(null);
    };
  }, [clipUrl]);
  useEffect(() => {
    if (!clipEl) return;
    if (playing) void clipEl.play().catch(() => null);
    else clipEl.pause();
  }, [clipEl, playing]);
  const images = useMemo(() => {
    if (!clipEl || !clipPath) return pictures_;
    return new Map(pictures_).set(clipPath, clipEl as unknown as HTMLImageElement);
  }, [pictures_, clipEl, clipPath]);
  useEffect(() => {
    if (!moving) return;
    let raf = 0;
    const start = performance.now() - motionT * 1000;
    const tick = (ts: number) => {
      setMotionT((ts - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // restart only when playing starts or stops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving]);

  // ---- stage sizing ------------------------------------------------------
  const stageWrap = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 600, h: 720 });
  useEffect(() => {
    const el = stageWrap.current;
    if (!el) return;
    const measure = () => setAvail({ w: el.clientWidth, h: Math.max(360, window.innerHeight - 200) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const scale = Math.min(avail.w / W, avail.h / H);
  const dispW = Math.round(W * scale);
  const dispH = Math.round(H * scale);

  // ---- drawing -----------------------------------------------------------
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !fontsReady) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(dispW * dpr);
    c.height = Math.round(dispH * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    renderDoc(ctx, doc, { images, brand, noise: grainTile(), live: { now, timeZone, weather } }, { scale: scale * dpr, t: isMoving(doc) ? motionT : 0 });
  }, [doc, images, brand, fontsReady, dispW, dispH, scale, now, timeZone, weather, motionT]);

  const boxOf = useCallback(
    (l: Layer): Box => {
      const ctx = measurer();
      return ctx ? layerBox(ctx, l) : { x: l.x, y: l.y, w: l.w, h: l.h };
    },
    // fonts change text metrics
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fontsReady],
  );

  // ---- pointer -----------------------------------------------------------
  const gesture = useRef<Gesture | null>(null);
  const overlay = useRef<HTMLDivElement>(null);

  const toDoc = (e: RPointerEvent) => {
    const r = overlay.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const pt = toDoc(e);
    const handle = (e.target as HTMLElement).dataset.handle as Handle | undefined;
    let target: Layer | null = null;
    if (handle && layer) {
      target = layer;
    } else {
      for (let i = doc.layers.length - 1; i >= 0; i--) {
        const l = doc.layers[i];
        if (l.hidden) continue;
        const b = boxOf(l);
        if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          target = l;
          break;
        }
      }
    }
    // Shift-click adds to (or takes from) the selection.
    let ids = target ? [target.id] : [];
    if (e.shiftKey && !handle && target) {
      ids = sel.includes(target.id) ? sel.filter((x) => x !== target!.id) : [...sel, target.id];
      setSel(ids);
      if (!ids.includes(target.id)) return;
    } else if (target && sel.includes(target.id) && !handle) {
      ids = [...sel.filter((x) => x !== target!.id), target.id]; // drag the whole selection
      setSel(ids);
    } else setSelected(target?.id ?? null);
    if (!target || target.locked) return;
    const group = handle ? [target] : doc.layers.filter((l) => ids.includes(l.id) && !l.locked);
    overlay.current?.setPointerCapture(e.pointerId);
    gesture.current = {
      id: target.id,
      mode: handle ?? "move",
      group,
      groupBox: union(group.map(boxOf)),
      startX: pt.x,
      startY: pt.y,
      orig: target,
      box: boxOf(target),
      before: doc,
      moved: false,
    };
    e.preventDefault();
  };

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const pt = toDoc(e);
    const dx = pt.x - g.startX;
    const dy = pt.y - g.startY;
    if (!g.moved && Math.hypot(dx, dy) < 3 / scale) return;
    g.moved = true;
    const o = g.orig;
    let patch: Partial<Layer>;
    if (g.mode === "move") {
      // Snap to the canvas, screen seams and other items (hold Alt to place freely).
      let sdx = dx;
      let sdy = dy;
      if (!e.altKey) {
        const moving = new Set(g.group.map((l) => l.id));
        const others = doc.layers.filter((l) => !moving.has(l.id) && !l.hidden && !isBackdrop(l, W, H)).map(boxOf);
        const seams = (doc.screens ?? []).slice(0, -1).map((_, i) => doc.screens!.slice(0, i + 1).reduce((t, x) => t + x.width, 0));
        const snap = snapMove({ ...g.groupBox, x: g.groupBox.x + dx, y: g.groupBox.y + dy }, snapTargets(W, H, others, seams), 7 / scale);
        sdx += snap.dx;
        sdy += snap.dy;
        setGuides(snap.guides);
      } else setGuides([]);
      const origs = new Map(g.group.map((l) => [l.id, l]));
      dispatch({
        type: "live",
        next: (d) => ({ ...d, layers: d.layers.map((l) => (origs.has(l.id) ? ({ ...l, x: origs.get(l.id)!.x + sdx, y: origs.get(l.id)!.y + sdy } as Layer) : l)) }),
      });
      return;
    } else if (g.mode === "se") {
      const f = Math.max(0.05, (pt.x - g.box.x) / Math.max(1, g.box.w));
      patch = o.kind === "text" ? { w: o.w * f, size: o.size * f } : { w: o.w * f, h: o.h * f };
    } else if (g.mode === "e") {
      patch = { w: Math.max(20, pt.x - o.x) };
    } else {
      patch = { h: Math.max(4, pt.y - o.y) };
    }
    dispatch({ type: "live", next: (d) => ({ ...d, layers: d.layers.map((l) => (l.id === g.id ? ({ ...l, ...patch } as Layer) : l)) }) });
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    setGuides([]);
    if (g?.moved) dispatch({ type: "gesture", before: g.before });
  };

  // ---- layer operations --------------------------------------------------
  const addLayer = useCallback(
    (l: Layer) => {
      commit((d) => ({ ...d, layers: [...d.layers, l] }));
      setSelected(l.id);
    },
    [commit, setSelected],
  );

  const removeLayer = useCallback(
    (id: string) => {
      commit((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) }));
      setSelected(null);
    },
    [commit, setSelected],
  );

  const duplicateLayer = useCallback(
    (id: string) => {
      const src = doc.layers.find((l) => l.id === id);
      if (!src) return;
      const copy = { ...src, id: newId(), x: src.x + 30 * k, y: src.y + 30 * k, locked: false } as Layer;
      commit((d) => {
        const i = d.layers.findIndex((l) => l.id === id);
        const layers = [...d.layers];
        layers.splice(i + 1, 0, copy);
        return { ...d, layers };
      });
      setSelected(copy.id);
    },
    [commit, doc.layers, k, setSelected],
  );

  const moveLayer = (id: string, delta: number) => {
    commit((d) => {
      const i = d.layers.findIndex((l) => l.id === id);
      const j = Math.min(d.layers.length - 1, Math.max(0, i + delta));
      if (i < 0 || i === j) return d;
      const layers = [...d.layers];
      const [l] = layers.splice(i, 1);
      layers.splice(j, 0, l);
      return { ...d, layers };
    });
  };

  // ---- line up and space out ------------------------------------------
  const arrange = (how: AlignHow) => {
    const items = doc.layers.filter((l) => sel.includes(l.id) && !l.locked);
    if (!items.length) return;
    const moves = align(items.map(boxOf), how, { w: W, h: H });
    const by = new Map(items.map((l, i) => [l.id, moves[i]]));
    commit((d) => ({ ...d, layers: d.layers.map((l) => (by.has(l.id) ? ({ ...l, x: l.x + by.get(l.id)!.dx, y: l.y + by.get(l.id)!.dy } as Layer) : l)) }));
  };
  const spread = (axis: "x" | "y") => {
    const items = doc.layers.filter((l) => sel.includes(l.id) && !l.locked);
    const moves = distribute(items.map(boxOf), axis);
    const by = new Map(items.map((l, i) => [l.id, moves[i]]));
    commit((d) => ({ ...d, layers: d.layers.map((l) => (by.has(l.id) ? ({ ...l, x: l.x + by.get(l.id)!.dx, y: l.y + by.get(l.id)!.dy } as Layer) : l)) }));
  };

  const centred = (w: number, h: number) => ({ x: W / 2 - w / 2, y: H / 2 - h / 2, w, h });

  const add = {
    text: () =>
      addLayer({ id: newId(), kind: "text", name: "Text", text: "New text", font: brand.headingFont, weight: 600, size: 110 * k, lineHeight: 1.05, align: "center", color: brand.light, ...centred(820 * k, 110 * k) }),
    caption: () =>
      addLayer({ id: newId(), kind: "text", name: "Small text", text: "Add details", font: brand.bodyFont, weight: 500, size: 44 * k, lineHeight: 1.3, align: "center", color: brand.light, ...centred(760 * k, 44 * k) }),
    arrow: () =>
      addLayer({ id: newId(), kind: "arrow", name: "Arrow", direction: 0, color: brand.dark, badge: "circle", badgeColor: brand.accent, badgeGlow: true, weight: 0.075, ...centred(240 * k, 240 * k) }),
    shape: () =>
      addLayer({ id: newId(), kind: "shape", name: "Shape", shape: "rect", fill: { kind: "solid", color: brand.secondary }, radius: 30 * k, ...centred(640 * k, 260 * k) }),
    circle: () =>
      addLayer({ id: newId(), kind: "shape", name: "Circle", shape: "ellipse", fill: { kind: "solid", color: brand.accent }, ...centred(300 * k, 300 * k) }),
    glow: () => addLayer({ id: newId(), kind: "glow", name: "Glow", color: brand.secondary, strength: 0.45, ...centred(900 * k, 900 * k) }),
    logo: () => addLayer({ id: newId(), kind: "image", name: "Logo", src: { type: "logo" }, fit: "contain", monogramColor: brand.light, ...centred(220 * k, 220 * k) }),
    qr: () => addLayer({ id: newId(), kind: "qr", name: "QR code", value: "https://", color: brand.dark, background: "#FFFFFF", ...centred(380 * k, 380 * k) }),
    widget: (kind: WidgetKind) => {
      const size = kind === "countdown" ? [760, 330] : kind === "clock" ? [640, 300] : [640, 260];
      addLayer(makeWidget(kind, centred(size[0] * k, size[1] * k), brand, timeZone));
    },
    /** A QR code on a card with a line telling people what it does. */
    qrCard: () => {
      const card = centred(560 * k, 720 * k);
      const plate = darken(brand.primary, 0.55);
      const layers: Layer[] = [
        { id: newId(), kind: "shape", name: "QR card", shape: "rect", fill: { kind: "solid", color: plate }, radius: 40 * k, stroke: { color: mix(brand.secondary, plate, 0.35), width: 3 * k }, ...card },
        { id: newId(), kind: "qr", name: "QR code", value: "https://", color: darken(brand.primary, 0.6), background: brand.light, x: card.x + 80 * k, y: card.y + 70 * k, w: 400 * k, h: 400 * k },
        { id: newId(), kind: "text", name: "QR caption", text: "Scan to give", font: brand.headingFont, weight: 600, size: 62 * k, lineHeight: 1.05, align: "center", color: brand.light, x: card.x + 40 * k, y: card.y + 515 * k, w: 480 * k, h: 62 * k },
        { id: newId(), kind: "text", name: "QR hint", text: "Point your phone camera here", font: brand.bodyFont, weight: 500, size: 30 * k, lineHeight: 1.2, align: "center", color: brand.accent, x: card.x + 40 * k, y: card.y + 605 * k, w: 480 * k, h: 30 * k },
      ];
      commit((d) => ({ ...d, layers: [...d.layers, ...layers] }));
      setSelected(layers[1].id);
    },
    art: (art: ArtLayer["art"]) => {
      const item = sceneryItem(art);
      addLayer({ id: newId(), kind: "art", name: item.label, art, colors: item.colors(brand), ...placeBox(item.place, W, H, art) });
    },
    picture: (p: LibraryPicture) => {
      const ar = p.width && p.height ? p.height / p.width : 0.75;
      const w = Math.min(W * 0.8, 820 * k);
      addLayer({ id: newId(), kind: "image", name: p.title, src: { type: "media", path: p.path }, fit: "cover", radius: 24 * k, ...centred(w, w * ar) });
    },
  };

  // ---- keyboard ----------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSel(doc.layers.filter((l) => !l.hidden && !l.locked).map((l) => l.id));
        return;
      }
      if (!selected) return;
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateLayer(selected);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (sel.length > 1) {
          commit((d) => ({ ...d, layers: d.layers.filter((l) => !sel.includes(l.id) || l.locked) }));
          setSel([]);
        } else removeLayer(selected);
      } else if (e.key === "Escape") {
        setSelected(null);
      } else if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = (e.shiftKey ? 20 : 2) * k;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
        commit((doc) => ({ ...doc, layers: doc.layers.map((l) => (sel.includes(l.id) && !l.locked ? ({ ...l, x: l.x + d[0], y: l.y + d[1] } as Layer) : l)) }), `nudge:${sel.join(",")}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, sel, doc.layers, k, undo, redo, duplicateLayer, removeLayer, commit, setSelected]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- saving ------------------------------------------------------------
  const publishCtx = { slug, orgId, brand, timeZone, urls, weather };

  /** A library clip as the background: saves its opening frame as a picture for previews, then uses it. */
  async function takeClip(p: PickedPicture) {
    const url = p.url ?? urls[p.path];
    if (!url) return;
    setStatus({ tone: "info", text: "Getting your video ready…" });
    try {
      const { blob, seconds } = await makePoster(url);
      const poster = `${orgId}/assets/${crypto.randomUUID()}.jpg`;
      const { error } = await createClient().storage.from("media").upload(poster, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (error) throw new Error("The video couldn't be added. Please try again.");
      setExtraUrls((u) => ({ ...u, [poster]: URL.createObjectURL(blob) }));
      const length = seconds || p.video?.seconds || 10;
      commit((d) => ({ ...d, photo: { path: p.path, dim: d.photo?.dim ?? 0.35, video: { seconds: length, poster } } }));
      setPlaying(true);
      setStatus(null);
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message || "That video couldn't be used." });
    }
  }

  async function save(asCopy: boolean) {
    setSaving(true);
    const newName = asCopy && designId ? `Copy of ${name}` : name;
    try {
      // A copy of one size of a set starts its own life outside the set.
      const toSave = asCopy && doc.series ? { ...doc, series: undefined } : doc;
      const res = await publishDesign(toSave, { designId: asCopy ? null : designId, name: newName, templateId }, publishCtx, (text) => setStatus({ tone: "info", text }));
      setSavedDoc(doc);
      setSavedName(newName);
      if (asCopy && designId) setName(newName);
      const what = res.screens === 0 ? "" : res.video ? (res.screens > 1 ? `${res.screens} looping videos` : "a looping video") : res.screens > 1 ? `${res.screens} images` : "";
      setStatus(
        res.screens === 0
          ? { tone: "info", text: "Saved. This size is for sharing online: use Download to get the file." }
          : res.warning || res.stillNote
            ? { tone: "warn", text: [res.stillNote, res.warning].filter(Boolean).join(" "), link: true }
            : { tone: "info", text: what ? `Saved ${what} to your library.` : "Saved to your library.", link: true },
      );
      if (res.id !== designId) {
        setDesignId(res.id);
        router.replace(`/o/${slug}/create/${res.id}`, { scroll: false });
      }
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const [setOpen, setSetOpen] = useState(false);

  async function download() {
    setSaving(true);
    try {
      await downloadDesign(doc, name, publishCtx, (text) => setStatus({ tone: "info", text }));
      setStatus(null);
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message || "The download couldn't be made." });
    } finally {
      setSaving(false);
    }
  }

  // ---- selection overlay -------------------------------------------------
  const selBox = layer ? boxOf(layer) : null;
  const presets = useMemo(() => backgroundPresets(brand), [brand]);
  const [sceneryOpen, setSceneryOpen] = useState(false);
  const swatches = useMemo(
    () => [...new Set([brand.light, brand.dark, brand.primary, brand.secondary, brand.accent, "#FFFFFF", "#000000"].map((c) => c.toUpperCase()))],
    [brand],
  );

  return (
    <div className="w-full">
      {/* Top bar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href={`/o/${slug}/create`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-cloud hover:underline">
          <span aria-hidden className="text-lg leading-none">‹</span> Create
        </Link>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Design name"
          maxLength={120}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-lg font-semibold hover:border-line focus:border-cloud focus:outline-none sm:max-w-md"
        />
        <span className="text-xs text-muted">
          {W}×{H}
          {doc.screens && doc.screens.length > 1 ? ` · ${doc.screens.length} screens side by side` : ""}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo (Ctrl+Z)">Undo</Button>
          <Button variant="ghost" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">Redo</Button>
          <Button variant="ghost" onClick={download} disabled={saving} title={isMoving(doc) ? "Download as an MP4 video" : "Download as a JPEG picture"}>Download</Button>
          <Button variant="secondary" onClick={() => setSetOpen(true)} disabled={saving} title="Make this design for your other screens and for social media">
            {siblings.length ? `Set of ${siblings.length + 1}` : "Other sizes"}
          </Button>
          {canSave && designId && (
            <Button variant="secondary" onClick={() => save(true)} disabled={saving}>Save a copy</Button>
          )}
          {canSave && (canOverwrite || !designId) && (
            <Button onClick={() => save(false)} disabled={saving || (!dirty && !!designId)}>
              {saving ? "Saving…" : designId ? (dirty ? "Save changes" : "Saved") : "Save to library"}
            </Button>
          )}
        </div>
      </div>
      {status && (
        <div className="mb-4">
          <Notice tone={status.tone}>
            {status.text}{" "}
            {status.link && (
              <>
                <Link href={`/o/${slug}/library`} className="underline">Open the library</Link> or{" "}
                <Link href={`/o/${slug}/playlists`} className="underline">add it to a playlist</Link>.
              </>
            )}
          </Notice>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[190px_minmax(0,1fr)_300px]">
        {/* Add + layers */}
        <aside className="order-2 grid gap-4 md:order-1 md:col-span-2 md:grid-cols-2 xl:col-span-1 xl:block xl:space-y-4">
          <Panel title="Add">
            <div className="grid grid-cols-3 gap-2 xl:grid-cols-2">
              <Tool onClick={add.text}>Headline</Tool>
              <Tool onClick={add.caption}>Small text</Tool>
              <Tool onClick={add.arrow}>Arrow</Tool>
              <Tool onClick={add.logo}>Logo</Tool>
              <Tool onClick={() => setPicker("layer")}>Picture</Tool>
              <Tool onClick={add.qr}>QR code</Tool>
              <Tool onClick={add.shape}>Box</Tool>
              <Tool onClick={add.circle}>Circle</Tool>
              <Tool onClick={add.glow}>Glow</Tool>
            </div>
            <p className="mt-4 text-xs font-medium text-silver">Live on the screen</p>
            <div className="mt-2 grid grid-cols-3 gap-2 xl:grid-cols-2">
              <Tool onClick={() => add.widget("countdown")}>Countdown</Tool>
              <Tool onClick={() => add.widget("clock")}>Clock</Tool>
              <Tool onClick={() => add.widget("weather")}>Weather</Tool>
              <Tool onClick={add.qrCard}>QR card</Tool>
            </div>
            <button
              type="button"
              onClick={() => setSceneryOpen(true)}
              className="mt-4 flex min-h-11 w-full items-center justify-between rounded-lg border border-line bg-midnight-3 px-3 text-sm font-medium text-snow hover:border-cloud"
            >
              Scenery
              <span className="text-xs font-normal text-muted">{SCENERY.length} looks ›</span>
            </button>
          </Panel>
          <Panel title="Layers">
            <ol className="max-h-80 space-y-1 overflow-y-auto">
              {[...doc.layers].reverse().map((l) => (
                <li key={l.id} className="flex items-center gap-1">
                  <button
                    onClick={(e) => (e.shiftKey ? setSel((s) => (s.includes(l.id) ? s.filter((x) => x !== l.id) : [...s, l.id])) : setSelected(l.id))}
                    className={`min-h-9 min-w-0 flex-1 truncate rounded-md px-2 text-left text-xs ${
                      sel.includes(l.id) ? "bg-cloud/20 text-snow" : "text-silver hover:bg-midnight-3"
                    } ${l.hidden ? "opacity-50" : ""}`}
                  >
                    {layerName(l)}
                  </button>
                  <button
                    onClick={() => updateLayer(l.id, { hidden: !l.hidden })}
                    className="min-h-9 rounded-md px-2 text-[11px] text-muted hover:text-snow"
                    aria-label={l.hidden ? `Show ${layerName(l)}` : `Hide ${layerName(l)}`}
                  >
                    {l.hidden ? "Show" : "Hide"}
                  </button>
                </li>
              ))}
            </ol>
            <button onClick={() => setSelected(null)} className={`mt-2 min-h-9 w-full rounded-md px-2 text-left text-xs ${!selected ? "bg-cloud/20 text-snow" : "text-silver hover:bg-midnight-3"}`}>
              Background
            </button>
          </Panel>
        </aside>

        {/* Stage */}
        <div ref={stageWrap} className="order-1 flex min-w-0 justify-center md:order-2">
          <div className="relative select-none" style={{ width: dispW, height: dispH }}>
            <canvas
              ref={canvasRef}
              style={{ width: dispW, height: dispH }}
              className={`block rounded-sm bg-black shadow-2xl shadow-black/60 ring-1 ring-white/10 ${fontsReady ? "" : "animate-pulse"}`}
              role="img"
              aria-label={`${name}, ${W} by ${H} pixels`}
            />
            {doc.screens && doc.screens.length > 1 && (
              <div className="pointer-events-none absolute inset-0">
                {doc.screens.slice(0, -1).map((_, i) => {
                  const left = doc.screens!.slice(0, i + 1).reduce((s, x) => s + x.width, 0) * scale;
                  return <div key={i} className="absolute inset-y-0 border-l border-dashed border-white/40" style={{ left }} />;
                })}
              </div>
            )}
            <div
              ref={overlay}
              className="absolute inset-0 cursor-default touch-none"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDoubleClick={() => layer?.kind === "text" && document.getElementById("text-content")?.focus()}
            >
              {guides.map((g, i) =>
                g.axis === "x" ? (
                  <div key={i} className="pointer-events-none absolute inset-y-0 border-l border-magenta" style={{ left: g.at * scale }} />
                ) : (
                  <div key={i} className="pointer-events-none absolute inset-x-0 border-t border-magenta" style={{ top: g.at * scale }} />
                ),
              )}
              {sel.length > 1 &&
                doc.layers
                  .filter((l) => sel.includes(l.id) && l.id !== selected)
                  .map((l) => {
                    const b = boxOf(l);
                    return <div key={l.id} className="pointer-events-none absolute border-2 border-dashed border-cyan/80" style={{ left: b.x * scale - 2, top: b.y * scale - 2, width: b.w * scale + 4, height: b.h * scale + 4 }} />;
                  })}
              {selBox && layer && (
                <div
                  className={`absolute border-2 ${layer.locked ? "border-dashed border-amber-300" : "border-cyan"}`}
                  style={{ left: selBox.x * scale - 2, top: selBox.y * scale - 2, width: selBox.w * scale + 4, height: selBox.h * scale + 4 }}
                >
                  {!layer.locked && (
                    <>
                      <span data-handle="se" className="absolute -bottom-2.5 -right-2.5 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-cyan bg-midnight" />
                      {(layer.kind === "text" || layer.kind === "shape" || layer.kind === "art" || layer.kind === "widget") && (
                        <span data-handle="e" className="absolute -right-2 top-1/2 h-8 w-4 -translate-y-1/2 cursor-ew-resize rounded-full border-2 border-cyan bg-midnight" />
                      )}
                      {(layer.kind === "shape" || layer.kind === "art" || layer.kind === "widget") && (
                        <span data-handle="s" className="absolute -bottom-2 left-1/2 h-4 w-8 -translate-x-1/2 cursor-ns-resize rounded-full border-2 border-cyan bg-midnight" />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Inspector */}
        <aside className="order-3 min-w-0 space-y-4">
          {layer && <ArrangePanel count={sel.length} onAlign={arrange} onDistribute={spread} />}
          {layer ? (
            <LayerInspector
              key={layer.id}
              layer={layer}
              brand={brand}
              swatches={swatches}
              update={(patch, key) => updateLayer(layer.id, patch, key)}
              onDelete={() => removeLayer(layer.id)}
              onDuplicate={() => duplicateLayer(layer.id)}
              onForward={() => moveLayer(layer.id, 1)}
              onBack={() => moveLayer(layer.id, -1)}
              onPickPicture={() => setPicker("layer")}
              timeZone={timeZone}
              now={now}
              size={{ W, H }}
              customFonts={myFonts}
              fontUpload={fontUpload}
            />
          ) : (
            <Panel title="Background">
              <PresetPicker presets={presets} label="background" onPick={(paint) => commit((d) => ({ ...d, background: paint }))} />
              <GradientEditor paint={doc.background} swatches={swatches} onChange={(paint) => commit((d) => ({ ...d, background: paint }), "bg")} />
              <div className="mt-4 border-t border-line pt-4">
                <p className="mb-2 text-xs font-medium text-silver">Photo behind everything</p>
                {doc.photo ? (
                  <>
                    <Range label="Darken" min={0} max={0.9} step={0.05} value={doc.photo.dim} onChange={(v) => commit((d) => ({ ...d, photo: d.photo ? { ...d.photo, dim: v } : d.photo }), "dim")} format={(v) => `${Math.round(v * 100)}%`} />
                    <PictureControls value={doc.photo.adjust} swatches={swatches} onChange={(adjust, key) => commit((d) => ({ ...d, photo: d.photo ? { ...d.photo, adjust } : d.photo }), key)} />
                    {doc.photo.credit && <p className="mt-1 text-[11px] text-muted">{doc.photo.credit}</p>}
                    {doc.photo.video && <p className="mt-1 text-[11px] text-muted">A video clip, playing on a loop. The design saves as a video.</p>}
                    <div className="mt-2 flex gap-3">
                      <button className="min-h-9 text-xs text-cloud hover:underline" onClick={() => setPicker("background")}>{doc.photo.video ? "Change background" : "Change photo"}</button>
                      <button className="min-h-9 text-xs text-red-300 hover:underline" onClick={() => commit((d) => ({ ...d, photo: undefined }))}>{doc.photo.video ? "Remove video" : "Remove photo"}</button>
                    </div>
                  </>
                ) : (
                  <button className="min-h-9 text-xs text-cloud hover:underline" onClick={() => setPicker("background")}>
                    {photoTools.stock || photoTools.ai ? `Choose a photo: yours, free photos or AI${videos.length ? ", or a video clip" : ""}` : `Choose a photo${videos.length ? " or video clip" : ""} from your library`}
                  </button>
                )}
              </div>
              <MotionControls
                motion={doc.motion}
                hasPhoto={!!doc.photo}
                playing={playing}
                swatches={swatches}
                onChange={(m, key) => commit((d) => ({ ...d, motion: m }), key)}
                onTogglePlay={() => setPlaying((p) => !p)}
                ColorField={ColorField}
                Range={Range}
              />
              <div className="mt-4 border-t border-line pt-4">
                <Range label="Film grain (smooths gradients on LED)" min={0} max={0.2} step={0.01} value={doc.grain ?? 0} onChange={(v) => commit((d) => ({ ...d, grain: v }), "grain")} format={(v) => `${Math.round(v * 100)}`} />
              </div>
              <p className="mt-4 text-xs text-muted">Tip: click anything on the design to change it. Drag to move, use the round handle to resize. Arrow keys nudge, Delete removes.</p>
            </Panel>
          )}
        </aside>
      </div>

      {setOpen && (
        <SetDialog
          doc={doc}
          name={name}
          designId={designId}
          templateId={templateId}
          sizes={sizes}
          siblings={siblings}
          ctx={publishCtx}
          brand={brand}
          images={images}
          ready={fontsReady}
          measure={boxOf}
          canSave={canSave && (canOverwrite || !designId)}
          onSourceSaved={(saved, id) => {
            dispatch({ type: "commit", next: saved, now: Date.now() });
            setSavedDoc(saved);
            setSavedName(name);
            if (id !== designId) {
              setDesignId(id);
              router.replace(`/o/${slug}/create/${id}`, { scroll: false });
            }
          }}
          onClose={() => setSetOpen(false)}
        />
      )}
      {sceneryOpen && (
        <SceneryPicker
          brand={brand}
          background={doc.background}
          ratio={H / W}
          onClose={() => setSceneryOpen(false)}
          onPick={(art) => {
            add.art(art);
            setSceneryOpen(false);
          }}
        />
      )}
      {picker && (
        <PhotoPicker
          slug={slug}
          canvas={{ width: W, height: H }}
          pictures={pictures}
          urls={urls}
          photos={photos}
          tools={photoTools}
          videos={picker === "background" ? videos : undefined}
          onClose={() => setPicker(null)}
          onPick={(p: PickedPicture) => {
            if (p.url) setExtraUrls((u) => ({ ...u, [p.path]: p.url! }));
            if (picker === "background" && p.video) {
              setPicker(null);
              void takeClip(p);
              return;
            }
            if (picker === "background") commit((d) => ({ ...d, photo: { path: p.path, dim: d.photo?.dim ?? 0.45, ...(p.credit ? { credit: p.credit } : {}) } }));
            else if (layer && layer.kind === "image" && layer.src.type === "media") updateLayer(layer.id, { src: { type: "media", path: p.path }, name: p.title });
            else add.picture(p);
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}

const ALIGN_BUTTONS: { how: AlignHow; label: string; title: string }[] = [
  { how: "left", label: "⇤", title: "Line up left edges" },
  { how: "center", label: "↔", title: "Line up centres across" },
  { how: "right", label: "⇥", title: "Line up right edges" },
  { how: "top", label: "⤒", title: "Line up tops" },
  { how: "middle", label: "↕", title: "Line up middles" },
  { how: "bottom", label: "⤓", title: "Line up bottoms" },
];

/** Line up and space out: with one item it lines up with the canvas, with several with each other. */
function ArrangePanel({ count, onAlign, onDistribute }: { count: number; onAlign: (h: AlignHow) => void; onDistribute: (a: "x" | "y") => void }) {
  return (
    <section className="rounded-2xl border border-line bg-midnight-2 p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-silver">{count > 1 ? `${count} items selected` : "Line up"}</h2>
        <span className="text-[11px] text-muted">{count > 1 ? "with each other" : "with the page"}</span>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {ALIGN_BUTTONS.map((b) => (
          <button key={b.how} onClick={() => onAlign(b.how)} title={b.title} aria-label={b.title} className="min-h-9 rounded-md border border-line text-base text-silver hover:border-cloud hover:text-snow">
            {b.label}
          </button>
        ))}
      </div>
      {count > 2 && (
        <div className="mt-2 grid grid-cols-2 gap-1">
          <button onClick={() => onDistribute("x")} className="min-h-9 rounded-md border border-line text-xs text-silver hover:border-cloud">Even gaps across</button>
          <button onClick={() => onDistribute("y")} className="min-h-9 rounded-md border border-line text-xs text-silver hover:border-cloud">Even gaps down</button>
        </div>
      )}
      <p className="mt-2 text-[11px] text-muted">Shift-click to select more. Items snap to edges and centres as you drag; hold Alt to place freely.</p>
    </section>
  );
}

/** Scenery and glows that fill the picture: not useful to snap to. */
function isBackdrop(l: Layer, W: number, H: number): boolean {
  return (l.kind === "art" || l.kind === "glow") && (l.w >= W * 0.85 || l.h >= H * 0.85);
}

function layerName(l: Layer): string {
  if (l.kind === "text") return l.text.split("\n")[0].slice(0, 28) || "Text";
  if (l.kind === "arrow") return `Arrow (${arrowLabel(l.direction).toLowerCase()})`;
  return l.name ?? l.kind;
}

// ---------------------------------------------------------------------------
// Inspector pieces
// ---------------------------------------------------------------------------
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-midnight-2 p-4">
      <h2 className="mb-3 text-sm font-semibold text-silver">{title}</h2>
      {children}
    </section>
  );
}

function Tool({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className="min-h-11 rounded-lg border border-line bg-midnight-3 px-2 text-xs font-medium text-snow hover:border-cloud">
      {children}
    </button>
  );
}

function Range({ label, min, max, step, value, onChange, format }: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="block text-xs text-muted">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="text-silver">{format ? format(value) : Math.round(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-cloud" />
    </label>
  );
}

/** A new colour that keeps the old one's see-through amount (scenery like light rays is faint on purpose). */
function keepAlpha(old: string, next: string): string {
  const m = old.match(/rgba\(([^)]+)\)/);
  if (!m) return next;
  const a = Number(m[1].split(",")[3]);
  if (!Number.isFinite(a) || a >= 1) return next;
  const hex = toHex(next).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}

function toHex(c: string): string {
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return c.length === 4 ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c;
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return "#ffffff";
  const [r, g, b] = m[1].split(",").map((s) => Number(s.trim()));
  return "#" + [r, g, b].map((v) => Math.round(v || 0).toString(16).padStart(2, "0")).join("");
}

/** Crop (zoom and which part shows), mirror, black and white, and a colour wash. */
function PictureControls({ value, swatches, onChange }: { value?: PictureAdjust; swatches: string[]; onChange: (a: PictureAdjust | undefined, mergeKey?: string) => void }) {
  const a = value ?? {};
  const set = (patch: Partial<PictureAdjust>, key?: string) => {
    const next: PictureAdjust = { ...a, ...patch };
    for (const k of Object.keys(next) as (keyof PictureAdjust)[]) if (next[k] === undefined) delete next[k];
    onChange(Object.keys(next).length ? next : undefined, key);
  };
  const zoom = a.zoom ?? 1;
  return (
    <div className="space-y-3 rounded-lg border border-line p-3">
      <p className="text-xs font-medium text-silver">Crop and colour</p>
      <Range label="Zoom in" min={1} max={4} step={0.05} value={zoom} onChange={(v) => set({ zoom: v <= 1.001 ? undefined : v }, "pzoom")} format={(v) => `${Math.round(v * 100)}%`} />
      <Range label="Show more of: left ↔ right" min={0} max={1} step={0.01} value={a.fx ?? 0.5} onChange={(v) => set({ fx: Math.abs(v - 0.5) < 0.005 ? undefined : v }, "pfx")} format={(v) => (v < 0.45 ? "Left" : v > 0.55 ? "Right" : "Middle")} />
      <Range label="Show more of: top ↕ bottom" min={0} max={1} step={0.01} value={a.fy ?? 0.5} onChange={(v) => set({ fy: Math.abs(v - 0.5) < 0.005 ? undefined : v }, "pfy")} format={(v) => (v < 0.45 ? "Top" : v > 0.55 ? "Bottom" : "Middle")} />
      <div className="flex flex-wrap gap-2">
        <Seg label="Mirror" value={a.flip ? "on" : "off"} onChange={(v) => set({ flip: v === "on" || undefined })} options={[{ value: "off", label: "Off" }, { value: "on", label: "⇋ Flip" }]} />
        <Seg label="Black and white" value={a.mono ? "on" : "off"} onChange={(v) => set({ mono: v === "on" || undefined })} options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]} />
      </div>
      <Seg
        label="Colour wash"
        value={a.tint ? "on" : "off"}
        onChange={(v) => set({ tint: v === "on" ? { color: swatches[0] ?? "#C98A2E", amount: 0.6 } : undefined })}
        options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]}
      />
      {a.tint && (
        <>
          <ColorField label="Wash colour" value={a.tint.color} swatches={swatches} onChange={(c) => set({ tint: { ...a.tint!, color: c } })} />
          <Range label="Wash strength" min={0.1} max={1} step={0.05} value={a.tint.amount} onChange={(v) => set({ tint: { ...a.tint!, amount: v } }, "ptint")} format={(v) => `${Math.round(v * 100)}%`} />
        </>
      )}
      {value && (
        <button type="button" className="min-h-8 text-xs text-cloud hover:underline" onClick={() => onChange(undefined)}>
          Reset crop and colour
        </button>
      )}
    </div>
  );
}

function ColorField({ label, value, swatches, onChange }: { label: string; value: string; swatches: string[]; onChange: (c: string) => void }) {
  const [more, setMore] = useState(false);
  const current = value.toUpperCase();
  const dot = (c: string, size = "h-7 w-7") => (
    <button
      key={c}
      onClick={() => onChange(c)}
      aria-label={`Use ${c}`}
      title={c}
      className={`${size} rounded-full ring-1 ${current === c ? "ring-2 ring-cyan" : "ring-black/15"}`}
      style={{ background: c }}
    />
  );
  return (
    <div className="text-xs text-muted">
      <span>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {swatches.map((c) => dot(c))}
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          className={`h-7 rounded-full border px-2.5 text-[11px] font-medium ${more ? "border-cloud bg-cloud/15 text-snow" : "border-line text-silver hover:border-cloud"}`}
        >
          More
        </button>
        <label
          className="relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-line pl-1 pr-2.5 text-[11px] font-medium text-silver hover:border-cloud"
          title="Pick any colour"
        >
          <span className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }} />
          Custom
          <input type="color" value={toHex(value)} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${label}: any colour`} />
        </label>
      </div>
      {more && <div className="mt-2 grid grid-cols-6 gap-1.5 rounded-lg bg-midnight-3 p-2">{MORE_COLOURS.map((c) => dot(c, "h-6 w-6"))}</div>}
    </div>
  );
}

function Seg<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: string; title?: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="text-xs text-muted">
      <span>{label}</span>
      <div className="mt-1 flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={String(o.value)}
            title={o.title}
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={`min-h-9 min-w-9 rounded-md border px-2 text-xs ${o.value === value ? "border-cloud bg-cloud/20 text-snow" : "border-line text-silver hover:border-cloud"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function GradientEditor({ paint, swatches, onChange }: { paint: Paint; swatches: string[]; onChange: (p: Paint) => void }) {
  const top = paint.kind === "solid" ? paint.color : paint.stops[0]?.color ?? "#000000";
  const bottom = paint.kind === "solid" ? paint.color : paint.stops[paint.stops.length - 1]?.color ?? "#000000";
  const mode = paint.kind === "solid" ? "solid" : "gradient";
  const angle = paint.kind === "linear" ? paint.angle : 180;
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <Seg
        label="Fill"
        value={mode}
        options={[{ value: "gradient", label: "Gradient" }, { value: "solid", label: "Solid" }]}
        onChange={(m) => onChange(m === "solid" ? { kind: "solid", color: top } : { kind: "linear", angle: 180, stops: [{ at: 0, color: top }, { at: 1, color: darken(toHex(top), 0.6) }] })}
      />
      {paint.kind === "solid" ? (
        <ColorField label="Colour" value={paint.color} swatches={swatches} onChange={(c) => onChange({ kind: "solid", color: c })} />
      ) : (
        <>
          <ColorField label="Start colour" value={top} swatches={swatches} onChange={(c) => onChange({ kind: "linear", angle, stops: [{ at: 0, color: c }, { at: 1, color: bottom }] })} />
          <ColorField label="End colour" value={bottom} swatches={swatches} onChange={(c) => onChange({ kind: "linear", angle, stops: [{ at: 0, color: top }, { at: 1, color: c }] })} />
          <div className="flex flex-wrap items-end gap-3">
            <Seg
              label="Direction"
              value={[180, 135, 90].includes(angle) ? angle : 180}
              onChange={(a) => onChange({ kind: "linear", angle: a, stops: [{ at: 0, color: top }, { at: 1, color: bottom }] })}
              options={[{ value: 180, label: "↓ Down" }, { value: 135, label: "↘ Diagonal" }, { value: 90, label: "→ Across" }]}
            />
            <button
              type="button"
              onClick={() => onChange({ kind: "linear", angle, stops: [{ at: 0, color: bottom }, { at: 1, color: top }] })}
              className="min-h-9 rounded-md border border-line px-2 text-xs text-silver hover:border-cloud"
            >
              ⇅ Swap
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface InspectorProps {
  layer: Layer;
  brand: Brand;
  swatches: string[];
  update: (patch: Partial<Layer>, mergeKey?: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onForward: () => void;
  onBack: () => void;
  onPickPicture: () => void;
  timeZone: string;
  now: Date;
  /** The design's size, for quick placement. */
  size: { W: number; H: number };
  customFonts: { key: CustomFontKey; label: string }[];
  fontUpload: FontUpload;
}

function LayerInspector({ layer: l, brand, swatches, update, onDelete, onDuplicate, onForward, onBack, onPickPicture, timeZone, now, size, customFonts, fontUpload }: InspectorProps) {
  const widgetTitle = l.kind === "widget" ? { clock: "Clock", countdown: "Countdown", weather: "Weather" }[l.widget] : "";
  const title = { text: "Text", shape: "Shape", glow: "Glow", arrow: "Arrow", image: l.kind === "image" && l.src.type === "logo" ? "Logo" : "Picture", qr: "QR code", art: "Scenery", widget: widgetTitle }[l.kind];
  return (
    <Panel title={title}>
      <div className="space-y-4">
        {l.kind === "text" && <TextControls l={l} swatches={swatches} update={update} customFonts={customFonts} fontUpload={fontUpload} />}
        {l.kind === "widget" && <WidgetControls l={l} brand={brand} swatches={swatches} update={update} timeZone={timeZone} now={now} />}

        {l.kind === "arrow" && (
          <>
            <div className="text-xs text-muted">
              <span>Direction</span>
              <div className="mt-1 grid w-36 grid-cols-3 gap-1">
                {[315, 0, 45, 270, -1, 90, 225, 180, 135].map((d) =>
                  d < 0 ? (
                    <span key="c" />
                  ) : (
                    <button
                      key={d}
                      aria-label={arrowLabel(d)}
                      aria-pressed={l.direction === d}
                      onClick={() => update({ direction: d })}
                      className={`h-11 rounded-md border text-lg ${l.direction === d ? "border-cloud bg-cloud/20 text-snow" : "border-line text-silver hover:border-cloud"}`}
                    >
                      {ARROW_GLYPH[d]}
                    </button>
                  ),
                )}
              </div>
            </div>
            <Seg label="Badge" value={l.badge} onChange={(v) => update({ badge: v })} options={[{ value: "circle", label: "Circle" }, { value: "square", label: "Square" }, { value: "none", label: "None" }]} />
            <ColorField label="Arrow colour" value={l.color} swatches={swatches} onChange={(c) => update({ color: c })} />
            {l.badge !== "none" && <ColorField label="Badge colour" value={l.badgeColor} swatches={swatches} onChange={(c) => update({ badgeColor: c })} />}
            {l.badge !== "none" && <Seg label="Glow" value={l.badgeGlow ? "on" : "off"} onChange={(v) => update({ badgeGlow: v === "on" })} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />}
            <Range label="Line weight" min={0.03} max={0.16} step={0.005} value={l.weight} onChange={(v) => update({ weight: v }, "weight")} format={(v) => v.toFixed(2)} />
          </>
        )}

        {l.kind === "shape" && (
          <>
            <Seg label="Shape" value={l.shape} onChange={(v) => update({ shape: v })} options={[{ value: "rect", label: "Box" }, { value: "ellipse", label: "Oval" }]} />
            <PresetPicker presets={backgroundPresets(brand)} label="fill" onPick={(p) => update({ fill: p })} />
            <GradientEditor paint={l.fill} swatches={swatches} onChange={(p) => update({ fill: p }, "fill")} />
            {l.shape === "rect" && <Range label="Corner roundness" min={0} max={Math.min(l.w, l.h) / 2} step={1} value={l.radius ?? 0} onChange={(v) => update({ radius: v }, "radius")} />}
            <Seg label="Outline" value={l.stroke ? "on" : "off"} onChange={(v) => update({ stroke: v === "on" ? { color: brand.accent, width: Math.max(2, Math.min(l.w, l.h) * 0.01) } : undefined })} options={[{ value: "off", label: "None" }, { value: "on", label: "Outline" }]} />
            {l.stroke && <ColorField label="Outline colour" value={l.stroke.color} swatches={swatches} onChange={(c) => update({ stroke: { ...l.stroke!, color: c } })} />}
          </>
        )}

        {l.kind === "glow" && (
          <>
            <ColorField label="Colour" value={l.color} swatches={[...swatches, "#FFD696", "#FFF3D6"]} onChange={(c) => update({ color: c })} />
            <Range label="Strength" min={0.05} max={1} step={0.05} value={l.strength} onChange={(v) => update({ strength: v }, "strength")} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}

        {l.kind === "image" && (
          <>
            {l.src.type === "logo" ? (
              <>
                <p className="text-xs text-muted">{brand.logoPath ? "Your logo from the brand kit." : "No logo yet, so your initials show. Add a logo in the brand kit."}</p>
                {!brand.logoPath && <ColorField label="Initials colour" value={l.monogramColor ?? "#FFFFFF"} swatches={swatches} onChange={(c) => update({ monogramColor: c })} />}
              </>
            ) : (
              <>
                <button className="min-h-9 text-xs text-cloud hover:underline" onClick={onPickPicture}>Choose another picture</button>
                <Seg label="Fit" value={l.fit} onChange={(v) => update({ fit: v })} options={[{ value: "cover", label: "Fill the frame" }, { value: "contain", label: "Show it all" }]} />
                <Range label="Corner roundness" min={0} max={Math.min(l.w, l.h) / 2} step={1} value={l.radius ?? 0} onChange={(v) => update({ radius: v }, "radius")} />
                <PictureControls value={l.adjust} swatches={swatches} onChange={(adjust, key) => update({ adjust }, key)} />
              </>
            )}
          </>
        )}

        {l.kind === "qr" && (
          <>
            <label className="block text-xs text-muted">
              Link it opens
              <input
                value={l.value}
                onChange={(e) => update({ value: e.target.value.slice(0, 500) }, "value")}
                placeholder="https://yourchurch.org/give"
                className="mt-1 min-h-10 w-full rounded-lg border border-line bg-midnight px-2 text-sm text-snow focus:border-cloud focus:outline-none"
              />
            </label>
            <p className="text-xs text-muted">Test it with your phone camera on the screen before Sunday.</p>
            <ColorField label="Code colour" value={l.color} swatches={swatches} onChange={(c) => update({ color: c })} />
            <ColorField label="Card colour" value={l.background} swatches={swatches} onChange={(c) => update({ background: c })} />
          </>
        )}

        {l.kind === "art" && <SceneryControls l={l} brand={brand} swatches={swatches} update={update} size={size} />}

        <div className="space-y-3 border-t border-line pt-4">
          <Range label="See-through" min={0.05} max={1} step={0.05} value={l.opacity ?? 1} onChange={(v) => update({ opacity: v }, "opacity")} format={(v) => `${Math.round(v * 100)}%`} />
          {l.kind !== "widget" && <Range label="Tilt" min={-45} max={45} step={1} value={l.rotation ?? 0} onChange={(v) => update({ rotation: v }, "rotation")} format={(v) => `${v}°`} />}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={onForward}>Forward</Button>
          <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={onBack}>Back</Button>
          <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={onDuplicate}>Duplicate</Button>
          <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={() => update({ locked: !l.locked })}>{l.locked ? "Unlock" : "Lock"}</Button>
          <Button variant="danger" className="min-h-9 px-3 text-xs" onClick={onDelete}>Delete</Button>
        </div>
      </div>
    </Panel>
  );
}

const inputCls = "mt-1 min-h-10 w-full rounded-lg border border-line bg-midnight px-2 text-sm text-snow focus:border-cloud focus:outline-none";

interface Place {
  name: string;
  lat: number;
  lon: number;
}

function WidgetControls({ l, brand, swatches, update, timeZone, now }: { l: WidgetLayer; brand: Brand; swatches: string[]; update: InspectorProps["update"]; timeZone: string; now: Date }) {
  const [query, setQuery] = useState(l.place ?? "");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const presets = useMemo(() => platePresets(brand), [brand]);
  const playerFont = l.widget !== "countdown";

  async function findPlace() {
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=6&language=en&format=json&countryCode=US`);
      const j = r.ok ? await r.json() : null;
      setPlaces(
        ((j?.results ?? []) as { name: string; admin1?: string; latitude: number; longitude: number }[]).map((p) => ({
          name: [p.name, p.admin1].filter(Boolean).join(", "),
          lat: p.latitude,
          lon: p.longitude,
        })),
      );
    } catch {
      setPlaces([]);
    } finally {
      setSearching(false);
    }
  }

  const target = l.target ? wallToInstant(l.target, timeZone) : null;
  return (
    <>
      <p className="rounded-lg bg-cloud/10 p-3 text-xs leading-relaxed text-silver">
        {l.widget === "clock" && "Keeps time on the screen itself, even if the internet drops. The numbers use the screen's own clean font."}
        {l.widget === "weather" && "The screen fetches the weather every 10 minutes from NovaStar's weather service, in the screen's own font."}
        {l.widget === "countdown" && "Counts down live on the screen in your chosen font, and switches to your message when the moment arrives."}
      </p>
      <label className="block text-xs text-muted">
        Label above
        <input value={l.label} maxLength={40} onChange={(e) => update({ label: e.target.value }, "label")} placeholder="Leave empty for none" className={inputCls} />
      </label>

      {l.widget === "countdown" && (
        <>
          <label className="block text-xs text-muted">
            Counting down to
            <input type="datetime-local" value={l.target ?? ""} onChange={(e) => update({ target: e.target.value }, "target")} className={inputCls} />
          </label>
          {target && target.getTime() < now.getTime() && <p className="text-xs text-amber-300">That moment has passed, so the screen shows your message.</p>}
          <Seg label="Show" value={l.units ?? "days"} onChange={(v) => update({ units: v })} options={[{ value: "days", label: "Days to go" }, { value: "dhm", label: "Days, hours, minutes" }]} />
          <label className="block text-xs text-muted">
            When it arrives, show
            <input value={l.done ?? ""} maxLength={30} onChange={(e) => update({ done: e.target.value }, "done")} placeholder="Happening now" className={inputCls} />
          </label>
        </>
      )}

      {l.widget === "clock" && (
        <>
          <Seg label="Time" value={l.hour12 === false ? "24" : "12"} onChange={(v) => update({ hour12: v === "12" })} options={[{ value: "12", label: "10:45 AM" }, { value: "24", label: "10:45 (24 h)" }]} />
          <Seg label="Day and date" value={l.showDate ? "on" : "off"} onChange={(v) => update({ showDate: v === "on" })} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} />
          <p className="text-xs text-muted">Uses your church&apos;s time zone ({timeZone.replace(/_/g, " ")}).</p>
        </>
      )}

      {l.widget === "weather" && (
        <>
          <div className="text-xs text-muted">
            Town or city
            <div className="mt-1 flex gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && findPlace()} placeholder="e.g. Columbus" className={`${inputCls} mt-0`} />
              <Button variant="secondary" className="min-h-10 px-3 text-xs" onClick={findPlace} disabled={searching}>{searching ? "…" : "Find"}</Button>
            </div>
          </div>
          {places && (
            <ul className="space-y-1">
              {places.length === 0 && <li className="text-xs text-muted">No match. Try the nearest larger town.</li>}
              {places.map((p) => (
                <li key={`${p.lat},${p.lon}`}>
                  <button
                    className="min-h-9 w-full rounded-md px-2 text-left text-xs text-silver hover:bg-midnight-3"
                    onClick={() => {
                      update({ place: p.name, lat: p.lat, lon: p.lon });
                      setQuery(p.name);
                      setPlaces(null);
                    }}
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {l.place ? <p className="text-xs text-muted">Showing weather for {l.place}.</p> : <p className="text-xs text-amber-300">Pick your town so the screen shows your weather.</p>}
          <Seg label="Units" value={l.unit ?? "F"} onChange={(v) => update({ unit: v })} options={[{ value: "F", label: "°F" }, { value: "C", label: "°C" }]} />
        </>
      )}

      <div className="space-y-3 border-t border-line pt-4">
        <p className="text-xs font-medium text-silver">Card</p>
        <div className="grid grid-cols-5 gap-2">
          {presets.map((p) => (
            <button
              key={p.name}
              title={p.name}
              aria-label={`${p.name} card`}
              onClick={() => update({ plate: p.plate, valueColor: p.value, labelColor: p.label, border: p.border })}
              className="flex h-10 items-center justify-center rounded-md text-sm font-semibold ring-1 ring-line hover:ring-cloud"
              style={{ background: p.plate, color: p.value, boxShadow: p.border ? `inset 0 0 0 2px ${p.border}` : undefined }}
            >
              12
            </button>
          ))}
        </div>
        <ColorField label="Card colour" value={l.plate} swatches={swatches} onChange={(c) => update({ plate: c })} />
        <ColorField label="Number colour" value={l.valueColor} swatches={swatches} onChange={(c) => update({ valueColor: c })} />
        <ColorField label="Label colour" value={l.labelColor} swatches={swatches} onChange={(c) => update({ labelColor: c })} />
        <Seg label="Fine border" value={l.border ? "on" : "off"} onChange={(v) => update({ border: v === "on" ? l.labelColor : undefined })} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
        {l.border && <ColorField label="Border colour" value={l.border} swatches={swatches} onChange={(c) => update({ border: c })} />}
        <Range label="Corner roundness" min={0} max={Math.min(l.w, l.h) / 2} step={1} value={l.radius} onChange={(v) => update({ radius: v }, "radius")} />
        {playerFont ? (
          <Seg
            label="Number style"
            value={l.font === "fraunces" || l.font === "playfair" ? "serif" : "sans"}
            onChange={(v) => update({ font: v === "serif" ? "playfair" : "inter" })}
            options={[{ value: "sans", label: "Clean" }, { value: "serif", label: "Classic serif" }]}
          />
        ) : (
          <label className="block text-xs text-muted">
            Number font
            <select value={l.font} onChange={(e) => update({ font: e.target.value as WidgetLayer["font"] })} className={inputCls}>
              {FONT_KEYS.map((key) => (
                <option key={key} value={key}>{FONTS[key].label}</option>
              ))}
            </select>
          </label>
        )}
        <Seg label="Weight" value={l.weight >= 600 ? "bold" : "regular"} onChange={(v) => update({ weight: v === "bold" ? 650 : 450 })} options={[{ value: "regular", label: "Regular" }, { value: "bold", label: "Bold" }]} />
      </div>
    </>
  );
}

function TextControls({ l, swatches, update, customFonts, fontUpload }: { l: TextLayer; swatches: string[]; update: InspectorProps["update"]; customFonts: InspectorProps["customFonts"]; fontUpload: FontUpload }) {
  const f = fontInfo(l.font);
  return (
    <>
      <label className="block text-xs text-muted">
        Words
        <textarea
          id="text-content"
          value={l.text}
          onChange={(e) => update({ text: e.target.value }, "text")}
          rows={3}
          className="mt-1 w-full rounded-lg border border-line bg-midnight px-2 py-2 text-sm text-snow focus:border-cloud focus:outline-none"
        />
      </label>
      <FontPicker value={l.font} onChange={(font) => update({ font })} custom={customFonts} upload={fontUpload} />
      <Seg
        label="Weight"
        value={l.weight}
        onChange={(v) => update({ weight: v })}
        options={[400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: String(w / 100), title: `Weight ${w}` }))}
      />
      <Range label="Size" min={8} max={Math.max(400, l.size * 1.5)} step={1} value={l.size} onChange={(v) => update({ size: v }, "size")} format={(v) => `${Math.round(v)} px`} />
      <ColorField label="Colour" value={l.color} swatches={swatches} onChange={(c) => update({ color: c })} />
      <Seg label="Align" value={l.align} onChange={(v) => update({ align: v })} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} />
      <div className="flex flex-wrap gap-2">
        {f.italic && (
          <Seg label="Italic" value={l.italic ? "on" : "off"} onChange={(v) => update({ italic: v === "on" })} options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]} />
        )}
        <Seg label="Capitals" value={l.uppercase ? "on" : "off"} onChange={(v) => update({ uppercase: v === "on" })} options={[{ value: "off", label: "As typed" }, { value: "on", label: "ALL CAPS" }]} />
        <Seg label="Glow" value={l.glow ? "on" : "off"} onChange={(v) => update({ glow: v === "on" ? { color: "rgba(255,200,120,0.45)", blur: l.size * 0.5 } : undefined })} options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]} />
      </div>
      <Range label="Letter spacing" min={-0.05} max={0.5} step={0.01} value={l.letterSpacing ?? 0} onChange={(v) => update({ letterSpacing: v }, "ls")} format={(v) => v.toFixed(2)} />
      <Range label="Line spacing" min={0.7} max={2} step={0.02} value={l.lineHeight} onChange={(v) => update({ lineHeight: v }, "lh")} format={(v) => v.toFixed(2)} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------

/** A small live preview of one scenery piece on the design's own background. */
function SceneryThumb({ art, brand, background, ratio }: { art: ArtLayer["art"]; brand: Brand; background: Paint; ratio: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = 216;
  const h = Math.round(Math.min(2, Math.max(0.5, ratio)) * w);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    // Drawn at poster size and scaled down, so scattered pieces look as they will.
    const item = sceneryItem(art);
    const DW = 1080;
    const DH = Math.round((DW * h) / w);
    const layer: ArtLayer = { id: `preview-${art}`, kind: "art", art, colors: item.colors(brand), ...placeBox(item.place, DW, DH, art) };
    const doc: DesignDoc = { version: 1, width: DW, height: DH, background, layers: [layer] };
    renderDoc(ctx, doc, { images: new Map(), brand }, { scale: w / DW });
  }, [art, brand, background, w, h]);
  return <canvas ref={ref} width={w} height={h} className="block h-auto w-full rounded-md" aria-hidden />;
}

function SceneryPicker({ brand, background, ratio, onClose, onPick }: { brand: Brand; background: Paint; ratio: number; onClose: () => void; onPick: (art: ArtLayer["art"]) => void }) {
  const [group, setGroup] = useState<SceneryGroup | "All">("All");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const shown = SCENERY.filter((s) => group === "All" || s.group === group);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Add scenery" onClick={onClose}>
      <div className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-line bg-midnight-2 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Add scenery</h2>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
        <p className="mb-3 text-sm text-muted">Shown on your background. After adding, change its colours, amount, size and softness on the right.</p>
        <div role="tablist" aria-label="Scenery groups" className="mb-4 flex flex-wrap gap-1.5">
          {(["All", ...SCENERY_GROUPS] as const).map((g) => (
            <button
              key={g}
              role="tab"
              aria-selected={group === g}
              onClick={() => setGroup(g)}
              className={`min-h-9 rounded-full border px-3 text-sm ${group === g ? "border-cloud bg-cloud/15 font-semibold text-snow" : "border-line text-silver hover:border-cloud"}`}
            >
              {g}
            </button>
          ))}
        </div>
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {shown.map((s) => (
            <li key={s.art}>
              <button onClick={() => onPick(s.art)} className="block w-full overflow-hidden rounded-lg p-1 text-left ring-1 ring-line hover:ring-2 hover:ring-cloud" aria-label={`Add ${s.label}`}>
                <SceneryThumb art={s.art} brand={brand} background={background} ratio={ratio} />
                <span className="block truncate px-1 pt-1.5 pb-0.5 text-xs font-medium">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const SCENERY_MOODS: { name: string; colors: (b: Brand) => string[] }[] = [
  { name: "Your colours", colors: (b) => [b.primary, b.secondary, b.accent, b.light] },
  { name: "Warm gold", colors: () => ["#FFD08A", "#F5A65B", "#FFF1D0", "#E9B949"] },
  { name: "Soft pink", colors: () => ["#F9A8C4", "#FFD6E2", "#FFFFFF", "#E879A6"] },
  { name: "Lavender", colors: () => ["#C4B5FD", "#E9D5FF", "#FFFFFF", "#8B5CF6"] },
  { name: "Fresh green", colors: () => ["#86C67C", "#C9E7B8", "#FFFFFF", "#3E8E5A"] },
  { name: "Ocean", colors: () => ["#7DD3FC", "#38BDF8", "#E0F2FE", "#0E7490"] },
  { name: "White", colors: () => ["#FFFFFF", "#F5F7FA", "#E6E8EF", "#FFFFFF"] },
  { name: "Party", colors: () => ["#FF5FA2", "#FFC93C", "#3BC9DB", "#7B61FF"] },
];

function SceneryControls({ l, brand, swatches, update, size }: { l: ArtLayer; brand: Brand; swatches: string[]; update: InspectorProps["update"]; size: { W: number; H: number } }) {
  const item = sceneryItem(l.art);
  return (
    <div className="space-y-4">
      <div className="text-xs text-muted">
        <span>Colour mood</span>
        <div className="mt-1 grid grid-cols-4 gap-1.5">
          {SCENERY_MOODS.map((m) => {
            const cols = m.colors(brand);
            return (
              <button
                key={m.name}
                title={m.name}
                aria-label={`${m.name} colours`}
                onClick={() => update({ colors: l.colors.map((old, i) => keepAlpha(old, cols[i % cols.length])) })}
                className="flex h-8 overflow-hidden rounded-md ring-1 ring-line hover:ring-cloud"
              >
                {cols.slice(0, 4).map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}
              </button>
            );
          })}
        </div>
      </div>
      {l.colors.map((c, i) => (
        <ColorField
          key={i}
          label={l.colors.length > 1 ? `Colour ${i + 1}` : "Colour"}
          value={toHex(c).toUpperCase()}
          swatches={swatches}
          onChange={(v) => update({ colors: l.colors.map((x, j) => (j === i ? keepAlpha(x, v) : x)) })}
        />
      ))}
      {item.scatter && <Range label="Amount" min={0.3} max={2.5} step={0.1} value={l.density ?? 1} onChange={(v) => update({ density: v }, "density")} format={(v) => `${Math.round(v * 100)}%`} />}
      <Range label="Size of pieces" min={0.4} max={2.5} step={0.1} value={l.scale ?? 1} onChange={(v) => update({ scale: v }, "scale")} format={(v) => `${Math.round(v * 100)}%`} />
      <Range label="Softness (blur)" min={0} max={1} step={0.05} value={l.blur ?? 0} onChange={(v) => update({ blur: v }, "blur")} format={(v) => `${Math.round(v * 100)}%`} />
      <div className="flex flex-wrap items-end gap-2">
        <Seg
          label="Flip"
          value={`${l.flipX ? "x" : ""}${l.flipY ? "y" : ""}` || "none"}
          onChange={(v) => update({ flipX: v === "x" || v === "xy", flipY: v === "y" || v === "xy" })}
          options={[{ value: "none", label: "None" }, { value: "x", label: "↔" , title: "Mirror" }, { value: "y", label: "↕", title: "Upside down" }, { value: "xy", label: "Both" }]}
        />
        {item.scatter && (
          <button
            type="button"
            onClick={() => update({ seed: ((l.seed ?? 0) % 9999) + 1 })}
            className="min-h-9 rounded-md border border-line px-2 text-xs text-silver hover:border-cloud"
          >
            ⟳ Shuffle
          </button>
        )}
      </div>
      <PlaceButtons l={l} update={update} size={size} />
    </div>
  );
}

/** Quick placement: whole design, top, bottom, left or right half. */
function PlaceButtons({ l, update, size: { W, H } }: { l: ArtLayer; update: InspectorProps["update"]; size: { W: number; H: number } }) {
  const opts = [
    { value: "full", label: "Whole" },
    { value: "top", label: "Top" },
    { value: "bottom", label: "Bottom" },
    { value: "left", label: "Left" },
    { value: "right", label: "Right" },
  ] as const;
  return (
    <div className="text-xs text-muted">
      <span>Place</span>
      <div className="mt-1 flex flex-wrap gap-1">
        {opts.map((o) => (
          <button
            key={o.value}
            onClick={() => update(placeBox(o.value, W, H, l.art))}
            className="min-h-9 rounded-md border border-line px-2 text-xs text-silver hover:border-cloud"
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
