"use client";

import { useEffect, useRef } from "react";
import { renderDoc } from "@/lib/design/render";
import type { Brand, DesignDoc } from "@/lib/design/types";
import { grainTile, type Picture } from "./assets";

interface Props {
  doc: DesignDoc;
  brand: Brand;
  images: Map<string, Picture>;
  /** CSS width of the preview in px; the canvas is drawn sharp for the screen's pixel ratio */
  width: number;
  ready: boolean;
  className?: string;
  label?: string;
}

/** A small, sharp, read-only drawing of a design (gallery cards, brand preview). */
export function DesignPreview({ doc, brand, images, width, ready, className = "", label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = Math.round((width * doc.height) / doc.width);

  useEffect(() => {
    const c = ref.current;
    if (!c || !ready) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    renderDoc(ctx, doc, { images, brand, noise: grainTile() }, { scale: (width * dpr) / doc.width });
  }, [doc, brand, images, width, height, ready]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label ?? "Design preview"}
      style={{ width, height }}
      className={`block bg-black ${ready ? "" : "animate-pulse"} ${className}`}
    />
  );
}
