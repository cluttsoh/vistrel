import { describe, expect, it } from "vitest";
import { cleanPages, importTitle, mp4Format, pngFormat } from "./plan";
import { decrypt, encrypt, pkcePair, sign, verify } from "./seal";
import { createHash } from "node:crypto";

const portrait = { widthPx: 1080, heightPx: 1920 };

describe("pngFormat", () => {
  it("matches the screen's width when the design has the same shape", () => {
    expect(pngFormat({ fit: "fill", screen: portrait, design: { width: 270, height: 480 } })).toEqual({ type: "png", width: 1080 });
  });
  it("fill: a wider design is matched on height so it covers the screen", () => {
    expect(pngFormat({ fit: "fill", screen: portrait, design: { width: 1600, height: 900 } })).toEqual({ type: "png", height: 1920 });
  });
  it("fit: a wider design is matched on width so it fits inside", () => {
    expect(pngFormat({ fit: "fit", screen: portrait, design: { width: 1600, height: 900 } })).toEqual({ type: "png", width: 1080 });
  });
  it("fill: a taller design is matched on width", () => {
    expect(pngFormat({ fit: "fill", screen: { widthPx: 1920, heightPx: 1080 }, design: { width: 500, height: 1000 } })).toEqual({
      type: "png",
      width: 1920,
    });
  });
  it("original keeps Canva's size and passes pages", () => {
    expect(pngFormat({ fit: "original", screen: portrait, pages: [2, 3] })).toEqual({ type: "png", pages: [2, 3] });
  });
  it("keeps sizes inside Canva's limits", () => {
    expect(pngFormat({ fit: "fill", screen: { widthPx: 20, heightPx: 20 } })).toEqual({ type: "png", width: 40 });
  });
});

describe("mp4Format", () => {
  it("picks orientation and the smallest sharp-enough size", () => {
    expect(mp4Format({ screen: portrait }).quality).toBe("vertical_1080p");
    expect(mp4Format({ screen: { widthPx: 1280, heightPx: 720 } }).quality).toBe("horizontal_720p");
    expect(mp4Format({ screen: { widthPx: 384, heightPx: 768 } }).quality).toBe("vertical_480p");
    expect(mp4Format({ screen: { widthPx: 3840, heightPx: 2160 } }).quality).toBe("horizontal_4k");
    expect(mp4Format({ screen: portrait, pages: [1] }).pages).toEqual([1]);
  });
});

describe("cleanPages / importTitle", () => {
  it("keeps valid unique pages in order", () => {
    expect(cleanPages([3, 1, 3, 0, -2, 1.5, "2", 99], 5)).toEqual([1, 2, 3]);
    expect(cleanPages("nope")).toEqual([]);
  });
  it("names pages only for multi-page designs", () => {
    expect(importTitle("Christmas Eve", 2, 3)).toBe("Christmas Eve (page 2)");
    expect(importTitle("Welcome", 1, 1)).toBe("Welcome");
    expect(importTitle("  ", null, 1)).toBe("Canva design");
  });
});

describe("seal", () => {
  it("round-trips encrypted tokens and rejects another secret", () => {
    const sealed = encrypt("secret-a", "token-123");
    expect(sealed).not.toContain("token-123");
    expect(decrypt("secret-a", sealed)).toBe("token-123");
    expect(decrypt("secret-b", sealed)).toBeNull();
    expect(decrypt("secret-a", "garbage")).toBeNull();
  });
  it("signs tickets and rejects tampering or expiry", () => {
    const t = sign("s", { d: "design1", exp: 2000 });
    expect(verify<{ d: string; exp: number }>("s", t, 1000)?.d).toBe("design1");
    expect(verify("s", t, 3000)).toBeNull();
    expect(verify("other", t, 1000)).toBeNull();
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ d: "design2", exp: 2000 })).toString("base64url");
    expect(verify("s", `${forged}.${mac}`, 1000)).toBeNull();
    expect(body).toBeTruthy();
  });
  it("makes an S256 PKCE pair", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });
});
