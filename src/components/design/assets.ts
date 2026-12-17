"use client";

// Self-hosted fonts for the design canvas (no request to Google at runtime).
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource-variable/playfair-display/wght.css";
import "@fontsource-variable/playfair-display/wght-italic.css";
import "@fontsource-variable/montserrat/index.css";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "@fontsource-variable/archivo/index.css";
import "@fontsource-variable/caveat/index.css";
import "@fontsource/bebas-neue/index.css";

import { useEffect, useState } from "react";
import { FONTS, customFamily, registerCustomFont, type CustomFontKey } from "@/lib/design/types";

let fontsReady: Promise<void> | null = null;

/** Loads every design font once, so canvases measure text with the real faces. */
export function loadDesignFonts(): Promise<void> {
  if (!fontsReady) {
    const jobs: Promise<unknown>[] = [];
    for (const f of Object.values(FONTS)) {
      for (const w of [400, 500, 600, 700, 800, 900]) {
        jobs.push(document.fonts.load(`${w} 40px "${f.family}"`).catch(() => null));
        if (f.italic) jobs.push(document.fonts.load(`italic ${w} 40px "${f.family}"`).catch(() => null));
      }
    }
    fontsReady = Promise.all(jobs).then(() => undefined);
  }
  return fontsReady;
}

export function useFontsReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    loadDesignFonts().then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

export type Picture = HTMLImageElement;

const imageCache = new Map<string, Promise<Picture | null>>();

function loadImage(url: string): Promise<Picture | null> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      // Signed storage URLs allow cross-origin reads, which keeps the canvas exportable.
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

/**
 * Decoded pictures keyed by storage path. Pass every path → signed URL the
 * designs on the page may draw; the map fills in as pictures arrive.
 */
export function usePictures(urls: Record<string, string>): Map<string, Picture> {
  const [images, setImages] = useState<Map<string, Picture>>(() => new Map());
  const key = JSON.stringify(Object.entries(urls).sort(([a], [b]) => a.localeCompare(b)));
  useEffect(() => {
    let live = true;
    for (const [path, url] of JSON.parse(key) as [string, string][]) {
      loadImage(url).then((img) => {
        if (!live || !img) return;
        setImages((prev) => {
          if (prev.get(path) === img) return prev;
          const next = new Map(prev);
          next.set(path, img);
          return next;
        });
      });
    }
    return () => {
      live = false;
    };
  }, [key]);
  return images;
}

let noiseTile: HTMLCanvasElement | null = null;

/** A small tile of film grain, generated once. */
export function grainTile(): HTMLCanvasElement {
  if (!noiseTile) {
    const c = document.createElement("canvas");
    c.width = c.height = 192;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(c.width, c.height);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = 96 + ((seed / 2147483647) * 64) | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    noiseTile = c;
  }
  return noiseTile;
}

/** Waits for every picture a design needs (used right before saving). */
export async function loadPictures(urls: Record<string, string>): Promise<Map<string, Picture>> {
  const out = new Map<string, Picture>();
  await Promise.all(
    Object.entries(urls).map(async ([path, url]) => {
      const img = await loadImage(url);
      if (img) out.set(path, img);
    }),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Fonts a church uploaded
// ---------------------------------------------------------------------------
const customFonts = new Map<string, Promise<boolean>>();

/** Loads one uploaded font under its design family name. Resolves false if the file won't load. */
export function loadCustomFont(key: CustomFontKey, url: string): Promise<boolean> {
  let p = customFonts.get(key);
  if (!p) {
    p = new FontFace(customFamily(key), `url(${JSON.stringify(url)})`, { display: "block" })
      .load()
      .then((face) => {
        document.fonts.add(face);
        return true;
      })
      .catch(() => false);
    customFonts.set(key, p);
  }
  return p;
}

/** Loads the church's own fonts and names them for menus; true once they're ready. */
export function useCustomFonts(fonts: { key: CustomFontKey; label: string; url: string }[]): boolean {
  const [ready, setReady] = useState(fonts.length === 0);
  const key = fonts.map((f) => f.key).join("|");
  useEffect(() => {
    let live = true;
    for (const f of fonts) registerCustomFont(f.key, f.label);
    Promise.all(fonts.map((f) => loadCustomFont(f.key, f.url))).then(() => live && setReady(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return ready;
}
