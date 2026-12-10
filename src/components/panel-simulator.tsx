"use client";

import { useEffect, useMemo, useState } from "react";
import {
  activeRule,
  formatClock,
  localMoment,
  rotationIndex,
  type ScheduleRule,
} from "@/lib/schedule/resolve";

export interface SimulatorSlide {
  url: string;
  kind: "image" | "video";
  durationSeconds: number;
  transition: "cut" | "fade";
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
  /** Show the caption under the screen. */
  caption?: boolean;
  className?: string;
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
  rules = [],
  playlists = {},
  playlist,
  startAt,
  caption = true,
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
        className="relative mx-auto overflow-hidden rounded-xl bg-black shadow-[0_20px_40px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10"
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
        {state && !current && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-white/50">
            {state.list ? "This playlist is empty" : "Nothing planned. Set a default playlist so this screen is never blank."}
          </div>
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
          {state ? (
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
