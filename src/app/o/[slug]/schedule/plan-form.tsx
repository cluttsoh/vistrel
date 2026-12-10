"use client";

import { useState } from "react";
import { Button, Field, Select } from "@/components/ui";
import { savePlan } from "./actions";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface PlanDraft {
  id?: string;
  name: string;
  playlistId: string;
  mode: "weekly" | "dates";
  days: number[];
  allDay: boolean;
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
  takeover: boolean;
}

interface Props {
  slug: string;
  draft: PlanDraft;
  playlists: { id: string; name: string }[];
  targets: { value: string; label: string }[];
  defaultTargets: string[];
  returnScreen: string;
  returnDay: string;
}

export function PlanForm({ slug, draft, playlists, targets, defaultTargets, returnScreen, returnDay }: Props) {
  const [mode, setMode] = useState(draft.mode);
  const [allDay, setAllDay] = useState(draft.allDay);
  const editing = Boolean(draft.id);

  return (
    <form action={savePlan} className="space-y-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="return_screen" value={returnScreen} />
      <input type="hidden" name="return_day" value={returnDay} />
      {draft.id && <input type="hidden" name="id" value={draft.id} />}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" name="name" defaultValue={draft.name} placeholder="Sunday directions, Christmas Eve…" />
        <Select label="Show this playlist" name="playlist_id" defaultValue={draft.playlistId} required>
          <option value="">Pick a playlist</option>
          {playlists.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-silver">How often</legend>
        <div className="inline-flex rounded-lg border border-line p-1">
          {(["weekly", "dates"] as const).map((m) => (
            <label
              key={m}
              className={`cursor-pointer rounded-md px-3 py-2 text-sm font-medium ${mode === m ? "bg-cloud text-white" : "text-muted"}`}
            >
              <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
              {m === "weekly" ? "Every week" : "Specific dates"}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-silver">
          {mode === "weekly" ? "On these days" : "Only on these days (optional)"}
        </legend>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((d, i) => (
            <label key={d} className="cursor-pointer">
              <input type="checkbox" name="days" value={i} defaultChecked={draft.days.includes(i)} className="peer sr-only" />
              <span className="inline-flex h-11 w-12 items-center justify-center rounded-lg border border-line text-sm font-medium text-muted peer-checked:border-cloud peer-checked:bg-cloud/20 peer-checked:text-snow peer-focus-visible:ring-2 peer-focus-visible:ring-cloud">
                {d}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
        <label className="flex min-h-11 items-center gap-2 text-sm text-silver">
          <input type="checkbox" name="all_day" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="h-4 w-4" />
          All day
        </label>
        {!allDay && (
          <>
            <Field label="From" type="time" name="start_time" defaultValue={draft.startTime} required />
            <Field label="Until" type="time" name="end_time" defaultValue={draft.endTime} required hint="Earlier than From = runs past midnight" />
          </>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={mode === "weekly" ? "Starting (optional)" : "First day"}
          type="date"
          name="start_date"
          defaultValue={draft.startDate}
          required={mode === "dates"}
        />
        <Field
          label={mode === "weekly" ? "Ending (optional)" : "Last day"}
          type="date"
          name="end_date"
          defaultValue={draft.endDate}
          required={mode === "dates"}
        />
      </div>

      {!editing && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-silver">On these screens</legend>
          <div className="flex flex-wrap gap-2">
            {targets.map((t) => (
              <label key={t.value} className="cursor-pointer">
                <input type="checkbox" name="targets" value={t.value} defaultChecked={defaultTargets.includes(t.value)} className="peer sr-only" />
                <span className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-medium text-muted peer-checked:border-cloud peer-checked:bg-cloud/20 peer-checked:text-snow peer-focus-visible:ring-2 peer-focus-visible:ring-cloud">
                  {t.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <label className="flex items-start gap-2 text-sm text-silver">
        <input type="checkbox" name="takeover" defaultChecked={draft.takeover} className="mt-0.5 h-4 w-4" />
        <span>
          Takes over other plans
          <span className="block text-xs text-muted">For special weeks like Christmas Eve: it plays instead of the regular weekly plans.</span>
        </span>
      </label>

      <Button>{editing ? "Save changes" : "Add to the schedule"}</Button>
    </form>
  );
}
