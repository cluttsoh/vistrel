// Browser helpers shared by the uploader and Canva import: size a picture to a
// screen's exact pixels, and read a video's size and length.

/** Renders a picture at exactly w×h. "fit" letterboxes over a blurred copy of itself. */
export async function fitImage(file: Blob, w: number, h: number, mode: "fill" | "fit"): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("this browser can't resize pictures.");
  ctx.imageSmoothingQuality = "high";

  const cover = Math.max(w / bmp.width, h / bmp.height);
  const drawScaled = (scale: number) => {
    const dw = bmp.width * scale;
    const dh = bmp.height * scale;
    ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };

  if (mode === "fill") {
    drawScaled(cover);
  } else {
    ctx.filter = "blur(40px) brightness(0.55)";
    drawScaled(cover * 1.1);
    ctx.filter = "none";
    drawScaled(Math.min(w / bmp.width, h / bmp.height));
  }
  bmp.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't encode the picture."))), "image/jpeg", 0.92),
  );
}

export function videoInfo(file: Blob | string): Promise<{ w: number | null; h: number | null; ms: number | null }> {
  return new Promise((resolve) => {
    const url = typeof file === "string" ? file : URL.createObjectURL(file);
    const done = () => {
      if (typeof file !== "string") URL.revokeObjectURL(url);
    };
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth || null, h: v.videoHeight || null, ms: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null });
      done();
    };
    v.onerror = () => {
      resolve({ w: null, h: null, ms: null });
      done();
    };
    v.src = url;
  });
}
