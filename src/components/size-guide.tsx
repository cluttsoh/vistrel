"use client";

import { useState } from "react";
import { px, seamMargin, sliceOffsets } from "@/lib/content/wall-sizes";

/**
 * Draws a size guide at the exact pixels of one screen or a row of screens:
 * each screen's area numbered, the joins marked, and a band either side of
 * each join to keep words out of. People drop it into Canva or Photoshop as
 * the bottom layer, design on top, then delete it.
 */
export function drawSizeGuide(partWidths: number[], heightPx: number, labels?: string[]): HTMLCanvasElement {
  const W = partWidths.reduce((a, b) => a + b, 0);
  const H = heightPx;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the guide.");
  const offsets = sliceOffsets(partWidths);
  const unit = Math.min(...partWidths, H) / 1080;

  partWidths.forEach((w, i) => {
    const x = offsets[i];
    ctx.fillStyle = i % 2 ? "#E6ECFA" : "#F4F6FA";
    ctx.fillRect(x, 0, w, H);
    // Keep-clear bands at the joins.
    const m = seamMargin(w);
    ctx.fillStyle = "rgba(255, 62, 120, 0.12)";
    if (i > 0) ctx.fillRect(x, 0, m, H);
    if (i < partWidths.length - 1) ctx.fillRect(x + w - m, 0, m, H);

    ctx.fillStyle = "#3B6BFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(110 * unit)}px Montserrat, Inter, Arial, sans-serif`;
    ctx.fillText(partWidths.length > 1 ? `Screen ${i + 1}` : "Screen", x + w / 2, H / 2 - 70 * unit);
    ctx.fillStyle = "#2A3245";
    ctx.font = `500 ${Math.round(54 * unit)}px Inter, Arial, sans-serif`;
    ctx.fillText(`${px(w, H)} px`, x + w / 2, H / 2 + 40 * unit);
    if (labels?.[i]) {
      ctx.fillStyle = "#5B6478";
      ctx.font = `500 ${Math.round(42 * unit)}px Inter, Arial, sans-serif`;
      ctx.fillText(labels[i], x + w / 2, H / 2 + 120 * unit, w * 0.9);
    }
  });

  // Joins.
  ctx.strokeStyle = "#FF3E78";
  ctx.lineWidth = Math.max(3, 6 * unit);
  ctx.setLineDash([28 * unit, 18 * unit]);
  for (const x of offsets.slice(1)) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Header and footer notes.
  ctx.fillStyle = "#0E1424";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const pad = 48 * unit;
  ctx.font = `700 ${Math.round(48 * unit)}px Montserrat, Inter, Arial, sans-serif`;
  ctx.fillText(`Whole picture: ${px(W, H)} px`, pad, pad, partWidths[0] - seamMargin(partWidths[0]) - pad * 1.5);
  ctx.fillStyle = "#5B6478";
  ctx.font = `500 ${Math.round(34 * unit)}px Inter, Arial, sans-serif`;
  const notes = partWidths.length > 1
    ? ["Design on top of this guide, then delete it.", "Keep words and faces out of the pink bands:", "that's where the screens meet.", "Upload the picture in Vistrel Cloud", "and pick this group."]
    : ["Design on top of this guide, then delete it.", "Upload the finished picture in Vistrel Cloud."];
  // Stay inside the first screen so no note crosses a join.
  const room = partWidths[0] - seamMargin(partWidths[0]) - pad * 1.5;
  notes.forEach((n, i) => ctx.fillText(n, pad, pad + 70 * unit + i * 46 * unit, room));
  return c;
}

export function SizeGuideButton({
  partWidths,
  heightPx,
  labels,
  name,
  className = "",
  children,
}: {
  partWidths: number[];
  heightPx: number;
  labels?: string[];
  /** File name without extension. */
  name: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  function download() {
    setBusy(true);
    try {
      const canvas = drawSizeGuide(partWidths, heightPx, labels);
      canvas.toBlob((blob) => {
        setBusy(false);
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${name}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, "image/png");
    } catch {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-cloud hover:underline disabled:opacity-50 ${className}`}
    >
      <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15h12" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {busy ? "Making…" : children ?? "Size guide"}
    </button>
  );
}
