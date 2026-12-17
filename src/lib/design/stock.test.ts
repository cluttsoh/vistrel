import { describe, expect, it } from "vitest";
import { creditLine, getStockPhoto, isStockImage, orientationFor, parseStockId, pexelsDownload, pixabayDownload, readPexels, readPixabay, searchStock, stockSource, type PixabayHit } from "./stock";
import { imagePrompt, imageSize } from "../ai/image";

describe("free photos", () => {
  it("picks the photo shape from the screen", () => {
    expect(orientationFor(1080, 1920)).toBe("portrait");
    expect(orientationFor(3840, 1080)).toBe("landscape");
    expect(orientationFor(1000, 1000)).toBe("square");
  });

  it("only downloads from each source's own image host", () => {
    expect(isStockImage("https://images.pexels.com/photos/1/pexels-photo-1.jpeg", "pexels")).toBe(true);
    expect(isStockImage("https://pixabay.com/get/abc_1280.jpg", "pixabay")).toBe(true);
    expect(isStockImage("https://cdn.pixabay.com/photo/2020/x_1280.jpg", "pixabay")).toBe(true);
    expect(isStockImage("https://pixabay.com.evil.example/x.jpg", "pixabay")).toBe(false);
    expect(isStockImage("https://evil.example/photos/1.jpeg", "pexels")).toBe(false);
    expect(isStockImage("http://images.pexels.com/x.jpg", "pexels")).toBe(false);
  });

  it("prefers Pixabay, keeps Pexels as a fallback", () => {
    expect(stockSource({ PIXABAY_API_KEY: "a", PEXELS_API_KEY: "b" })).toBe("pixabay");
    expect(stockSource({ PEXELS_API_KEY: "b" })).toBe("pexels");
    expect(stockSource({})).toBeNull();
    expect(parseStockId("pixabay:123")).toEqual({ source: "pixabay", num: "123" });
    expect(parseStockId("pixabay:12x")).toBeNull();
    expect(parseStockId("../x")).toBeNull();
  });

  const hit: PixabayHit = {
    id: 9, pageURL: "https://pixabay.com/photos/x-9/", tags: "sunrise, hills", webformatURL: "https://pixabay.com/get/a_640.jpg",
    largeImageURL: "https://pixabay.com/get/a_1280.jpg", imageWidth: 4000, imageHeight: 6000, user: "Jo", user_id: 77,
  };

  it("reads Pixabay results with credit", () => {
    const p = readPixabay(hit);
    expect(p.id).toBe("pixabay:9");
    expect(p.thumb).toBe("https://pixabay.com/get/a_340.jpg");
    expect(p.photographerUrl).toBe("https://pixabay.com/users/Jo-77/");
    expect(creditLine(p)).toBe("Image by Jo from Pixabay");
  });

  it("uses the biggest Pixabay picture the key allows", () => {
    expect(pixabayDownload(hit, 1080, 1920)).toBe(hit.largeImageURL);
    const full = { ...hit, fullHDURL: "https://pixabay.com/get/a_1920.jpg", imageURL: "https://pixabay.com/get/a.jpg" };
    expect(pixabayDownload(full, 1080, 1920)).toBe(full.fullHDURL);
    expect(pixabayDownload(full, 5760, 1080)).toBe(full.imageURL);
  });

  it("looks up a Pixabay photo by id", async () => {
    const f = (async (u: URL) => {
      expect(u.searchParams.get("id")).toBe("9");
      return new Response(JSON.stringify({ hits: [hit] }), { status: 200 });
    }) as unknown as typeof fetch;
    const p = await getStockPhoto("pixabay:9", 1080, 1920, { PIXABAY_API_KEY: "k" }, f);
    expect(p?.download).toBe(hit.largeImageURL);
  });

  it("asks for a size that covers the canvas without the full original", () => {
    const u = new URL(pexelsDownload("https://images.pexels.com/photos/1/a.jpeg?foo=1", 6000, 4000, 1080, 1920));
    // a landscape photo covering a tall screen needs 1920 tall: 2880 wide, plus a little
    expect(Number(u.searchParams.get("w"))).toBeGreaterThanOrEqual(2880);
    expect(Number(u.searchParams.get("w"))).toBeLessThanOrEqual(5000);
    expect(u.searchParams.get("foo")).toBeNull();
  });

  it("keeps the photographer's credit", () => {
    const p = readPexels({ id: 5, width: 10, height: 20, url: "https://www.pexels.com/photo/5/", photographer: "Ana", photographer_url: "https://www.pexels.com/@ana", src: { medium: "m", original: "o" } });
    expect(p.thumb).toBe("m");
    expect(creditLine(p)).toBe("Photo by Ana on Pexels");
  });

  it("caches searches so the hourly allowance lasts", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return new Response(JSON.stringify({ photos: [], next_page: null }), { status: 200 });
    }) as unknown as typeof fetch;
    await searchStock("candles", "portrait", 1, { PEXELS_API_KEY: "k" }, f);
    await searchStock("Candles", "portrait", 1, { PEXELS_API_KEY: "k" }, f);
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
