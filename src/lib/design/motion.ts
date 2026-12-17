/**
 * Gentle movement for a design: a slow zoom or pan on the background photo,
 * drifting colour, falling snow, floating lights, twinkling stars, rising
 * sparkles or sweeping light rays.
 *
 * Everything is a pure function of the loop position u (0..1), and every
 * moving thing completes a whole number of cycles per loop, so the last frame
 * runs straight into the first: the video loops on the panel without a jump.
 * The same code draws the editor preview and every frame of the saved video.
 */
import type { DesignDoc, Motion, MotionEffect } from "./types";

type Ctx = CanvasRenderingContext2D;

export const MOTION_FPS = 30;
export const MOTION_LENGTHS = [8, 10, 15, 20, 30] as const;

export const MOTION_EFFECTS: { key: MotionEffect; label: string; hint: string; photo?: boolean; colour?: boolean }[] = [
  { key: "zoom", label: "Slow zoom", hint: "The background photo slowly moves closer and back.", photo: true },
  { key: "pan", label: "Slow pan", hint: "The background photo glides side to side.", photo: true },
  { key: "drift", label: "Drifting colour", hint: "Soft pools of light wander across the background.", colour: true },
  { key: "snow", label: "Falling snow", hint: "Snowflakes drift down behind your words.", colour: true },
  { key: "lights", label: "Floating lights", hint: "Soft out-of-focus lights float upwards.", colour: true },
  { key: "stars", label: "Twinkling stars", hint: "A sky of stars gently twinkles.", colour: true },
  { key: "sparkles", label: "Rising sparkles", hint: "Warm sparks rise like embers.", colour: true },
  { key: "rays", label: "Sweeping light", hint: "Beams of light sway from above.", colour: true },
];

export const DEFAULT_MOTION_COLOUR: Record<MotionEffect, string> = {
  zoom: "#FFFFFF",
  pan: "#FFFFFF",
  drift: "#FFFFFF",
  snow: "#FFFFFF",
  lights: "#FFD08A",
  stars: "#FFF3DC",
  sparkles: "#FFB347",
  rays: "#FFF4E0",
};

export function isMotionEffect(v: unknown): v is MotionEffect {
  return typeof v === "string" && MOTION_EFFECTS.some((e) => e.key === v);
}

/** A motion setting cleaned up for saving, or undefined for none. */
export function cleanMotion(m: unknown): Motion | undefined {
  if (!m || typeof m !== "object") return undefined;
  const o = m as Partial<Motion>;
  if (!isMotionEffect(o.effect)) return undefined;
  const seconds = (MOTION_LENGTHS as readonly number[]).includes(Number(o.seconds)) ? Number(o.seconds) : 15;
  const amount = Math.min(1, Math.max(0.2, Number(o.amount) || 0.6));
  const color = typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : undefined;
  return { effect: o.effect, seconds, amount, ...(color ? { color } : {}) };
}

/** Longest video background clip that's kept: longer clips play their first 30 seconds. */
export const VIDEO_MAX_SECONDS = 30;

/** Whether the design saves as a looping video: it has movement or a video background. */
export function isMoving(doc: Pick<DesignDoc, "motion" | "photo">): boolean {
  return !!doc.motion || !!doc.photo?.video;
}

/** Seconds in one saved loop. Movement sets it; otherwise the background clip's length. */
export function loopSeconds(doc: Pick<DesignDoc, "motion" | "photo">): number {
  if (doc.motion) return doc.motion.seconds;
  const v = doc.photo?.video?.seconds ?? 0;
  return Math.min(VIDEO_MAX_SECONDS, Math.max(2, Math.round(v * 10) / 10 || 10));
}

/** Loop position 0..1 for a time in seconds. */
export function loopPos(m: Motion, t: number): number {
  const u = (t % m.seconds) / m.seconds;
  return u < 0 ? u + 1 : u;
}

/** Frames in one loop of the saved video. */
export function frameCount(m: Motion): number {
  return Math.round(m.seconds * MOTION_FPS);
}

const TAU = Math.PI * 2;

/** Small fast seeded random numbers, so every frame places things the same way. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where the background photo sits at loop position u: scale about the centre
 * and a sideways shift in pixels. Identity when the motion doesn't move it.
 */
export function photoMove(doc: Pick<DesignDoc, "width" | "height" | "motion">, u: number): { scale: number; dx: number; dy: number } {
  const m = doc.motion;
  if (!m) return { scale: 1, dx: 0, dy: 0 };
  if (m.effect === "zoom") {
    // In and back out again: 0 → 1 → 0 over the loop, eased at both ends.
    const s = 0.5 - 0.5 * Math.cos(TAU * u);
    return { scale: 1 + 0.12 * m.amount * s, dx: 0, dy: 0 };
  }
  if (m.effect === "pan") {
    const scale = 1 + 0.12 * m.amount;
    const room = (doc.width * (scale - 1)) / 2;
    return { scale, dx: Math.sin(TAU * u) * room * 0.95, dy: 0 };
  }
  return { scale: 1, dx: 0, dy: 0 };
}

