"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { grainTile, loadDesignFonts, useFontsReady } from "@/components/design/assets";
import { DesignPreview } from "@/components/design/design-preview";
import { Button, Notice } from "@/components/ui";
import { md5Of } from "@/lib/content/md5";
import { renderDoc } from "@/lib/design/render";
import { DEFAULT_BRAND, type Brand } from "@/lib/design/types";
import { emergencyDoc, HEADLINE_MAX, MESSAGE_MAX, PRESETS, findPreset, type PresetId } from "@/lib/emergency/presets";
import { neededSizes, type Output } from "@/lib/emergency/targets";
import type { EmergencyImage } from "@/lib/publish/worker";
import { createClient } from "@/lib/supabase/client";
import { endEmergency, startEmergency } from "./actions";

interface ActiveView {
  id: string;
  name: string;
  headline: string;
  message: string;
  startedAt: string;
  endsAt: string | null;
  startedBy: string | null;
  sentTo: string[];
  /** Signed preview URL per picture size. */
  images: Record<string, string>;
}

interface Props {
  slug: string;
  orgId: string;
  orgName: string;
  timeZone: string;
  canEdit: boolean;
  outputs: Output[];
  active: ActiveView | null;
}

const DURATIONS: { value: string; label: string }[] = [
  { value: "", label: "Until I end it (screens stop after 24 hours)" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "60", label: "1 hour" },
  { value: "120", label: "2 hours" },
  { value: "240", label: "4 hours" },
  { value: "480", label: "8 hours" },
];

const NO_IMAGES = new Map();

function clock(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
}

