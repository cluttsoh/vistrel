"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Notice, Select } from "@/components/ui";
import type { CanvasSize } from "@/lib/design/data";
import { checkAiGraphic, startAiGraphic } from "./ai-actions";

interface Props {
  slug: string;
  sizes: CanvasSize[];
  configured: boolean;
  canCreate: boolean;
  used: number;
  limit: number;
  needsApproval: boolean;
}

const EXAMPLES = [
  "Fall festival announcement, Oct 12, 5pm, kids games and chili cook-off",
  "Welcome to our Christmas Eve candlelight services at 4 and 6 pm",
  "Men's breakfast this Saturday 8am in the fellowship hall",
  "Baptism Sunday is coming up, sign up at the welcome desk",
];

/**
 * "Describe it": a sentence in, a design out. The design is made from one of
 * our templates in the church's brand kit and opens in the normal editor.
 */
export function AiBox({ slug, sizes, configured, canCreate, used, limit, needsApproval }: Props) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState(sizes[0].key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const left = Math.max(0, limit - used);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const watch = (id: string, tries = 0) => {
    timer.current = setTimeout(async () => {
      try {
        const r = await checkAiGraphic({ slug, id });
        if (r.status === "done" && r.designId) {
          router.push(`/o/${slug}/create/${r.designId}?ai=${id}`);
          return;
        }
        if (r.status === "failed") {
          setBusy(false);
          setError(r.error ?? "Something went wrong. Please try again.");
          return;
        }
      } catch {
        // a dropped check; keep watching
      }
      if (tries < 120) watch(id, tries + 1);
      else {
        setBusy(false);
        setError("This one took too long. Please try again.");
      }
    }, 2000);
  };

  const go = async () => {
    setError(null);
    setBusy(true);
    try {
      const r = await startAiGraphic({ slug, prompt, size });
      if (r.error || !r.id) {
        setBusy(false);
        setError(r.error ?? "Something went wrong. Please try again.");
        return;
      }
      watch(r.id);
    } catch {
      setBusy(false);
      setError("That didn't go through. Please try again.");
    }
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-[#14233F] via-midnight-2 to-midnight-2 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-200/80">AI graphics</p>
          <h2 className="mt-1 text-2xl font-semibold">Describe it, and we&apos;ll make it</h2>
          <p className="mt-1 text-sm text-muted">
            Type a sentence about what you need. We pick the best template, write the words and lay it out in your brand colours, sized for your screens. You can change anything before you save.
          </p>
        </div>
        {configured && canCreate && (
          <p className="text-xs text-muted">
            {left} of {limit} left this month
          </p>
        )}
      </div>

      {!configured ? (
        <Notice>AI graphics are almost ready. They switch on once Vistrel finishes setting them up for your account.</Notice>
      ) : !canCreate ? (
        <Notice>Making graphics needs a contributor role or higher.</Notice>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void go();
          }}
        >
          <label className="block text-sm">
            <span className="sr-only">What should the graphic say?</span>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={500}
              rows={3}
              disabled={busy}
              placeholder={`e.g. ${EXAMPLES[0]}`}
              className="w-full rounded-xl border border-line bg-midnight px-4 py-3 text-base text-snow placeholder:text-muted/70 focus:border-cloud focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !busy) void go();
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.slice(1).map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={busy}
                onClick={() => setPrompt(ex)}
                className="min-h-9 rounded-full border border-line px-3 text-xs text-silver hover:border-cloud hover:text-snow"
              >
                {ex}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {sizes.length > 1 && (
              <div className="w-64">
                <Select label="For" value={size} onChange={(e) => setSize(e.target.value)} disabled={busy}>
                  {sizes.map((s) => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
                </Select>
              </div>
            )}
            <Button type="submit" disabled={busy || prompt.trim().length < 4 || left === 0}>
              {busy ? "Making your graphic…" : "Make it"}
            </Button>
            {busy && <p className="text-sm text-muted">This usually takes 15 to 40 seconds.</p>}
          </div>
          {needsApproval && <p className="text-xs text-muted">An editor approves your graphic before it goes on screens.</p>}
          {left === 0 && <Notice tone="warn">Your church has used all {limit} AI graphics for this month. They reset on the 1st.</Notice>}
          {error && <Notice tone="error">{error}</Notice>}
        </form>
      )}
    </section>
  );
}
