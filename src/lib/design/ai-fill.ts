/**
 * AI graphics, the deterministic half: what the model is shown about each
 * template, and how its answer is poured back into a real template design.
 *
 * The model never draws anything. It picks one of our own templates and writes
 * the words (and countdown dates, QR links) for it; the template still does
 * the layout in the church's brand kit, at the screen's exact size. The result
 * is an ordinary design that opens in the normal editor.
 *
 * Plain TypeScript, no server imports, so it is unit-tested directly.
 */
import { ALL_TEMPLATES } from "./catalog";
import type { Shelf, Template } from "./templates";
import type { Brand, DesignDoc, TextLayer, WidgetLayer } from "./types";

export interface SlotText {
  slot: number;
  text: string;
}

export interface SlotCountdown {
  slot: number;
  label: string;
  /** local wall time, "2026-10-12T17:00" */
  target: string;
  done: string;
}

/** What the model returns. Checked by readAnswer before use. */
export interface AiAnswer {
  templateId: string;
  title: string;
  texts: SlotText[];
  countdowns: SlotCountdown[];
  qr: string;
  note: string;
}

/** The JSON schema the API holds the model's answer to. */
export const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["templateId", "title", "texts", "countdowns", "qr", "note"],
  properties: {
    templateId: { type: "string", description: "id of the chosen template, exactly as listed" },
    title: { type: "string", description: "short name for the design in the library, e.g. 'Fall Festival 2026'" },
    texts: {
      type: "array",
      description: "new words for EVERY text slot of the chosen template; empty string hides that slot",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slot", "text"],
        properties: { slot: { type: "integer" }, text: { type: "string" } },
      },
    },
    countdowns: {
      type: "array",
      description: "one entry per countdown slot of the chosen template (none if it has none)",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slot", "label", "target", "done"],
        properties: {
          slot: { type: "integer" },
          label: { type: "string" },
          target: { type: "string", description: "local date and time, YYYY-MM-DDTHH:MM" },
          done: { type: "string", description: "shown once the moment arrives" },
        },
      },
    },
    qr: { type: "string", description: "web address for the QR code if the template has one and the request gives a link; otherwise empty" },
    note: { type: "string", description: "one short plain sentence telling the staffer what to double-check, or empty" },
  },
} as const;

const role = (l: TextLayer, biggest: number) =>
  l.size >= biggest * 0.8 ? "headline" : l.size >= biggest * 0.4 ? "subhead" : l.uppercase ? "small caps label" : "detail";

/** One template described for the model, slot by slot, at the real size. */
export function describeTemplate(t: Template, doc: DesignDoc, packName?: string): string {
  const texts = doc.layers.filter((l): l is TextLayer => l.kind === "text");
  const biggest = Math.max(1, ...texts.map((l) => l.size));
  const lines = [`## ${t.id}: "${t.name}" (${t.category}${packName ? `, ${packName}` : t.pack && !t.pack.includes(":") ? `, ${t.pack} pack` : ""})`];
  doc.layers.forEach((l, i) => {
    if (l.kind === "text") {
      const longest = Math.max(...l.text.split("\n").map((s) => s.length));
      lines.push(`- text slot ${i} [${role(l, biggest)}, ${l.text.split("\n").length} line(s), longest ${longest} chars]: ${JSON.stringify(l.text)}`);
    } else if (l.kind === "widget" && l.widget === "countdown") {
      lines.push(`- countdown slot ${i}: label ${JSON.stringify(l.label)}, counts to ${l.target ?? "?"}`);
    } else if (l.kind === "widget") {
      lines.push(`- live ${l.widget} (kept as is)`);
    } else if (l.kind === "qr") {
      lines.push(`- QR code: ${JSON.stringify(l.value)}`);
    } else if (l.kind === "arrow") {
      lines.push(`- direction arrow (kept as is)`);
    }
  });
  return lines.join("\n");
}

export function templatesFor(shelf: Shelf): Template[] {
  return ALL_TEMPLATES.filter((t) => t.shelves.includes(shelf));
}

