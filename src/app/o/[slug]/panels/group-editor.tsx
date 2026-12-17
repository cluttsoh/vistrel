"use client";

import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { SizeGuideButton } from "@/components/size-guide";
import { px } from "@/lib/content/wall-sizes";
import { saveGroup } from "./actions";

export interface PickScreen {
  id: string;
  name: string;
  widthPx: number;
  heightPx: number;
  /** The group it hangs in now, if any. */
  groupId: string | null;
}

interface Props {
  slug: string;
  screens: PickScreen[];
  group?: { id: string; name: string; wiring: "separate" | "chained"; panelIds: string[] };
  onDone?: () => void;
}

/** Name a group, pick its screens left to right, and say how they are wired. */
export function GroupEditor({ slug, screens, group, onDone }: Props) {
  const [name, setName] = useState(group?.name ?? "");
  const [picked, setPicked] = useState<string[]>(group?.panelIds ?? []);
  const [wiring, setWiring] = useState<"separate" | "chained">(group?.wiring ?? "separate");
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const byId = new Map(screens.map((s) => [s.id, s]));
  const height = picked.length ? byId.get(picked[0])?.heightPx : undefined;
  const available = screens.filter(
    (s) => !picked.includes(s.id) && (!s.groupId || s.groupId === group?.id) && (height === undefined || s.heightPx === height),
  );
  const totalW = picked.reduce((sum, id) => sum + (byId.get(id)?.widthPx ?? 0), 0);
  // Free screens left out only because they are a different height.
  const wrongHeight = height === undefined ? [] : screens.filter(
    (s) => !picked.includes(s.id) && (!s.groupId || s.groupId === group?.id) && s.heightPx !== height,
  );

  const move = (i: number, d: -1 | 1) =>
    setPicked((p) => {
      const n = [...p];
      const j = i + d;
      if (j < 0 || j >= n.length) return p;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  function submit() {
    setMessage(null);
    start(async () => {
      const res = await saveGroup({ slug, id: group?.id ?? null, name, panelIds: picked, wiring });
      if (res.error) setMessage({ tone: "error", text: res.error });
      else {
        setMessage(res.notice ? { tone: "info", text: res.notice } : null);
        if (!group) {
          setName("");
          setPicked([]);
          setWiring("separate");
        }
        if (!res.notice) onDone?.();
      }
    });
  }

  return (
    <div className="space-y-4">
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-silver">Group name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="Lobby wall"
          className="min-h-11 w-full max-w-md rounded-lg border border-line bg-midnight px-3 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
        />
      </label>

      <div>
        <p className="mb-1 text-sm font-medium text-silver">Screens, left to right as you face them</p>
        {picked.length === 0 && <p className="text-xs text-muted">Add the leftmost screen first.</p>}
        <ol className="space-y-1">
          {picked.map((id, i) => {
            const s = byId.get(id);
            return (
              <li key={id} className="flex items-center gap-2 rounded-lg border border-line bg-midnight px-3 py-1.5 text-sm">
                <span className="w-5 text-xs text-muted">{i + 1}</span>
                <span className="flex-1 font-medium">{s?.name ?? "Screen"}</span>
                <span className="text-xs text-muted">{s ? `${s.widthPx}×${s.heightPx}` : ""}</span>
                <button type="button" aria-label="Move left" onClick={() => move(i, -1)} disabled={i === 0} className="min-h-9 px-2 text-muted hover:text-snow disabled:opacity-30">←</button>
                <button type="button" aria-label="Move right" onClick={() => move(i, 1)} disabled={i === picked.length - 1} className="min-h-9 px-2 text-muted hover:text-snow disabled:opacity-30">→</button>
                <button type="button" onClick={() => setPicked((p) => p.filter((x) => x !== id))} className="min-h-9 px-2 text-xs text-red-300 hover:text-red-200">Remove</button>
              </li>
            );
          })}
        </ol>
        {available.length > 0 ? (
          <select
            value=""
            onChange={(e) => e.target.value && setPicked((p) => [...p, e.target.value])}
            aria-label="Add a screen"
            className="mt-2 min-h-11 w-full max-w-md rounded-lg border border-line bg-midnight px-3 text-sm text-snow focus:border-cloud focus:outline-none"
          >
            <option value="">{picked.length ? "Add the next screen to the right…" : "Add a screen…"}</option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.widthPx}×{s.heightPx})
              </option>
            ))}
          </select>
        ) : (
          picked.length < 2 && (
            <p className="mt-2 text-xs text-muted">
              No other screens can join: screens side by side must be the same height, and each screen hangs in one group.
            </p>
          )
        )}
        {wrongHeight.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            {wrongHeight.map((s) => s.name).join(", ")} can&apos;t join this row: {wrongHeight.length > 1 ? "they are" : "it is"} a
            different height ({wrongHeight[0].heightPx}px, this row is {height}px). Screens side by side must be the same height to share one picture.
          </p>
        )}
        {picked.length > 1 && height !== undefined && (
          <div className="mt-3 rounded-xl bg-midnight-3 p-3 text-sm">
            <p>
              One picture for this group is <span className="font-bold tabular-nums">{px(totalW, height)} px</span>.
            </p>
            <p className="mt-1 text-xs text-muted">
              {picked.map((id, i) => `Screen ${i + 1}: ${byId.get(id)?.widthPx ?? 0} px wide`).join(" · ")}
            </p>
            <SizeGuideButton
              className="-ml-2 mt-1"
              partWidths={picked.map((id) => byId.get(id)?.widthPx ?? 0)}
              heightPx={height}
              labels={picked.map((id) => byId.get(id)?.name ?? "")}
              name={`size-guide-${picked.length}-screens-${totalW}x${height}`}
            >
              Download a size guide for Canva or Photoshop
            </SizeGuideButton>
          </div>
        )}
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-silver">How are they connected?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["separate", "Each screen has its own player", "Every screen gets its own copy of the plan. A wide design plays its matching slice on each screen."],
              ["chained", "Chained with HDMI", "The first screen's player drives the whole row as one wide picture (set up once by your installer)."],
            ] as const
          ).map(([value, title, body]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${wiring === value ? "border-cloud bg-cloud/10" : "border-line"}`}
            >
              <input type="radio" name="wiring" value={value} checked={wiring === value} onChange={() => setWiring(value)} className="mt-1" />
              <span>
                <span className="block font-semibold">{title}</span>
                <span className="block text-xs text-muted">{body}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="flex gap-2">
        <Button type="button" onClick={submit} disabled={pending || picked.length < 2 || !name.trim()}>
          {pending ? "Saving…" : group ? "Save group" : "Create group"}
        </Button>
        {onDone && group && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

/** A group card's edit toggle. */
export function EditGroupToggle(props: Omit<Props, "onDone">) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-9 text-sm font-medium text-cloud hover:underline">
        Edit
      </button>
    );
  }
  return (
    <div className="mt-4 w-full border-t border-line pt-4">
      <GroupEditor {...props} onDone={() => setOpen(false)} />
    </div>
  );
}