function rgba(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return `rgba(255,255,255,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

/**
 * Draws the moving things for loop position u, over the background and photo
 * and under every layer, so words always stay on top and readable.
 */
export function drawMotion(ctx: Ctx, doc: DesignDoc, u: number): void {
  const m = doc.motion;
  if (!m || m.effect === "zoom" || m.effect === "pan") return;
  const W = doc.width;
  const H = doc.height;
  const unit = Math.min(W, H) / 1080; // sizes follow the short side
  const area = (W * H) / (1080 * 1920); // counts follow the area
  const colour = m.color ?? DEFAULT_MOTION_COLOUR[m.effect];
  const r = rng(m.effect.length * 7919 + Math.round(W) * 31 + Math.round(H));
  ctx.save();

  switch (m.effect) {
    case "drift": {
      const blobs = 3;
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < blobs; i++) {
        const fx = 1 + (i % 2);
        const fy = 1 + ((i + 1) % 2);
        const ph = r() * TAU;
        const cx = W * (0.5 + 0.38 * Math.sin(TAU * u * fx + ph));
        const cy = H * (0.5 + 0.34 * Math.cos(TAU * u * fy + ph * 1.3));
        const rad = Math.max(W, H) * (0.38 + 0.12 * r());
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, rgba(colour, 0.22 * m.amount));
        g.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }

    case "snow": {
      const n = Math.round((40 + 180 * m.amount) * Math.max(0.5, area));
      ctx.fillStyle = colour;
      for (let i = 0; i < n; i++) {
        const depth = r(); // far flakes are small, faint and slow
        const size = (2.5 + 7 * depth * depth) * unit;
        const laps = 1 + Math.floor(depth * 2.5); // whole falls per loop
        const x0 = r() * W;
        const y0 = r();
        const sway = (10 + 30 * r()) * unit;
        const swayLaps = 1 + Math.floor(r() * 3);
        const ph = r() * TAU;
        const span = H + size * 4;
        const y = ((y0 + laps * u) % 1) * span - size * 2;
        const x = x0 + Math.sin(TAU * swayLaps * u + ph) * sway;
        ctx.globalAlpha = 0.35 + 0.6 * depth;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
      }
      break;
    }

    case "lights": {
      const n = Math.round((8 + 22 * m.amount) * Math.max(0.6, area));
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < n; i++) {
        const rad = (30 + 110 * r()) * unit;
        const x0 = r() * W;
        const y0 = r();
        const span = H + rad * 2;
        const y = (1 - ((y0 + u) % 1)) * span - rad;
        const x = x0 + Math.sin(TAU * u + r() * TAU) * 40 * unit;
        const pulse = 0.55 + 0.45 * Math.sin(TAU * (1 + Math.floor(r() * 2)) * u + r() * TAU);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, rgba(colour, 0.5 * pulse));
        g.addColorStop(0.55, rgba(colour, 0.32 * pulse));
        g.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, TAU);
        ctx.fill();
      }
      break;
    }

    case "stars": {
      const n = Math.round((60 + 220 * m.amount) * Math.max(0.5, area));
      ctx.fillStyle = colour;
      for (let i = 0; i < n; i++) {
        const x = r() * W;
        const y = r() * H;
        const size = (1.2 + 3.2 * r() ** 3) * unit;
        const freq = 1 + Math.floor(r() * 4);
        const ph = r() * TAU;
        const tw = 0.5 + 0.5 * Math.sin(TAU * freq * u + ph);
        ctx.globalAlpha = 0.25 + 0.75 * tw;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
        if (size > 3.2 * unit) {
          // the brightest stars get a soft cross of light
          const len = size * (3 + 4 * tw);
          ctx.globalAlpha = 0.5 * tw;
          ctx.fillRect(x - len, y - size * 0.18, len * 2, size * 0.36);
          ctx.fillRect(x - size * 0.18, y - len, size * 0.36, len * 2);
        }
      }
      break;
    }

    case "sparkles": {
      const n = Math.round((30 + 110 * m.amount) * Math.max(0.5, area));
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < n; i++) {
        const size = (2 + 5 * r()) * unit;
        const laps = 1 + Math.floor(r() * 2);
        const x0 = r() * W;
        const y0 = r();
        const span = H * 0.9 + size * 4;
        const p = (y0 + laps * u) % 1;
        const y = H + size * 2 - p * span;
        const x = x0 + Math.sin(TAU * (laps + 1) * u + r() * TAU) * 24 * unit;
        const flicker = 0.6 + 0.4 * Math.sin(TAU * (3 + Math.floor(r() * 4)) * u + r() * TAU);
        // fade in at the bottom, out near the top
        const life = Math.sin(Math.PI * p);
        const g = ctx.createRadialGradient(x, y, 0, x, y, size * 3);
        g.addColorStop(0, rgba(colour, 0.95 * flicker * life));
        g.addColorStop(0.3, rgba(colour, 0.5 * flicker * life));
        g.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - size * 3, y - size * 3, size * 6, size * 6);
      }
      break;
    }

    case "rays": {
      const n = 7;
      const ox = W / 2;
      const oy = -H * 0.08;
      const reach = Math.hypot(W, H) * 1.1;
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < n; i++) {
        const base = ((i - (n - 1) / 2) / n) * 1.5; // spread across the top
        const sway = Math.sin(TAU * u + i * 0.9) * 0.07 * (0.5 + m.amount);
        const a = Math.PI / 2 + base + sway;
        const width = 0.05 + 0.05 * r();
        const pulse = 0.6 + 0.4 * Math.sin(TAU * u * (1 + (i % 2)) + i);
        const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(a) * reach, oy + Math.sin(a) * reach);
        g.addColorStop(0, rgba(colour, 0.32 * m.amount * pulse));
        g.addColorStop(0.7, rgba(colour, 0.06 * m.amount * pulse));
        g.addColorStop(1, rgba(colour, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(a - width) * reach, oy + Math.sin(a - width) * reach);
        ctx.lineTo(ox + Math.cos(a + width) * reach, oy + Math.sin(a + width) * reach);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
}
