import { describe, expect, it } from "vitest";
import { creditLine, downloadUrl, isPexelsImage, orientationFor, readPhoto, searchPexels } from "./stock";
import { imagePrompt, imageSize } from "../ai/image";

describe("free photos", () => {
  it("picks the photo shape from the screen", () => {
    expect(orientationFor(1080, 1920)).toBe("portrait");
    expect(orientationFor(3840, 1080)).toBe("landscape");
    expect(orientationFor(1000, 1000)).toBe("square");
  });

  it("only downloads from Pexels' image host", () => {
    expect(isPexelsImage("https://images.pexels.com/photos/1/pexels-photo-1.jpeg")).toBe(true);
    expect(isPexelsImage("https://evil.example/photos/1.jpeg")).toBe(false);
    expect(isPexelsImage("http://images.pexels.com/x.jpg")).toBe(false);
  });

  it("asks for a size that covers the canvas without the full original", () => {
    const u = new URL(downloadUrl("https://images.pexels.com/photos/1/a.jpeg?foo=1", 6000, 4000, 1080, 1920));
    // a landscape photo covering a tall screen needs 1920 tall: 2880 wide, plus a little
    expect(Number(u.searchParams.get("w"))).toBeGreaterThanOrEqual(2880);
    expect(Number(u.searchParams.get("w"))).toBeLessThanOrEqual(5000);
    expect(u.searchParams.get("foo")).toBeNull();
  });

  it("keeps the photographer's credit", () => {
    const p = readPhoto({ id: 5, width: 10, height: 20, url: "https://www.pexels.com/photo/5/", photographer: "Ana", photographer_url: "https://www.pexels.com/@ana", src: { medium: "m", original: "o" } });
    expect(p.thumb).toBe("m");
    expect(creditLine(p)).toBe("Photo by Ana on Pexels");
  });

  it("caches searches so the hourly allowance lasts", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return new Response(JSON.stringify({ photos: [], next_page: null }), { status: 200 });
    }) as unknown as typeof fetch;
    await searchPexels("candles", "portrait", 1, { PEXELS_API_KEY: "k" }, f);
    await searchPexels("Candles", "portrait", 1, { PEXELS_API_KEY: "k" }, f);
    expect(calls).toBe(1);
  });
});

describe("AI backgrounds", () => {
  it("asks for the closest shape", () => {
    expect(imageSize(1080, 1920)).toBe("1024x1536");
    expect(imageSize(5760, 1080)).toBe("1536x1024");
  });

  it("asks for no lettering and room for words", () => {
    const p = imagePrompt("sunrise over hills", { style: "photo", width: 1080, height: 1920, kind: "church" });
    expect(p).toMatch(/no text/i);
    expect(p).toMatch(/church/);
    expect(p).toMatch(/sunrise over hills/);
  });
});
