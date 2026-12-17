"use client";

import { useEffect, useMemo, useState } from "react";
import {
  activeRule,
  formatClock,
  localMoment,
  rotationIndex,
  type ScheduleRule,
} from "@/lib/schedule/resolve";
import { slidesForSlot, type WallSlot } from "@/lib/schedule/walls";

export interface SimulatorSlide {
  url: string;
  kind: "image" | "video";
  durationSeconds: number;
  transition: "cut" | "fade";
  designId?: string;
  designPart?: number;
}

export interface SimulatorPlaylist {
  id: string;
  name: string;
  slides: SimulatorSlide[];
}

interface Props {
  widthPx: number;
  heightPx: number;
  timeZone: string;
  /** Either a full plan for the screen... */
  rules?: ScheduleRule[];
  playlists?: Record<string, SimulatorPlaylist>;
  /** ...or one playlist on loop (playlist editor preview). */
  playlist?: SimulatorPlaylist;
  /** ISO instant to start the preview from. Omit for "now". */
  startAt?: string;
  /** Where this screen sits in walls of screens side by side. */
  slots?: WallSlot[];
  /** Preview URLs of every slice of multi-screen designs, by design id. */
  designParts?: Record<string, string[]>;
  /** An emergency message covering everything (the screen's own slice of it). */
  takeover?: { url: string; label: string; offsetPx: number; canvasWidthPx: number } | null;
  /** Show the caption under the screen. */
  caption?: boolean;
  /** "stage": matte black hardware casing for the lobby stage on Home. */
  look?: "default" | "stage";
  /** The screen isn't answering: mark it (it keeps its last picture). */
  off?: boolean;
  className?: string;
}

const NO_SLOTS: WallSlot[] = [];
const NO_PARTS: Record<string, string[]> = {};
const NO_PLAYLISTS: Record<string, SimulatorPlaylist> = {};
const NO_RULES: ScheduleRule[] = [];

/** Swaps each multi-screen design slide for this screen's own slice. */
function forScreen(list: SimulatorPlaylist, slots: WallSlot[], parts: Record<string, string[]>): SimulatorPlaylist {
  if (slots.length === 0 || !list.slides.some((s) => s.designId)) return list;
  const slides = slidesForSlot(
    list.slides,
    slots,
    (s) => {
      const n = s.designId ? (parts[s.designId]?.length ?? 0) : 0;
      return s.designId && s.designPart != null && n > 1 ? { designId: s.designId, part: s.designPart, parts: n } : null;
    },
    (s, designId, part) => {
      const url = parts[designId]?.[part];
      return url ? { ...s, url, kind: "image" as const } : null;
    },
  );
  return { ...list, slides };
}

/**
 * A software stand-in for an LED poster: shows exactly what the screen plays
 * at a moment, using the same schedule engine as the publish worker. The
 * rotation is anchored to local midnight, so every open preview stays in step.
 */
