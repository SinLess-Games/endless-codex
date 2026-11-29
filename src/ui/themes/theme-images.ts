import { isBoundedPng, MAX_THEME_IMAGE_BYTES } from "@/shared/schemas/personal-theme";

// Preflight the encoded size and IHDR before invoking the browser decoder.
// Re-encode decoded pixels to strip ancillary metadata and trailing payloads.
export async function normalizeThemeImage(data: string): Promise<string> {
  if (!isBoundedPng(data)) throw new Error("Choose a PNG up to 384 KiB and 1600 × 1600 pixels.");
  const image = new Image();
  image.src = data;
  await image.decode();
  if (
    image.naturalWidth < 1 ||
    image.naturalHeight < 1 ||
    image.naturalWidth > 1600 ||
    image.naturalHeight > 1600
  )
    throw new Error("Unsupported image dimensions");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing unavailable");
  ctx.drawImage(image, 0, 0);
  const output = canvas.toDataURL("image/png");
  if (!isBoundedPng(output)) throw new Error("Decoded PNG exceeds theme storage limits");
  return output;
}

export async function readThemeImage(file: File): Promise<string> {
  if (file.type !== "image/png" || file.size > MAX_THEME_IMAGE_BYTES)
    throw new Error("Choose a PNG up to 384 KiB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return normalizeThemeImage("data:image/png;base64," + btoa(binary));
}