function elapsed(fromIso: string, now: number) {
  const s = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function EmergencyConsole({ slug, orgId, orgName, timeZone, canEdit, outputs, active }: Props) {
  const router = useRouter();
  const fontsReady = useFontsReady();
  const brand: Brand = useMemo(() => ({ ...DEFAULT_BRAND, name: orgName }), [orgName]);

  const [presetId, setPresetId] = useState<PresetId>("weather");
  const [headline, setHeadline] = useState(findPreset("weather").headline);
  const [message, setMessage] = useState(findPreset("weather").message);
  const [all, setAll] = useState(true);
  const [chosen, setChosen] = useState<string[]>(outputs.map((o) => o.playerPanelId));
  const [minutes, setMinutes] = useState("");
  const [step, setStep] = useState<"pick" | "confirm" | "sending">("pick");
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);

  const targets = all ? outputs : outputs.filter((o) => chosen.includes(o.playerPanelId));
  const screenCount = targets.reduce((n, o) => n + o.panelIds.length, 0);
  const totalScreens = outputs.reduce((n, o) => n + o.panelIds.length, 0);
  const previewOut = targets[0] ?? outputs[0];
  const footer = orgName;
  const previewDoc = useMemo(
    () => emergencyDoc(previewOut.widthPx, previewOut.heightPx, { preset: presetId, headline, message, footer }),
    [previewOut, presetId, headline, message, footer],
  );
  const thumbs = useMemo(
    () => PRESETS.filter((p) => p.id !== "custom").map((p) => ({ p, doc: emergencyDoc(1080, 1920, { preset: p.id, headline: p.headline, message: "" }) })),
    [],
  );

  function pick(id: PresetId) {
    const p = findPreset(id);
    setPresetId(id);
    setHeadline(id === "custom" ? "" : p.headline);
    setMessage(p.message);
    setStep("pick");
  }

  async function go() {
    setStep("sending");
    setError(null);
    const uploaded: string[] = [];
    try {
      await loadDesignFonts();
      const supabase = createClient();
      const folder = `${orgId}/emergency/${crypto.randomUUID()}`;
      const images: Record<string, EmergencyImage> = {};
      for (const size of neededSizes(targets)) {
        const doc = emergencyDoc(size.widthPx, size.heightPx, { preset: presetId, headline, message, footer });
        const canvas = document.createElement("canvas");
        canvas.width = size.widthPx;
        canvas.height = size.heightPx;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("This browser can't draw the message.");
        renderDoc(ctx, doc, { images: NO_IMAGES, brand, noise: grainTile() }, { scale: 1 });
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture couldn't be made."))), "image/jpeg", 0.92),
        );
        const path = `${folder}/${size.key}.jpg`;
        const { error: upErr } = await supabase.storage.from("media").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (upErr) throw new Error(upErr.message);
        uploaded.push(path);
        images[size.key] = { path, md5: await md5Of(blob), bytes: blob.size, width: size.widthPx, height: size.heightPx };
      }
      const res = await startEmergency({
        slug,
        preset: presetId,
        headline,
        message,
        allScreens: all,
        players: targets.map((o) => o.playerPanelId),
        minutes: minutes ? Number(minutes) : null,
        images,
      });
      uploaded.length = 0; // the server cleans up on failure
      if (res.error) throw new Error(res.error);
      setChanging(false);
      setStep("pick");
      router.refresh();
    } catch (err) {
      if (uploaded.length) await createClient().storage.from("media").remove(uploaded);
      setError((err as Error).message || "Something went wrong. Please try again.");
      setStep("confirm");
    }
  }

  const live = active && !changing;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-6">
        {active && (
          <div className="rounded-2xl bg-red-700 p-5 text-white shadow-[0_12px_24px_-14px_rgba(179,48,26,0.9)]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-white ring-4 ring-white/25" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">{active.name} is on</p>
                <p className="text-sm text-white/85">
                  Started {clock(active.startedAt, timeZone)}
                  {active.startedBy ? ` by ${active.startedBy}` : ""}
                  {active.endsAt ? ` · ends ${clock(active.endsAt, timeZone)}` : " · until someone ends it"}
                </p>
              </div>
              <span className="font-display text-2xl font-bold tabular-nums">{elapsed(active.startedAt, now)}</span>
            </div>
            <p className="mt-3 text-sm">
              <span className="font-semibold">{active.headline}</span>
              {active.message ? ` · ${active.message}` : ""}
            </p>
            {canEdit && (
              <div className="mt-4 flex flex-wrap gap-2">
                <form action={endEmergency} className="flex-1">
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="id" value={active.id} />
                  <button className="min-h-14 w-full rounded-xl bg-white px-6 text-base font-bold text-red-800 hover:bg-red-50">
                    End emergency and go back to normal
                  </button>
                </form>
                {!changing && (
                  <button
                    type="button"
                    onClick={() => setChanging(true)}
                    className="min-h-14 rounded-xl border border-white/50 px-5 text-sm font-semibold hover:bg-white/10"
                  >
                    Change the message
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {live ? (
          <div>
            <h2 className="mb-3 text-lg font-semibold">
              Showing on {active.sentTo.length === outputs.length ? "every screen" : `${active.sentTo.length} of ${outputs.length}`}
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {outputs
                .filter((o) => active.sentTo.includes(o.playerPanelId))
                .map((o) => (
                  <div key={o.playerPanelId} className="rounded-xl border border-line bg-midnight-2 p-2">
                    {active.images[o.sizeKey] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={active.images[o.sizeKey]} alt="" className="w-full rounded-lg ring-2 ring-red-500" style={{ aspectRatio: `${o.widthPx} / ${o.heightPx}` }} />
                    ) : (
                      <div className="rounded-lg bg-black" style={{ aspectRatio: `${o.widthPx} / ${o.heightPx}` }} />
                    )}
                    <p className="mt-2 truncate text-sm font-medium">{o.label}</p>
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <>
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-widest text-muted">1. What&apos;s happening?</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {thumbs.map(({ p, doc }) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pick(p.id)}
                    aria-pressed={presetId === p.id}
                    className={`flex flex-col items-center gap-2 rounded-2xl border-2 bg-midnight-2 p-3 transition ${presetId === p.id ? "border-snow" : "border-line hover:border-muted"}`}
                  >
                    <DesignPreview doc={doc} brand={brand} images={NO_IMAGES} width={64} ready={fontsReady} className="rounded" label={p.name} />
                    <span className="text-sm font-semibold">{p.name}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => pick("custom")}
                aria-pressed={presetId === "custom"}
                className={`mt-3 min-h-12 w-full rounded-xl border border-dashed text-sm font-semibold ${presetId === "custom" ? "border-snow bg-midnight-3" : "border-line hover:border-muted"}`}
              >
                Write your own message
              </button>
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">2. Screens will say</h2>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-silver">Headline</span>
                <input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value.slice(0, HEADLINE_MAX))}
                  placeholder={findPreset(presetId).headline}
                  className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 font-semibold uppercase text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-silver">What people should do</span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
                  rows={3}
                  placeholder="Short and clear, like “Leave by the nearest exit.”"
                  className="w-full rounded-lg border border-line bg-midnight px-3 py-2 text-snow placeholder:text-muted focus:border-cloud focus:outline-none"
                />
                <span className="mt-1 block text-xs text-muted">
                  {presetId === "lost" ? "Add a short description if it helps, like “Boy, 5, red jacket.” " : ""}
                  {MESSAGE_MAX - message.length} characters left
                </span>
              </label>
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">3. Where and how long</h2>
              {outputs.length > 1 && (
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-midnight-3 p-1 text-sm font-semibold">
                  <button type="button" onClick={() => setAll(true)} className={`min-h-11 rounded-lg ${all ? "bg-snow text-midnight" : "text-muted"}`}>
                    All {totalScreens} screens
                  </button>
                  <button type="button" onClick={() => setAll(false)} className={`min-h-11 rounded-lg ${!all ? "bg-snow text-midnight" : "text-muted"}`}>
                    Choose screens
                  </button>
                </div>
              )}
              {!all && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {outputs.map((o) => (
                    <label key={o.playerPanelId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 text-sm">
                      <input
                        type="checkbox"
                        checked={chosen.includes(o.playerPanelId)}
                        onChange={(e) =>
                          setChosen((c) => (e.target.checked ? [...c, o.playerPanelId] : c.filter((x) => x !== o.playerPanelId)))
                        }
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              )}
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-silver">How long</span>
                <select
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-line bg-midnight px-3 text-snow focus:border-cloud focus:outline-none"
                >
                  {DURATIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {error && <Notice tone="error">{error}</Notice>}
            {!canEdit && (
              <Notice tone="warn">Only editors, admins and owners can send an emergency message. If anyone is in danger, call 911 first.</Notice>
            )}

            {step === "pick" && (
              <button
                type="button"
                disabled={!canEdit || targets.length === 0}
                onClick={() => setStep("confirm")}
                className="min-h-16 w-full rounded-2xl bg-red-700 text-lg font-bold text-white shadow-[0_10px_20px_-10px_rgba(179,48,26,0.8)] hover:bg-red-600 disabled:opacity-40"
              >
                {targets.length === 0 ? "Pick at least one screen" : `Show on ${screenCount === totalScreens && totalScreens > 1 ? `all ${totalScreens} screens` : `${screenCount} screen${screenCount === 1 ? "" : "s"}`}`}
              </button>
            )}
            {step !== "pick" && (
              <div className="rounded-2xl border border-red-500/50 bg-red-500/10 p-4">
                <p className="mb-3 text-center font-semibold">
                  Show “{headline.trim() || findPreset(presetId).headline}” on {screenCount} screen{screenCount === 1 ? "" : "s"} now?
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <Button type="button" variant="secondary" className="min-h-14 text-base" disabled={step === "sending"} onClick={() => setStep("pick")}>
                    Cancel
                  </Button>
                  <button
                    type="button"
                    onClick={go}
                    disabled={step === "sending"}
                    className="min-h-14 rounded-lg bg-red-700 text-base font-bold text-white hover:bg-red-600 disabled:opacity-60"
                  >
                    {step === "sending" ? "Sending…" : "Yes, show it"}
                  </button>
                </div>
              </div>
            )}
            {changing && (
              <Button type="button" variant="ghost" onClick={() => setChanging(false)}>
                Keep the current message
              </Button>
            )}
          </>
        )}
      </div>

      {!live && (
        <aside className="space-y-2 lg:sticky lg:top-4 lg:self-start">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-muted">Preview</h2>
          <div className="rounded-2xl bg-gradient-to-b from-midnight-3 to-midnight p-4">
            <DesignPreview
              doc={previewDoc}
              brand={brand}
              images={NO_IMAGES}
              width={previewOut.widthPx > previewOut.heightPx ? 260 : 200}
              ready={fontsReady}
              className="mx-auto rounded-lg"
              label="Emergency message preview"
            />
          </div>
          <p className="text-xs text-muted">
            {previewOut.label} · {previewOut.widthPx}×{previewOut.heightPx}. Each screen gets the picture at its exact size.
          </p>
        </aside>
      )}
    </div>
  );
}
