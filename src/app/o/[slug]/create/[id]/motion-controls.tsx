"use client";

import { DEFAULT_MOTION_COLOUR, MOTION_EFFECTS, MOTION_LENGTHS } from "@/lib/design/motion";
import type { Motion, MotionEffect } from "@/lib/design/types";

/**
 * "Movement" in the Background panel: pick an effect, how long it loops, how
 * much it moves and its colour. With movement on, Save makes a looping video.
 */
export function MotionControls({
  motion,
  hasPhoto,
  playing,
  swatches,
  onChange,
  onTogglePlay,
  ColorField,
  Range,
}: {
  motion: Motion | undefined;
  hasPhoto: boolean;
  playing: boolean;
  swatches: string[];
  onChange: (m: Motion | undefined, mergeKey?: string) => void;
  onTogglePlay: () => void;
  ColorField: (p: { label: string; value: string; swatches: string[]; onChange: (c: string) => void }) => React.ReactNode;
  Range: (p: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; format?: (v: number) => string }) => React.ReactNode;
}) {
  const pick = (effect: MotionEffect | null) => {
    if (!effect) return onChange(undefined);
    onChange({ effect, seconds: motion?.seconds ?? 15, amount: motion?.amount ?? 0.6, color: DEFAULT_MOTION_COLOUR[effect] });
  };
  const info = motion ? MOTION_EFFECTS.find((e) => e.key === motion.effect) : null;
  const chip = (active: boolean) =>
    `min-h-9 rounded-md border px-2 text-xs ${active ? "border-cloud bg-cloud/20 text-snow" : "border-line text-silver hover:border-cloud"} disabled:cursor-not-allowed disabled:opacity-40`;

  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-silver">Movement</p>
        {motion && (
          <button onClick={onTogglePlay} className="min-h-8 rounded-full border border-line px-2.5 text-[11px] text-silver hover:border-cloud">
            {playing ? "❚❚ Pause preview" : "▶ Play preview"}
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button aria-pressed={!motion} onClick={() => pick(null)} className={chip(!motion)}>Still</button>
        {MOTION_EFFECTS.map((e) => (
          <button
            key={e.key}
            aria-pressed={motion?.effect === e.key}
            onClick={() => pick(e.key)}
            disabled={e.photo && !hasPhoto}
            title={e.photo && !hasPhoto ? "Choose a photo behind everything first" : e.hint}
            className={chip(motion?.effect === e.key)}
          >
            {e.label}
          </button>
        ))}
      </div>
      {!hasPhoto && <p className="text-[11px] text-muted">Slow zoom and pan need a photo behind everything.</p>}
      {motion && info && (
        <>
          <p className="text-xs text-muted">{info.hint}</p>
          <div className="text-xs text-muted">
            <span>Length (it loops smoothly)</span>
            <div className="mt-1 flex flex-wrap gap-1">
              {MOTION_LENGTHS.map((s) => (
                <button key={s} aria-pressed={motion.seconds === s} onClick={() => onChange({ ...motion, seconds: s })} className={chip(motion.seconds === s)}>
                  {s} s
                </button>
              ))}
            </div>
          </div>
          <Range
            label={motion.effect === "zoom" || motion.effect === "pan" ? "How far it moves" : "How much"}
            min={0.2}
            max={1}
            step={0.05}
            value={motion.amount}
            onChange={(v) => onChange({ ...motion, amount: v }, "motion-amount")}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          {info.colour && (
            <ColorField label="Colour" value={motion.color ?? DEFAULT_MOTION_COLOUR[motion.effect]} swatches={swatches} onChange={(c) => onChange({ ...motion, color: c })} />
          )}
          <p className="rounded-lg bg-cloud/10 p-2.5 text-[11px] leading-relaxed text-silver">
            Saves as a {motion.seconds}-second looping video. It plays for {motion.seconds} seconds each time it comes up in a playlist.
          </p>
        </>
      )}
    </div>
  );
}