export function PanelSimulator({
  widthPx,
  heightPx,
  timeZone,
  rules = NO_RULES,
  playlists: rawPlaylists = NO_PLAYLISTS,
  playlist,
  startAt,
  slots = NO_SLOTS,
  designParts = NO_PARTS,
  takeover,
  caption = true,
  look = "default",
  off = false,
  className = "",
}: Props) {
  // null until mounted: time-based output must not be rendered on the server.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const started = Date.now();
    const base = startAt ? new Date(startAt).getTime() : started;
    const tick = () => setNow(new Date(base + (Date.now() - started)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [startAt]);

  // Each screen of a wall plays its own slice of designs made for the wall.
  const playlists = useMemo(() => {
    const out: Record<string, SimulatorPlaylist> = {};
    for (const [id, list] of Object.entries(rawPlaylists)) out[id] = forScreen(list, slots, designParts);
    return out;
  }, [rawPlaylists, slots, designParts]);

  const state = useMemo(() => {
    if (!now) return null;
    const moment = localMoment(now, timeZone);
    const seconds = moment.minutes * 60 + now.getUTCSeconds();
    const rule = playlist ? null : activeRule(rules, moment);
    const list = playlist ?? (rule ? playlists[rule.playlistId] : undefined);
    const slides = list?.slides ?? [];
    const { index, remaining } = rotationIndex(slides, seconds);
    return { moment, rule, list, slides, index, remaining };
  }, [now, timeZone, rules, playlists, playlist]);

  const [shown, setShown] = useState<{ key: string; prev: string | null }>({ key: "", prev: null });
  const currentKey = state && state.index >= 0 ? `${state.list?.id}:${state.index}` : "";
  if (currentKey !== shown.key) setShown({ key: currentKey, prev: shown.key || null });

  const slideFor = (key: string | null) => {
    if (!key || !state) return null;
    const [listId, i] = key.split(":");
    const list = playlist?.id === listId ? playlist : playlists[listId];
    return list?.slides[Number(i)] ?? null;
  };
  const current = slideFor(shown.key);
  const previous = current?.transition === "fade" ? slideFor(shown.prev) : null;

  return (
    <figure className={className}>
      <div
        className={`relative mx-auto overflow-hidden bg-[#050505] ${
          look === "stage"
            ? "rounded-[3px] shadow-[0_14px_26px_-8px_rgba(30,18,8,0.55),0_0_0_1px_rgba(0,0,0,0.6)]"
            : "rounded-xl shadow-[0_20px_40px_-20px_rgba(0,0,0,0.6)]"
        } ${takeover ? "ring-2 ring-red-500" : look === "stage" ? "" : "ring-1 ring-black/10"}`}
        style={{ aspectRatio: `${widthPx} / ${heightPx}` }}
      >
        {previous && (
          <Slide key={`prev-${shown.prev}`} slide={previous} />
        )}
        {current && (
          <Slide
            key={`cur-${shown.key}`}
            slide={current}
            className={current.transition === "fade" ? "animate-[sim-fade_700ms_ease-out]" : ""}
          />
        )}
        {takeover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={takeover.url}
            alt={takeover.label}
            className="absolute inset-y-0 h-full max-w-none"
            style={{
              width: `${(takeover.canvasWidthPx / widthPx) * 100}%`,
              left: `${(-takeover.offsetPx / widthPx) * 100}%`,
            }}
          />
        )}
        {state && !current && !takeover && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-white/50">
            {state.list ? "This playlist is empty" : "Nothing planned. Set a default playlist so this screen is never blank."}
          </div>
        )}
        {off && (
          <span className="absolute inset-x-0 top-2 mx-auto w-max rounded-full bg-[#C2361B] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
            Offline
          </span>
        )}
        {/* LED pixel texture, so the preview reads as a panel rather than a photo. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.12] mix-blend-multiply"
          style={{ backgroundImage: "radial-gradient(circle, transparent 45%, #000 46%)", backgroundSize: "3px 3px" }}
        />
      </div>
      {caption && (
        <figcaption className="mt-2 min-h-10 text-xs text-muted">
          {takeover ? (
            <span className="font-semibold text-red-300">Emergency message: {takeover.label}</span>
          ) : state ? (
            <>
              <span className="font-medium text-silver">
                {state.list ? state.list.name : "Nothing planned"}
              </span>
              {state.slides.length > 0 && (
                <> · slide {state.index + 1} of {state.slides.length} · next in {Math.ceil(state.remaining)}s</>
              )}
              <br />
              {startAt ? "Preview at " : "Now, "}
              {state.moment.date} {formatClock(state.moment.minutes)}
              {state.rule && state.rule.kind !== "default" && state.rule.name ? ` · ${state.rule.name}` : ""}
            </>
          ) : (
            "Loading preview…"
          )}
        </figcaption>
      )}
    </figure>
  );
}

function Slide({ slide, className }: { slide: SimulatorSlide; className?: string }) {
  if (slide.kind === "video") {
    return (
      <video
        src={slide.url}
        className={`absolute inset-0 h-full w-full object-cover ${className}`}
        autoPlay
        muted
        loop
        playsInline
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={slide.url} alt="" className={`absolute inset-0 h-full w-full object-cover ${className}`} />;
}
