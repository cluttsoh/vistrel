/**
 * The shared template library's built-in packs, beyond the first Christmas and
 * Easter packs in templates.ts. Same rules as every template: authored on a
 * 1080×1920 poster, laid out again for the real screen, the church's logo and
 * name drop in, and series/welcome/giving looks take the brand kit's colours.
 *
 * Looks are deliberately varied: light and dark, soft and bright, flowers and
 * confetti as well as candlelight, so a church's lobby feels fresh all year.
 */
import { darken, inkOn, lighten, mix } from "./color";
import { canvas, lin, short, withA, type Template } from "./templates";
import { newId } from "./types";
import { nextEaster, nextWall } from "./widgets";

/** Ash Wednesday: 46 days before Easter, as a wall time string. */
function nextAshWednesday(now: Date, tz: string, time: string): string {
  const easter = nextEaster(now, tz, time);
  const [d, t] = easter.split("T");
  const day = new Date(`${d}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 46);
  return `${day.toISOString().slice(0, 10)}T${t}`;
}

export const SEASON_TEMPLATES: Template[] = [
  // -------------------------------------------------------------------------
  // Advent
  // -------------------------------------------------------------------------
  {
    id: "advent-weeks",
    name: "Advent: four weeks",
    category: "seasonal",
    shelves: ["church"],
    pack: "advent",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const plum = "#3B1F3F";
      c.glow(0.5, 0.18, 0.55, "#F7C9A6", 0.35);
      c.art("sparkles", 0, 0.5, ["#FFE8C8", "#F6C6D8"], 0.45);
      c.eyebrow("The season of Advent", 250, "#F2C2A0");
      c.text("Light is", 320, { size: 150, weight: 500, color: "#FFF1E6", lh: 1.0 });
      c.text("coming", 470, { size: 150, weight: 500, italic: true, color: "#F6C6B2", lh: 1.0 });
      const weeks: [string, string, string][] = [
        ["Week 1", "Hope", "#9B6BB0"],
        ["Week 2", "Peace", "#9B6BB0"],
        ["Week 3", "Joy", "#E79AB8"],
        ["Week 4", "Love", "#9B6BB0"],
      ];
      weeks.forEach(([wk, word, flame], i) => {
        const y = 800 + i * 220;
        c.layers.push({ id: newId(), kind: "shape", name: "Candle", shape: "rect", fill: lin(180, [0, lighten(flame, 0.2)], [1, darken(flame, 0.25)]), radius: c.S(10), x: c.X(200), y: c.Y(y + 20), w: c.S(46), h: c.Y(y + 150) - c.Y(y + 20) });
        c.layers.push({ id: newId(), kind: "glow", name: "Flame", color: "#FFC46B", strength: 0.8, x: c.X(223) - c.S(50), y: c.Y(y) - c.S(50), w: c.S(100), h: c.S(100) });
        c.eyebrow(wk, y + 25, "#D9AFC8", { x: 300, w: 600, align: "left", size: 28 });
        c.text(word, y + 70, { x: 300, w: 600, size: 84, align: "left", weight: 500, color: "#FFF1E6" });
      });
      c.text("Sundays in December · 9:00 & 10:45", 1700, { size: 40, font: "body", weight: 600, color: "#E6CBD8" });
      c.logo(540, 1800, 90, "#F2DDE8");
      return c.doc(lin(180, [0, darken(plum, 0.2)], [0.6, plum], [1, "#160B18"]));
    },
  },
  {
    id: "advent-hope",
    name: "Advent: hope at dawn",
    category: "seasonal",
    shelves: ["church"],
    pack: "advent",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.72, 0.6, "#FFF4E0", 0.9);
      c.art("rays", 0.25, 0.75, ["rgba(255,250,235,0.14)"]);
      c.art("hills", 0.78, 0.22, ["#E7B9A7", "#D49C8C", "#B97F74"], 0.9);
      c.eyebrow("Advent · Week one", 300, "#9A5B67");
      c.text("Hope", 370, { size: 260, weight: 500, italic: true, color: "#5B2A39", lh: 0.95 });
      c.text("is on the way", 640, { size: 90, weight: 500, color: "#7A3C4B", lh: 1.0 });
      c.rule(540, 820, 140, "#C98B8B", 3);
      c.text("“The people walking in darkness\nhave seen a great light.”", 880, { x: 120, w: 840, size: 48, weight: 500, italic: true, color: "#6B4048", lh: 1.35 });
      c.text("Isaiah 9:2", 1050, { size: 34, font: "body", weight: 600, ls: 0.16, upper: true, color: "#9A5B67" });
      c.logo(540, 1790, 100, "#FFFFFF");
      return c.doc(lin(180, [0, "#EAD7E4"], [0.45, "#F8D9CC"], [0.75, "#FCE6C9"], [1, "#F2C2A8"]));
    },
  },

  // -------------------------------------------------------------------------
  // New Year
  // -------------------------------------------------------------------------
  {
    id: "new-year",
    name: "Happy New Year",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "new-year",
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const now = o.now ?? new Date();
      const year = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
      c.art("fireworks", 0, 0.55, ["#FFD166", "#F49AC2", "#8FD3F4", "#FFFFFF"], 0.85);
      c.glow(0.5, 0.55, 0.45, "#F3C677", 0.25);
      c.logo(540, 720, 120, "#F6E7C8");
      c.eyebrow("Happy New Year", 830, "#F3C677");
      c.text("Hello,", 900, { size: 150, weight: 500, italic: true, color: "#FFF6E6", lh: 1.0 });
      c.text(String(year), 1060, { size: 270, font: "grotesk", weight: 600, color: "#F3C677", lh: 0.95, glow: "rgba(243,198,119,0.35)", name: "Year" });
      c.text("New Year's Day worship · 10:00 am", 1460, { size: 46, font: "body", weight: 600, color: "#E9DFF0" });
      return c.doc({ kind: "radial", cx: 0.5, cy: 0.35, r: 1.2, stops: [{ at: 0, color: "#2A2350" }, { at: 0.55, color: "#151231" }, { at: 1, color: "#08071A" }] });
    },
  },
  {
    id: "fresh-start",
    name: "Fresh start series",
    category: "seasonal",
    shelves: ["church"],
    pack: "new-year",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.0, 0.7, "#FFFFFF", 0.7);
      c.art("watercolor", 0, 1, ["#BFE3E0", "#F9D9C4", "#D8E6F7"], 0.7);
      c.eyebrow("New series · January", 420, "#3F7A78");
      c.text("Fresh", 490, { size: 250, weight: 500, color: "#1F3F45", lh: 0.95 });
      c.text("start", 720, { size: 250, weight: 500, italic: true, color: "#3F7A78", lh: 0.95 });
      c.text("Small steps toward a whole life", 1040, { x: 140, w: 800, size: 54, font: "body", weight: 500, color: "#38575B", lh: 1.3 });
      c.text("Starts January 4", 1700, { size: 42, font: "body", weight: 700, ls: 0.16, upper: true, color: "#1F3F45" });
      c.logo(540, 1800, 90, "#1F3F45");
      return c.doc(lin(180, [0, "#FBF8F2"], [1, "#EEF4F1"]));
    },
  },
  {
    id: "prayer-fast",
    name: "21 days of prayer",
    category: "seasonal",
    shelves: ["church"],
    pack: "new-year",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.42, 0.42, "#F7D9A8", 0.5);
      c.art("rings", 0.1, 0.65, ["#FFFFFF", "#F3D9A8"], 0.25);
      c.eyebrow("Starting the year together", 330, "#B28A5A");
      c.text("21", 420, { size: 420, font: "fraunces", weight: 400, color: "#3E3226", lh: 0.9 });
      c.text("days of prayer", 860, { size: 110, weight: 500, italic: true, color: "#7A5B3C", lh: 1.0 });
      c.text("Morning prayer · 6:30 am · Chapel\nDaily guide in the app", 1100, { size: 46, font: "body", weight: 500, color: "#5A4A3A", lh: 1.45 });
      c.qr(540, 1360, 260, "https://example.com/pray", "#3E3226", "#FFFAF0");
      c.logo(540, 1800, 90, "#3E3226");
      return c.doc(lin(180, [0, "#FBF3E6"], [1, "#EFDCC0"]));
    },
  },

  // -------------------------------------------------------------------------
  // Lent (moves with Easter)
  // -------------------------------------------------------------------------
  {
    id: "ash-wednesday",
    name: "Ash Wednesday",
    category: "seasonal",
    shelves: ["church"],
    pack: "lent",
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const when = nextAshWednesday(o.now ?? new Date(), o.timeZone ?? "America/New_York", "19:00");
      const d = new Date(`${when.slice(0, 10)}T12:00:00Z`);
      const date = d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
      c.glow(0.5, 0.35, 0.45, "#E6DDD2", 0.35);
      c.layers.push({ id: newId(), kind: "art", name: "Cross", art: "cross", colors: ["#6E655C"], x: c.X(450), y: c.Y(330), w: c.S(180), h: c.S(300), opacity: 0.85 });
      c.eyebrow("The first day of Lent", 760, "#8A7F74");
      c.text("Ash\nWednesday", 830, { size: 160, weight: 500, color: "#2F2A26", lh: 0.98 });
      c.text(`${date} · 12:00 & 7:00 pm`, 1230, { size: 48, font: "body", weight: 600, color: "#4A433D", name: "When" });
      c.text("Remember that you are dust,\nand to dust you shall return.", 1360, { size: 46, weight: 500, italic: true, color: "#7A7068", lh: 1.35 });
      c.logo(540, 1790, 90, "#4A433D");
      return c.doc(lin(180, [0, "#F1ECE6"], [1, "#D9D0C6"]));
    },
  },
  {
    id: "lent-40-days",
    name: "Lent: forty days",
    category: "seasonal",
    shelves: ["church"],
    pack: "lent",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.25, 0.55, "#B08BC4", 0.35);
      c.art("mountains", 0.66, 0.34, ["#4A3A5C", "#352944", "#231B2E"]);
      c.eyebrow("A Lenten journey", 280, "#CDB3DF");
      c.text("40", 350, { size: 380, font: "fraunces", weight: 400, color: "#F3EAF7", lh: 0.9 });
      c.text("days to the cross", 760, { size: 96, weight: 500, italic: true, color: "#D9C3E6", lh: 1.0 });
      c.text("Pick up a daily reading guide\nat the Welcome Center", 950, { size: 46, font: "body", weight: 500, color: "#E3D6EB", lh: 1.4 });
      c.logo(540, 1790, 90, "#EDE2F3");
      return c.doc(lin(180, [0, "#2D2140"], [0.6, "#3E2C55"], [1, "#1A1324"]));
    },
  },
  {
    id: "soup-supper",
    name: "Lenten soup supper",
    category: "seasonal",
    shelves: ["church"],
    pack: "lent",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.3, 0.6, "#FFE2B8", 0.6);
      c.art("dots", 0.8, 0.2, ["#C98A5A"], 0.25);
      c.eyebrow("Wednesdays in Lent", 330, "#A0603A");
      c.text("Soup", 400, { size: 230, weight: 500, color: "#5A2E1A", lh: 0.95 });
      c.text("& supper", 620, { size: 150, weight: 500, italic: true, color: "#A0603A", lh: 1.0 });
      c.text("5:30 pm · Fellowship Hall\nShort worship follows at 6:30", 900, { size: 52, font: "body", weight: 600, color: "#5A3A28", lh: 1.4 });
      c.rect(190, 1190, 700, 180, { kind: "solid", color: "rgba(160,96,58,0.10)" }, 28, { color: "rgba(160,96,58,0.35)", width: 2 });
      c.text("Bring a pot to share, or just come hungry", 1250, { x: 220, w: 640, size: 40, font: "body", weight: 500, color: "#6B4630", lh: 1.3 });
      c.logo(540, 1790, 90, "#5A2E1A");
      return c.doc(lin(180, [0, "#FFF6E8"], [1, "#F6DEC0"]));
    },
  },

  // -------------------------------------------------------------------------
  // Mother's Day
  // -------------------------------------------------------------------------
  {
    id: "mothers-day",
    name: "Happy Mother's Day",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "mothers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("florals", 0, 1, ["#F2A7BC", "#FFFFFF", "#8FB08A", "#F3C969"], 0.75);
      c.glow(0.5, 0.45, 0.42, "#FFFFFF", 0.85);
      c.logo(540, 560, 110, "#8E4A62");
      c.eyebrow("To every mom", 680, "#B06A84");
      c.text("Happy", 740, { size: 120, font: "caveat", weight: 600, color: "#B0506F", lh: 1.0 });
      c.text("Mother's Day", 860, { x: 40, w: 1000, size: 132, weight: 500, color: "#4E2236", lh: 1.0 });
      c.text("Thank you for every\nprayer, meal and hug.", 1110, { size: 50, font: "body", weight: 500, color: "#6E4155", lh: 1.4 });
      return c.doc(lin(180, [0, "#FDF1F3"], [1, "#F8DDE4"]));
    },
  },
  {
    id: "mothers-gift",
    name: "A flower for every mom",
    category: "seasonal",
    shelves: ["church"],
    pack: "mothers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.3, 0.6, "#FFE1EA", 0.6);
      c.art("blossom", 0, 0.32, ["#6B4A3A", "#F9D2DE", "#F2C14E"], 0.95);
      c.eyebrow("Mother's Day · Sunday", 640, "#A6566F");
      c.text("A flower", 710, { size: 150, weight: 500, color: "#4A2234", lh: 1.0 });
      c.text("for every mom", 870, { size: 110, weight: 500, italic: true, color: "#A6566F", lh: 1.0 });
      c.text("Pick yours up at the Welcome Center\nafter each service.", 1100, { x: 120, w: 840, size: 46, font: "body", weight: 500, color: "#5E3A48", lh: 1.4 });
      c.logo(540, 1790, 90, "#7A3E4E");
      return c.doc(lin(180, [0, "#FFF8F4"], [0.6, "#FCE9EA"], [1, "#F5D2D6"]));
    },
  },
  {
    id: "mothers-photo",
    name: "Mother's Day photo booth",
    category: "seasonal",
    shelves: ["church"],
    pack: "mothers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("confetti", 0, 1, ["#F49AB4", "#F6CF6B", "#9ED8D0", "#FFFFFF"], 0.55);
      c.rect(170, 330, 740, 900, { kind: "solid", color: "#FFFFFF" }, 24);
      c.rect(220, 380, 640, 640, lin(160, [0, "#F9C9D6"], [1, "#F6A9BE"]), 12);
      c.text("Say cheese!", 1080, { x: 170, w: 740, size: 70, font: "caveat", weight: 600, color: "#B0506F" });
      c.text("Photo booth", 560, { x: 220, w: 640, size: 96, weight: 600, color: "#FFFFFF", lh: 1.0 });
      c.text("Moms + kids", 680, { x: 220, w: 640, size: 54, font: "body", weight: 600, color: "#FFF1F4" });
      c.text("In the lobby after every service\nPrints are free", 1370, { size: 48, font: "body", weight: 600, color: "#5A2E40", lh: 1.4 });
      c.logo(540, 1790, 90, "#B0506F");
      return c.doc(lin(180, [0, "#FFF4E9"], [1, "#FCE1E6"]));
    },
  },

  // -------------------------------------------------------------------------
  // Father's Day
  // -------------------------------------------------------------------------
  {
    id: "fathers-day",
    name: "Happy Father's Day",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "fathers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.1, 0.6, "#FFF6D8", 0.75);
      c.art("clouds", 0, 0.5, ["#FFFFFF", "#F2F7FC"], 0.8);
      c.art("hills", 0.72, 0.28, ["#9CC9A5", "#78B088", "#5A976E"]);
      c.logo(540, 560, 110, "#1E4466");
      c.eyebrow("To every dad", 680, "#2E6A92");
      c.text("Happy", 740, { size: 130, weight: 500, italic: true, color: "#1E4466", lh: 1.0 });
      c.text("Father's Day", 880, { size: 150, weight: 600, color: "#163552", lh: 1.0 });
      c.text("Thanks for showing us\nwhat faithful looks like.", 1120, { size: 48, font: "body", weight: 500, color: "#2D4E6B", lh: 1.4 });
      return c.doc(lin(180, [0, "#BFE3F7"], [0.55, "#E4F3FB"], [1, "#F6FBF4"]));
    },
  },
  {
    id: "donuts-dad",
    name: "Donuts with Dad",
    category: "seasonal",
    shelves: ["church", "school"],
    pack: "fathers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("confetti", 0, 0.5, ["#F49AB4", "#F6CF6B", "#7CC6E8", "#FFFFFF"], 0.5);
      const ring = (cx: number, cy: number, r: number, icing: string) => {
        c.layers.push({ id: newId(), kind: "shape", name: "Donut", shape: "ellipse", fill: { kind: "solid", color: "#E0A66B" }, x: c.X(cx - r), y: c.Y(cy) - c.S(r), w: c.S(r * 2), h: c.S(r * 2) });
        c.layers.push({ id: newId(), kind: "shape", name: "Icing", shape: "ellipse", fill: { kind: "solid", color: icing }, x: c.X(cx - r * 0.86), y: c.Y(cy) - c.S(r * 0.86), w: c.S(r * 1.72), h: c.S(r * 1.72) });
        c.layers.push({ id: newId(), kind: "shape", name: "Hole", shape: "ellipse", fill: { kind: "solid", color: "#FFF4DF" }, x: c.X(cx - r * 0.32), y: c.Y(cy) - c.S(r * 0.32), w: c.S(r * 0.64), h: c.S(r * 0.64) });
      };
      ring(360, 520, 150, "#F49AB4");
      ring(700, 600, 130, "#7A4A2E");
      c.eyebrow("Father's Day weekend", 850, "#C0602F");
      c.text("Donuts\nwith Dad", 910, { size: 170, font: "archivo", weight: 900, color: "#2B3A55", lh: 0.92 });
      c.text("Sunday · 8:30 to 10:30 am · Café", 1300, { size: 46, font: "body", weight: 700, color: "#2B3A55" });
      c.text("Bring the kids. Grandpas welcome too.", 1380, { size: 42, font: "body", weight: 500, color: "#5A6478" });
      c.logo(540, 1790, 90, "#2B3A55");
      return c.doc(lin(180, [0, "#FFF4DF"], [1, "#FBE3C0"]));
    },
  },
  {
    id: "fathers-cookout",
    name: "Father's Day cookout",
    category: "seasonal",
    shelves: ["church"],
    pack: "fathers-day",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("sunburst", 0, 0.6, ["rgba(255,255,255,0.10)", "#FFD58A"]);
      c.glow(0.5, 0.25, 0.5, "#FFE2A0", 0.6);
      c.eyebrow("After the 10:45 service", 320, "#FFF1D6");
      c.text("Cookout", 390, { size: 200, weight: 600, color: "#FFFFFF", lh: 0.95, glow: "rgba(120,50,10,0.3)" });
      c.text("on the lawn", 600, { size: 110, weight: 500, italic: true, color: "#FFF1D6", lh: 1.0 });
      c.rect(150, 880, 780, 420, { kind: "solid", color: "rgba(255,255,255,0.14)" }, 32, { color: "rgba(255,255,255,0.4)", width: 2 });
      c.text("Burgers · hot dogs · games", 940, { x: 170, w: 740, size: 48, font: "body", weight: 600, color: "#FFFFFF" });
      c.text("Free for every family", 1040, { x: 170, w: 740, size: 44, font: "body", weight: 500, color: "#FFF1D6" });
      c.text("Bring a chair and a side to share", 1140, { x: 170, w: 740, size: 40, font: "body", weight: 500, color: "#FFE8C2" });
      c.logo(540, 1790, 90, "#FFFFFF");
      return c.doc(lin(180, [0, "#F59B42"], [0.55, "#E1702F"], [1, "#A9441F"]));
    },
  },

  // -------------------------------------------------------------------------
  // VBS (summer)
  // -------------------------------------------------------------------------
  {
    id: "vbs-register",
    name: "VBS: register now",
    category: "seasonal",
    shelves: ["church"],
    pack: "vbs",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("sunburst", 0, 0.6, ["rgba(255,255,255,0.12)", "#FFE27A"]);
      c.art("confetti", 0, 1, ["#FF6FA5", "#2EC4B6", "#FFFFFF", "#7B61FF"], 0.55);
      c.eyebrow("Vacation Bible School", 230, "#7A3A00");
      c.text("VBS", 290, { size: 330, font: "archivo", weight: 900, color: "#FFFFFF", lh: 0.85, glow: "rgba(150,70,0,0.35)" });
      c.text("June 22 to 26 · 9 am to noon", 650, { size: 56, font: "body", weight: 800, color: "#5A2A00" });
      c.text("Ages 4 to 5th grade", 740, { size: 46, font: "body", weight: 600, color: "#7A3A00" });
      c.rect(250, 880, 580, 680, { kind: "solid", color: "#FFFFFF" }, 40);
      c.qr(540, 940, 440, "https://example.com/vbs", "#3A1A00", "#FFFFFF");
      c.text("Scan to register", 1420, { x: 250, w: 580, size: 52, font: "body", weight: 800, color: "#3A1A00" });
      c.logo(540, 1780, 100, "#5A2A00");
      return c.doc(lin(180, [0, "#FFC93C"], [0.6, "#FFB02E"], [1, "#FF8A3D"]));
    },
  },
  {
    id: "vbs-countdown",
    name: "VBS countdown",
    category: "seasonal",
    shelves: ["church"],
    pack: "vbs",
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const tz = o.timeZone ?? "America/New_York";
      c.art("waves", 0.78, 0.22, ["rgba(255,255,255,0.35)", "rgba(46,196,182,0.55)", "rgba(20,150,160,0.75)", "rgba(10,110,130,0.9)"]);
      c.art("confetti", 0, 0.7, ["#FF6FA5", "#FFC93C", "#FFFFFF"], 0.45);
      c.eyebrow("Get ready, kids", 260, "#0E5A66");
      c.text("VBS is\nalmost here!", 330, { size: 150, font: "archivo", weight: 900, color: "#0E3F4A", lh: 0.92 });
      c.widget("countdown", 540, 760, 840, 420, {
        label: "VBS starts in",
        target: nextWall(6, 22, "09:00", o.now ?? new Date(), tz),
        units: "days",
        done: "VBS is today!",
        plate: "#FFFFFF",
        border: "#2EC4B6",
        valueColor: "#0E3F4A",
        labelColor: "#E0457B",
        font: "archivo",
        weight: 800,
      });
      c.text("June 22 to 26 · 9 am to noon", 1290, { size: 50, font: "body", weight: 700, color: "#0E3F4A" });
      return c.doc(lin(180, [0, "#C9F2EC"], [0.6, "#A6E8E0"], [1, "#6FD3C7"]));
    },
  },
  {
    id: "vbs-checkin",
    name: "VBS check-in this way",
    category: "seasonal",
    shelves: ["church"],
    pack: "vbs",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("confetti", 0, 1, ["#FF6FA5", "#FFC93C", "#2EC4B6", "#FFFFFF"], 0.4);
      c.eyebrow("Welcome to VBS!", 330, "#FFE27A");
      c.text("Check-in", 400, { size: 190, font: "archivo", weight: 900, color: "#FFFFFF", lh: 0.95 });
      c.text("this way", 610, { size: 120, weight: 500, italic: true, color: "#FFE27A", lh: 1.0 });
      c.arrow(540, 1040, 340, 90, "#3A1A60", "#FFC93C");
      c.text("Have your QR code or last name ready", 1340, { x: 140, w: 800, size: 46, font: "body", weight: 600, color: "#F1E6FF", lh: 1.35 });
      c.logo(540, 1780, 100, "#FFFFFF");
      return c.doc(lin(180, [0, "#7B61FF"], [1, "#4B2FC9"]));
    },
  },
  {
    id: "vbs-volunteers",
    name: "VBS needs you",
    category: "seasonal",
    shelves: ["church"],
    pack: "vbs",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.3, 0.6, "#FFFFFF", 0.5);
      c.art("dots", 0, 1, ["#FF6FA5"], 0.18);
      c.eyebrow("Join the VBS crew", 260, "#E0457B");
      c.text("We need\nyou!", 330, { size: 190, font: "archivo", weight: 900, color: "#2B1E4A", lh: 0.9 });
      c.text("Crew leaders · snacks · crafts · games", 760, { x: 100, w: 880, size: 48, font: "body", weight: 600, color: "#4A3B6B" });
      c.text("Teens welcome to help", 840, { size: 42, font: "body", weight: 500, color: "#6B5E8A" });
      c.qr(540, 980, 380, "https://example.com/vbs-serve", "#2B1E4A", "#FFFFFF");
      c.text("Scan to sign up", 1400, { size: 48, font: "body", weight: 800, color: "#E0457B" });
      c.logo(540, 1780, 100, "#2B1E4A");
      return c.doc(lin(180, [0, "#FFF5D6"], [1, "#FFE3EC"]));
    },
  },

  // -------------------------------------------------------------------------
  // Back to school
  // -------------------------------------------------------------------------
  {
    id: "backpack-blessing",
    name: "Blessing of the backpacks",
    category: "seasonal",
    shelves: ["church"],
    pack: "back-to-school",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("ribbons", 0, 1, ["#FFD166", "#7CC6E8", "#FFFFFF"], 0.45);
      c.glow(0.5, 0.35, 0.5, "#FFFFFF", 0.4);
      c.eyebrow("This Sunday · bring your backpack", 280, "#1D5F86");
      c.text("Blessing", 350, { size: 190, weight: 600, color: "#123B5A", lh: 0.95 });
      c.text("of the backpacks", 560, { size: 110, weight: 500, italic: true, color: "#1D5F86", lh: 1.0 });
      c.text("Students, teachers and school staff:\nwe'll pray for you during worship.", 820, { x: 110, w: 860, size: 48, font: "body", weight: 500, color: "#2D4E66", lh: 1.4 });
      c.rect(300, 1120, 480, 90, { kind: "solid", color: "#FFD166" }, 45);
      c.text("Every kid gets a tag", 1143, { x: 300, w: 480, size: 40, font: "body", weight: 700, color: "#3A2A00" });
      c.logo(540, 1790, 90, "#123B5A");
      return c.doc(lin(180, [0, "#DDF1FB"], [1, "#BFE2F5"]));
    },
  },
  {
    id: "supply-drive",
    name: "School supply drive",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "back-to-school",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("dots", 0, 1, ["#9FB7C9"], 0.12);
      c.rect(90, 180, 900, 380, { kind: "solid", color: "#E9473F" }, 32);
      c.eyebrow("Help a student start strong", 230, "#FFE3D6", { size: 28 });
      c.text("School supply\ndrive", 290, { x: 110, w: 860, size: 100, font: "montserrat", weight: 800, color: "#FFFFFF", lh: 0.98 });
      const items = ["Backpacks", "Notebooks & folders", "Pencils & crayons", "Glue sticks", "Headphones"];
      items.forEach((it, i) => {
        const y = 680 + i * 140;
        c.layers.push({ id: newId(), kind: "shape", name: "Check", shape: "rect", fill: { kind: "solid", color: "#FFD166" }, radius: c.S(10), x: c.X(150), y: c.Y(y + 6), w: c.S(56), h: c.S(56) });
        c.text(it, y, { x: 250, w: 700, size: 58, font: "body", weight: 600, align: "left", color: "#1F2A36" });
      });
      c.text("Drop-off bins in the lobby through Aug 10", 1440, { x: 120, w: 840, size: 46, font: "body", weight: 600, color: "#E9473F", lh: 1.3 });
      c.logo(540, 1790, 90, "#1F2A36");
      return c.doc({ kind: "solid", color: "#FFFFFF" }, 0.03);
    },
  },
  {
    id: "thank-teachers",
    name: "Thank you, teachers",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "back-to-school",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("watercolor", 0, 1, ["#FFD9A0", "#BFE6D9", "#F9C6CF"], 0.65);
      c.eyebrow("Teachers and school staff", 400, "#2E6B5A");
      c.text("Thank you", 470, { x: 40, w: 1000, size: 160, weight: 500, color: "#1E3B33", lh: 0.95 });
      c.text("for all you do", 660, { size: 110, font: "caveat", weight: 600, color: "#C0573F", lh: 1.0 });
      c.text("Grab a free coffee on us\nin the café this Sunday.", 960, { size: 50, font: "body", weight: 500, color: "#2E4A42", lh: 1.4 });
      c.logo(540, 1790, 90, "#1E3B33");
      return c.doc(lin(180, [0, "#FFFBF3"], [1, "#F4EEDF"]));
    },
  },

  // -------------------------------------------------------------------------
  // Fall
  // -------------------------------------------------------------------------
  {
    id: "fall-festival",
    name: "Fall festival",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "fall",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("leaves", 0, 1, ["#E08A2E", "#C2502A", "#E9B949", "#7E9A4A"], 0.7);
      c.glow(0.5, 0.35, 0.5, "#FFF1D6", 0.7);
      c.eyebrow("Everyone's invited", 300, "#B5531F");
      c.text("Fall", 370, { size: 260, weight: 500, italic: true, color: "#6B2A12", lh: 0.92 });
      c.text("Festival", 610, { size: 190, weight: 600, color: "#3F5A2A", lh: 0.95 });
      c.text("Saturday, Oct 24 · 2 to 5 pm", 900, { size: 56, font: "body", weight: 700, color: "#4A2A16" });
      c.text("Hayrides · pie contest · chili · games", 990, { x: 100, w: 880, size: 44, font: "body", weight: 500, color: "#6B4A30" });
      c.logo(540, 1790, 90, "#6B2A12");
      return c.doc(lin(180, [0, "#FFF4E2"], [1, "#F7DDB5"]));
    },
  },
  {
    id: "trunk-or-treat",
    name: "Trunk or treat",
    category: "seasonal",
    shelves: ["church", "school"],
    pack: "fall",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("stars", 0, 0.6, ["#FFF0C8"], 0.6);
      c.layers.push({ id: newId(), kind: "shape", name: "Moon", shape: "ellipse", fill: lin(200, [0, "#FFF4D0"], [1, "#F7C96A"]), x: c.X(690), y: c.Y(170), w: c.S(230), h: c.S(230) });
      c.glow(0.72, 0.13, 0.3, "#FFD98A", 0.35);
      c.art("hills", 0.8, 0.2, ["#3A2350", "#2A1840", "#1C102C"]);
      c.eyebrow("Costumes welcome · free for kids", 500, "#FFB25A");
      c.text("TRUNK OR\nTREAT", 570, { x: 40, w: 1000, size: 170, font: "archivo", weight: 900, color: "#FF9A3C", lh: 0.9 });
      c.text("Oct 31 · 5:30 to 7:30 pm", 1010, { size: 58, font: "body", weight: 700, color: "#FFF1DD" });
      c.text("Church parking lot · candy, cocoa and games", 1100, { x: 100, w: 880, size: 42, font: "body", weight: 500, color: "#D9C6EA" });
      c.logo(540, 1790, 90, "#FFF1DD");
      return c.doc(lin(180, [0, "#2B1846"], [0.6, "#4A2363"], [1, "#1A0F2A"]));
    },
  },
  {
    id: "harvest-welcome",
    name: "Autumn welcome",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "fall",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("leaves", 0, 0.35, ["#E08A2E", "#C2502A", "#E9B949"], 0.75);
      c.glow(0.5, 0.5, 0.55, "#FFE1B0", 0.35);
      c.logo(540, 700, 120, "#FBE2C2");
      c.eyebrow(short(b.name), 810, "#F2B36B");
      c.text("Welcome,", 880, { size: 160, weight: 500, italic: true, color: "#FFF2E0", lh: 1.0 });
      c.text("friends", 1050, { size: 160, weight: 500, color: "#FFF2E0", lh: 1.0 });
      c.text("Hot cider in the café", 1320, { size: 48, font: "body", weight: 600, ls: 0.1, upper: true, color: "#F2C894" });
      return c.doc(lin(180, [0, "#5A2614"], [0.6, "#3A180C"], [1, "#1F0C06"]));
    },
  },

  // -------------------------------------------------------------------------
  // Thanksgiving
  // -------------------------------------------------------------------------
  {
    id: "thanks-dinner",
    name: "Community Thanksgiving dinner",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "thanksgiving",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.25, 0.6, "#FFE6C2", 0.7);
      c.art("leaves", 0, 0.3, ["#D9822B", "#B5441B", "#E9B949"], 0.45);
      c.eyebrow("All are welcome at the table", 330, "#A44A22");
      c.text("Community", 400, { size: 140, weight: 500, color: "#4A2412", lh: 1.0 });
      c.text("Thanksgiving dinner", 560, { x: 40, w: 1000, size: 84, weight: 500, italic: true, color: "#A44A22", lh: 1.0 });
      c.text("Thursday, Nov 26 · 1:00 pm\nFellowship Hall", 790, { size: 54, font: "body", weight: 700, color: "#4A2A18", lh: 1.4 });
      c.qr(540, 1070, 320, "https://example.com/thanksgiving", "#4A2412", "#FFF8EE");
      c.text("Scan to save a seat or volunteer", 1430, { size: 44, font: "body", weight: 600, color: "#6B3A22" });
      c.logo(540, 1790, 90, "#4A2412");
      return c.doc(lin(180, [0, "#FFF7EC"], [1, "#F6DCC0"]));
    },
  },
  {
    id: "food-drive",
    name: "Fill the pantry",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "thanksgiving",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.15, 0.55, "#F7B267", 0.45);
      c.eyebrow("Thanksgiving food drive", 260, "#F7C58A");
      c.text("Fill the", 330, { size: 150, weight: 500, color: "#FFF3E2", lh: 1.0 });
      c.text("pantry", 480, { size: 190, weight: 600, italic: true, color: "#F7C58A", lh: 0.95 });
      const items = ["Canned vegetables", "Stuffing & potatoes", "Cranberry sauce", "Pasta & rice", "Peanut butter"];
      items.forEach((it, i) => {
        const y = 800 + i * 120;
        c.text(it, y, { size: 54, font: "body", weight: 600, color: "#FFF3E2" });
        if (i < items.length - 1) c.rule(540, y + 90, 420, "rgba(247,197,138,0.3)");
      });
      c.text("Bins by the doors through Nov 22", 1500, { size: 46, font: "body", weight: 600, color: "#F7C58A" });
      c.logo(540, 1790, 90, "#FFF3E2");
      return c.doc(lin(180, [0, "#6B2E17"], [0.6, "#4A1E0E"], [1, "#2A1008"]));
    },
  },

  // -------------------------------------------------------------------------
  // Christmas, more looks (joins the Christmas pack)
  // -------------------------------------------------------------------------
  {
    id: "christmas-joy",
    name: "Joy to the world",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("sparkles", 0, 1, ["#FFFFFF", "#FFE08A"], 0.5);
      c.glow(0.5, 0.42, 0.5, "#FFFFFF", 0.45);
      c.logo(540, 520, 110, "#B23A48");
      c.eyebrow("Merry Christmas", 640, "#B23A48");
      c.text("Joy", 700, { size: 300, weight: 500, italic: true, color: "#8E1F2F", lh: 0.95 });
      c.text("to the world", 1010, { size: 100, weight: 500, color: "#2F5D4A", lh: 1.0 });
      c.text("Christmas Eve · 4:00 · 6:00 · 11:00 pm", 1260, { size: 44, font: "body", weight: 600, color: "#4A3A3A" });
      return c.doc(lin(180, [0, "#FFF8F0"], [1, "#F7E6DA"]));
    },
  },

  // -------------------------------------------------------------------------
  // Baptism (anytime)
  // -------------------------------------------------------------------------
  {
    id: "baptism-next-step",
    name: "Ready to be baptized?",
    category: "events",
    shelves: ["church"],
    pack: "baptism",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.0, 0.7, "#FFFFFF", 0.8);
      c.art("waves", 0.7, 0.3, ["rgba(255,255,255,0.5)", "rgba(140,215,230,0.55)", "rgba(80,175,205,0.7)", "rgba(40,130,170,0.85)"]);
      c.eyebrow("Your next step", 280, "#2C7A93");
      c.text("Ready to be", 350, { size: 120, weight: 500, color: "#173E4D", lh: 1.0 });
      c.text("baptized?", 490, { size: 190, weight: 500, italic: true, color: "#2C7A93", lh: 0.95 });
      c.text("Come to a short class after the 10:45\nservice, then pick your Sunday.", 760, { x: 110, w: 860, size: 46, font: "body", weight: 500, color: "#2E5563", lh: 1.4 });
      c.qr(540, 960, 300, "https://example.com/baptism", "#173E4D", "#FFFFFF");
      c.logo(540, 1790, 90, "#FFFFFF");
      return c.doc(lin(180, [0, "#F2FBFD"], [1, "#CFEFF6"]));
    },
  },
  {
    id: "baptism-celebrate",
    name: "Celebrate with them",
    category: "events",
    shelves: ["church"],
    pack: "baptism",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("confetti", 0, 0.45, ["#FFFFFF", "#9FE3F2", "#FFD98A"], 0.4);
      c.glow(0.5, 0.3, 0.5, "#9FE3F2", 0.35);
      c.eyebrow("Baptisms this Sunday", 260, "#9FE3F2");
      c.text("Celebrate", 330, { size: 170, weight: 500, color: "#FFFFFF", lh: 1.0 });
      c.text("with them", 500, { size: 120, weight: 500, italic: true, color: "#CFF4FF", lh: 1.0 });
      const names = ["Maya Lopez", "James Carter", "The Nguyen family", "Ava Brooks"];
      names.forEach((n, i) => c.text(n, 760 + i * 120, { size: 64, weight: 500, color: "#FFFFFF", name: "Name" }));
      c.text("Cheer them on in the 10:45 service", 1380, { size: 44, font: "body", weight: 600, color: "#BDEFFF" });
      c.logo(540, 1790, 90, "#FFFFFF");
      return c.doc(lin(180, [0, "#0F5C86"], [1, "#083149"]));
    },
  },

  // -------------------------------------------------------------------------
  // Sermon series starters (anytime, in the church's colours)
  // -------------------------------------------------------------------------
  {
    id: "series-editorial",
    name: "Series: paper and ink",
    category: "events",
    shelves: ["church"],
    pack: "series",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const ink = darken(b.primary, 0.45);
      c.rule(540, 380, 900, withA(ink, 0.5), 2);
      c.eyebrow("A new series · Part 1 of 6", 420, b.secondary);
      c.text("Ordinary", 520, { size: 200, font: "playfair", weight: 500, color: ink, lh: 0.95 });
      c.text("Faithfulness", 730, { size: 150, font: "playfair", weight: 500, italic: true, color: b.secondary, lh: 1.0 });
      c.rule(540, 960, 900, withA(ink, 0.5), 2);
      c.text("Following Jesus on a Tuesday afternoon", 1020, { x: 140, w: 800, size: 50, font: "body", weight: 500, color: mix(ink, "#FFFFFF", 0.25), lh: 1.3 });
      c.text("Sundays · 9:00 & 10:45", 1700, { size: 40, font: "body", weight: 700, ls: 0.16, upper: true, color: ink });
      c.logo(540, 1800, 90, ink);
      return c.doc(lin(180, [0, "#FBF7EF"], [1, "#F1EADB"]));
    },
  },
  {
    id: "series-bold",
    name: "Series: bold facets",
    category: "events",
    shelves: ["church"],
    pack: "series",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("geometric", 0, 1, [lighten(b.primary, 0.2), b.primary, darken(b.primary, 0.3), mix(b.primary, b.secondary, 0.5)], 0.9);
      c.glow(0.5, 0.45, 0.5, darken(b.primary, 0.6), 0.6);
      c.eyebrow("New series", 600, b.accent);
      c.text("UNSHAKEN", 680, { size: 250, font: "bebas", weight: 400, ls: 0.04, color: "#FFFFFF", lh: 0.9 });
      c.text("Faith for uncertain days", 930, { size: 56, font: "body", weight: 600, color: mix("#FFFFFF", b.accent, 0.3) });
      c.rect(320, 1060, 440, 80, { kind: "solid", color: b.accent }, 40);
      c.text("Starts Sunday", 1082, { x: 320, w: 440, size: 34, font: "body", weight: 800, upper: true, ls: 0.08, color: inkOn(b.accent) });
      c.logo(540, 1790, 90, "#FFFFFF");
      return c.doc(lin(180, [0, darken(b.primary, 0.2)], [1, darken(b.primary, 0.6)]));
    },
  },
  {
    id: "series-brush",
    name: "Series: brush stroke",
    category: "events",
    shelves: ["church"],
    pack: "series",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bg = lighten(b.secondary, 0.82);
      c.layers.push({ id: newId(), kind: "art", name: "Brush", art: "brush", colors: [b.accent], x: c.X(60), y: c.Y(560), w: c.S(960), h: c.S(380), opacity: 0.9 });
      c.eyebrow("Sermon series", 420, darken(b.secondary, 0.35));
      c.text("Love Your", 600, { size: 120, weight: 500, color: darken(b.primary, 0.45), lh: 1.0 });
      c.text("Neighbor", 730, { size: 180, font: "caveat", weight: 700, color: darken(b.primary, 0.55), lh: 1.0 });
      c.text("Four weeks in the book of Luke", 1080, { size: 50, font: "body", weight: 500, color: darken(b.primary, 0.3) });
      c.text("Starts this Sunday", 1700, { size: 40, font: "body", weight: 700, ls: 0.16, upper: true, color: darken(b.primary, 0.45) });
      c.logo(540, 1800, 90, darken(b.primary, 0.45));
      return c.doc(lin(180, [0, bg], [1, lighten(b.secondary, 0.7)]));
    },
  },

  // -------------------------------------------------------------------------
  // Welcome and wayfinding (anytime)
  // -------------------------------------------------------------------------
  {
    id: "next-steps",
    name: "Next steps",
    category: "welcome",
    shelves: ["church"],
    pack: "welcome",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const deep = darken(b.primary, 0.5);
      c.glow(0.85, 0.1, 0.5, b.secondary, 0.35);
      c.eyebrow(short(b.name), 220, b.accent);
      c.text("Your next step", 290, { size: 130, weight: 500, color: b.light, lh: 1.0 });
      const steps: [string, string][] = [
        ["Join a group", "Meet people, go deeper"],
        ["Serve on a team", "Use your gifts"],
        ["Get baptized", "Classes every month"],
      ];
      steps.forEach(([t, s], i) => {
        const y = 560 + i * 290;
        c.rect(110, y, 860, 240, { kind: "solid", color: withA(b.light, 0.06) }, 28, { color: withA(b.accent, 0.35), width: 2 });
        c.text(String(i + 1), y + 55, { x: 140, w: 140, size: 110, font: "grotesk", weight: 600, color: b.accent });
        c.text(t, y + 50, { x: 300, w: 640, size: 64, align: "left", weight: 600, color: b.light });
        c.text(s, y + 140, { x: 300, w: 640, size: 40, align: "left", font: "body", weight: 500, color: mix(b.light, deep, 0.3) });
      });
      c.qr(540, 1460, 220, "https://example.com/next", deep, b.light);
      c.text("Scan to start", 1700, { size: 40, font: "body", weight: 600, color: b.light });
      return c.doc(lin(180, [0, darken(b.primary, 0.3)], [1, deep]));
    },
  },
  {
    id: "way-restrooms",
    name: "Restrooms and nursery",
    category: "wayfinding",
    shelves: ["church", "school", "business"],
    pack: "welcome",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bg = lighten(b.primary, 0.9);
      const ink = darken(b.primary, 0.5);
      c.layers.push({ id: newId(), kind: "shape", name: "Lower half", shape: "rect", fill: { kind: "solid", color: lighten(b.secondary, 0.82) }, x: 0, y: H / 2, w: W, h: H / 2 });
      c.arrow(540, 360, 260, 270, "#FFFFFF", b.primary, "circle", false);
      c.text("Restrooms", 560, { size: 110, font: "montserrat", weight: 800, color: ink });
      c.text("Down the hall on your left", 700, { size: 42, font: "body", weight: 500, color: mix(ink, bg, 0.3) });
      c.arrow(540, 1320, 260, 90, "#FFFFFF", darken(b.secondary, 0.1), "circle", false);
      c.text("Nursery", 1520, { size: 110, font: "montserrat", weight: 800, color: ink });
      c.text("Birth to 2 years · check in first", 1660, { size: 42, font: "body", weight: 500, color: mix(ink, bg, 0.3) });
      return c.doc({ kind: "solid", color: bg }, 0.03);
    },
  },

  // -------------------------------------------------------------------------
  // Giving (anytime)
  // -------------------------------------------------------------------------
  {
    id: "give-impact",
    name: "Your giving at work",
    category: "giving",
    shelves: ["church"],
    pack: "giving",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const deep = darken(b.primary, 0.55);
      c.glow(0.5, 0.2, 0.55, b.secondary, 0.3);
      c.eyebrow("Because you gave this year", 260, b.accent);
      c.text("Thank you", 330, { size: 170, weight: 500, italic: true, color: b.light, lh: 1.0 });
      const stats: [string, string][] = [
        ["1,240", "meals served in our town"],
        ["86", "kids at summer camp"],
        ["12", "families housed"],
      ];
      stats.forEach(([n, l], i) => {
        const y = 640 + i * 300;
        c.text(n, y, { size: 150, font: "grotesk", weight: 600, color: b.accent });
        c.text(l, y + 170, { size: 46, font: "body", weight: 500, color: mix(b.light, deep, 0.2) });
      });
      c.text("Give at the kiosk or online", 1640, { size: 42, font: "body", weight: 600, color: b.light });
      c.logo(540, 1790, 90, b.light);
      return c.doc(lin(180, [0, darken(b.primary, 0.3)], [1, deep]));
    },
  },
  {
    id: "give-light",
    name: "Give: simple and bright",
    category: "giving",
    shelves: ["church"],
    pack: "giving",
    build(W, H, b) {
      const c = canvas(W, H, b);
      const ink = darken(b.primary, 0.5);
      c.art("watercolor", 0, 1, [lighten(b.primary, 0.55), lighten(b.secondary, 0.5), lighten(b.accent, 0.35)], 0.55);
      c.eyebrow("Generosity changes everything", 320, darken(b.secondary, 0.3));
      c.text("Give", 390, { size: 240, weight: 500, color: ink, lh: 0.95 });
      c.text("cheerfully", 620, { size: 130, font: "caveat", weight: 700, color: darken(b.secondary, 0.2), lh: 1.0 });
      c.rect(280, 860, 520, 520, { kind: "solid", color: "#FFFFFF" }, 36);
      c.qr(540, 900, 440, "https://example.com/give", ink, "#FFFFFF");
      c.text("Scan to give online", 1450, { size: 46, font: "body", weight: 600, color: ink });
      c.text("2 Corinthians 9:7", 1530, { size: 34, font: "body", weight: 600, ls: 0.16, upper: true, color: mix(ink, "#FFFFFF", 0.35) });
      c.logo(540, 1790, 90, ink);
      return c.doc(lin(180, [0, "#FFFDF8"], [1, lighten(b.secondary, 0.88)]));
    },
  },
];
