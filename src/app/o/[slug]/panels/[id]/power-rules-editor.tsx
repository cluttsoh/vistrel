"use client";

import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { describeRule, EVERY_DAY, MAX_RULES_PER_SCREEN, RULE_PRESETS, type PowerAction, type PowerRule } from "@/lib/health/rules";
import { savePowerRules } from "../health-actions";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface Props {
  slug: string;
  panelId: string;
  initial: PowerRule[];
  canEdit: boolean;
  otherScreens: number;
  timeZone: string;
}

/** Screen on/off and brightness times for one screen. */
export function PowerRulesEditor({ slug, panelId, initial, canEdit, otherScreens, timeZone }: Props) {
  const [rules, setRules] = useState<PowerRule[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const change = (next: PowerRule[]) => {
    setRules(next);
    setDirty(true);
    setMessage(null);
  };
  const update = (i: number, patch: Partial<PowerRule>) => change(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function save(allScreens: boolean) {
    if (allScreens && !window.confirm(`Give all ${otherScreens + 1} screens these times? Their own times are replaced.`)) return;
    start(async () => {
      const res = await savePowerRules({ slug, panelId, rules, allScreens });
      if (res.error) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "info", text: res.notice ?? "Saved." });
        setDirty(false);
      }
    });
  }

  if (!canEdit) {
    return rules.length === 0 ? (
      <p className="text-sm text-muted">No times set: the screen stays on all the time.</p>
    ) : (
      <ul className="space-y-1 text-sm">
        {rules.map((r, i) => <li key={i}>{describeRule(r)}</li>)}
      </ul>
    );
  }

  return (
    <div className="space-y-4">
      {rules.length === 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted">No times set: the screen stays on all the time. Start from one of these, or add your own.</p>
          <div className="flex flex-wrap gap-2">
            {RULE_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => change(p.rules.map((r) => ({ ...r, weekdays: [...r.weekdays] })))}
                className="rounded-full border border-line px-3 py-1.5 text-xs text-silver hover:border-cloud hover:text-snow"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <ul className="space-y-3">
        {rules.map((r, i) => (
          <li key={i} className="rounded-xl border border-line bg-midnight p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="time"
                value={r.time}
                onChange={(e) => update(i, { time: e.target.value })}
                aria-label="Time"
                className="min-h-10 rounded-lg border border-line bg-midnight-2 px-2 text-sm text-snow focus:border-cloud focus:outline-none"
              />
              <select
                value={r.action}
                onChange={(e) => {
                  const action = e.target.value as PowerAction;
                  update(i, { action, percent: action === "brightness" ? (r.percent ?? 60) : null });
                }}
                aria-label="What happens"
                className="min-h-10 rounded-lg border border-line bg-midnight-2 px-2 text-sm text-snow focus:border-cloud focus:outline-none"
              >
                <option value="on">Screen on</option>
                <option value="off">Screen off</option>
                <option value="brightness">Brightness</option>
              </select>
              {r.action === "brightness" && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={5}
                    value={r.percent ?? 60}
                    onChange={(e) => update(i, { percent: Number(e.target.value) })}
                    aria-label="Brightness"
                  />
                  <span className="w-10 tabular-nums text-silver">{r.percent ?? 60}%</span>
                </label>
              )}
              <button
                type="button"
                onClick={() => change(rules.filter((_, j) => j !== i))}
                className="ml-auto min-h-10 px-2 text-xs text-red-300 hover:text-red-200"
              >
                Remove
              </button>
            </div>
            <div className="mt-2 flex gap-1" role="group" aria-label="Days">
              {DAYS.map((d, day) => {
                const on = r.weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    title={DAY_NAMES[day]}
                    onClick={() => update(i, { weekdays: on ? r.weekdays.filter((x) => x !== day) : [...r.weekdays, day].sort() })}
                    className={`h-9 w-9 rounded-full text-xs font-semibold ${on ? "bg-cloud text-white" : "border border-line text-muted hover:text-snow"}`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        {rules.length < MAX_RULES_PER_SCREEN && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => change([...rules, { action: "off", percent: null, weekdays: [...EVERY_DAY], time: "22:00" }])}
          >
            + Add a time
          </Button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {otherScreens > 0 && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(true)}>
              Use on every screen
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={pending || !dirty} onClick={() => save(false)}>
            {pending ? "Saving…" : "Save times"}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted">
        Times are in {timeZone.replace(/_/g, " ")}. They&apos;re stored on the screen itself, so they keep working if the internet drops.
        Screen off turns the picture black while the player stays connected, and an emergency message turns it back on.
      </p>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