/** Throws away anything malformed so a bad answer can never break a design. */
export function readAnswer(raw: unknown, allowed: Set<string>): AiAnswer | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.templateId !== "string" || !allowed.has(r.templateId)) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const arr = (v: unknown) => (Array.isArray(v) ? v.slice(0, 60) : []);
  return {
    templateId: r.templateId,
    title: str(r.title, 120).trim(),
    texts: arr(r.texts)
      .filter((x): x is { slot: number; text: unknown } => !!x && Number.isInteger((x as SlotText).slot))
      .map((x) => ({ slot: x.slot, text: str(x.text, 400) })),
    countdowns: arr(r.countdowns)
      .filter((x): x is SlotCountdown => !!x && Number.isInteger((x as SlotCountdown).slot))
      .map((x) => ({ slot: x.slot, label: str(x.label, 80), target: str(x.target, 16), done: str(x.done, 80) })),
    qr: str(r.qr, 500).trim(),
    note: str(r.note, 300).trim(),
  };
}

const longestLine = (s: string) => Math.max(1, ...s.split("\n").map((x) => x.trim().length));
const lineCount = (s: string) => Math.max(1, s.split("\n").length);

/**
 * Shrinks a text block whose new words are longer than the template's, so it
 * stays inside the space the layout gave it. Same font, so character counts
 * are a fair stand-in for width; extra lines also cost height.
 */
export function fitSize(original: string, next: string, size: number): number {
  const wide = longestLine(original) / longestLine(next);
  const tall = lineCount(original) / lineCount(next);
  const k = Math.min(1, wide, tall);
  return Math.round(size * Math.max(0.45, k) * 100) / 100;
}

const WALL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function safeUrl(v: string): string | null {
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Pours the model's words into the template design, in place. */
export function applyAnswer(doc: DesignDoc, a: AiAnswer): DesignDoc {
  const texts = new Map(a.texts.map((t) => [t.slot, t.text]));
  const counts = new Map(a.countdowns.map((c) => [c.slot, c]));
  const url = safeUrl(a.qr);
  doc.layers.forEach((l, i) => {
    if (l.kind === "text" && texts.has(i)) {
      const next = texts.get(i)!.replace(/\r/g, "").trim();
      if (!next) {
        l.hidden = true;
        return;
      }
      l.size = fitSize(l.text, next, l.size);
      l.h = l.size;
      l.text = next;
    } else if (l.kind === "widget" && l.widget === "countdown" && counts.has(i)) {
      const c = counts.get(i)!;
      const w = l as WidgetLayer;
      w.label = c.label;
      if (WALL_TIME.test(c.target)) w.target = c.target;
      if (c.done) w.done = c.done;
    } else if (l.kind === "qr" && url) {
      l.value = url;
    }
  });
  return doc;
}

/** The fixed instructions. Kept free of anything per-request so it caches. */
export function systemPrompt(brand: Brand, kind: string): string {
  return [
    `You write the words for digital LED poster screens in the lobby of a ${kind === "church" ? "church" : kind}: "${brand.name}".`,
    `A staff member describes what they need in a sentence. Pick the ONE template below whose layout and mood fit best, then write new words for it.`,
    ``,
    `Rules:`,
    `- Return words for every text slot of the template you pick. Replace all sample wording (names, dates, times, places) with the request's details. Use an empty string to hide a slot that has nothing to say; never leave unrelated sample text behind.`,
    `- These are read from across a room in seconds: headlines of 1 to 4 words, details short. Keep each slot to the same number of lines as the sample and aim for about its "longest" character count (a little over is fine; longer text is shrunk to fit); use \\n for line breaks like the sample.`,
    `- Keep the church name and tagline slots as they are unless the request says otherwise.`,
    `- Write dates and times plainly, e.g. "Sunday, Oct 12 · 5:00 pm". Never invent facts the request doesn't give (prices, rooms, speakers); leave those slots empty or general instead.`,
    `- Countdowns: set target to the event's local start time as YYYY-MM-DDTHH:MM, choosing the next future date. If there is no date, pick a template without a countdown.`,
    `- Warm, welcoming, plain English. No emoji. No hashtags.`,
    `- title: a short library name for the design. note: one short sentence on anything they should check (e.g. a time you assumed), or empty.`,
    `- If the request is not something to put on a church lobby screen, still pick the closest sensible template and keep the words respectful.`,
    ``,
    `Brand: name "${brand.name}", tagline "${brand.tagline}".`,
    ``,
  ].join("\n");
}
