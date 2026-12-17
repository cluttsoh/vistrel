"use client";

/**
 * A still of a video clip's opening frame, saved next to the design so
 * previews and browsers that can't make video still show the background.
 */
export async function makePoster(url: string, maxSide = 1920): Promise<{ blob: Blob; seconds: number }> {
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.addEventListener("loadedmetadata", () => resolve(), { once: true });
      v.addEventListener("error", () => reject(new Error("That video couldn't be opened in this browser.")), { once: true });
    });
    const seconds = Number.isFinite(v.duration) ? v.duration : 0;
    await new Promise<void>((resolve) => {
      v.addEventListener("seeked", () => resolve(), { once: true });
      v.currentTime = Math.min(0.1, seconds / 2 || 0);
    });
    const k = Math.min(1, maxSide / Math.max(v.videoWidth || 1, v.videoHeight || 1));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(v.videoWidth * k));
    c.height = Math.max(1, Math.round(v.videoHeight * k));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("The video's picture couldn't be made."))), "image/jpeg", 0.9));
    return { blob, seconds };
  } finally {
    v.removeAttribute("src");
    v.load();
  }
}
