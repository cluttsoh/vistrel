/** Looks offered for AI backgrounds (shared by the picker and the job runner). */
export const IMAGE_STYLES = {
  photo: { label: "Photo", words: "a natural, high-quality photograph with soft, beautiful light" },
  cinematic: { label: "Cinematic", words: "a cinematic photograph, dramatic warm light, shallow depth of field" },
  painting: { label: "Painting", words: "a painterly oil painting with visible brush texture and rich colour" },
  watercolor: { label: "Watercolour", words: "a soft watercolour illustration on textured paper, gentle washes of colour" },
  abstract: { label: "Soft abstract", words: "a soft abstract background of flowing light, colour and gentle shapes" },
  illustration: { label: "Illustration", words: "a clean modern flat illustration with simple shapes" },
} as const;

export type ImageStyle = keyof typeof IMAGE_STYLES;

export function isImageStyle(v: unknown): v is ImageStyle {
  return typeof v === "string" && v in IMAGE_STYLES;
}

