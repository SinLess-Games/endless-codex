import { z } from "zod";

export const MAX_THEME_IMAGE_BYTES = 384 * 1024;
export const MAX_THEME_DOCUMENT_CHARS = 600_000;
export const MAX_THEMES = 8;
export const MAX_LIBRARY_CHARS = 2_000_000;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const bounded = (min: number, max: number) => z.number().int().min(min).max(max);

export const fontSchema = z
  .strictObject({
    preset: z.enum(["inter", "serif", "mono", "system", "local"]),
    localName: z
      .string()
      .max(64)
      .regex(/^[A-Za-z0-9 _-]*$/),
  })
  .refine((font) => font.preset !== "local" || font.localName.trim().length > 0);

// PNG only: reject other MIME types, URLs, SVG, oversized data and invalid
// dimensions before a browser attempts to decode the raster.
export function isBoundedPng(value: string): boolean {
  const prefix = "data:image/png;base64,";
  if (
    !value.startsWith(prefix) ||
    value.length > prefix.length + Math.ceil(MAX_THEME_IMAGE_BYTES / 3) * 4
  )
    return false;
  const encoded = value.slice(prefix.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) return false;
  // Decode without DOM or Node globals: this schema is shared across runtimes.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const length =
    (encoded.length / 4) * 3 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  if (length < 33 || length > MAX_THEME_IMAGE_BYTES) return false;
  const bytes = new Uint8Array(length);
  for (let i = 0, j = 0; i < encoded.length; i += 4) {
    const n =
      (alphabet.indexOf(encoded[i]) << 18) |
      (alphabet.indexOf(encoded[i + 1]) << 12) |
      (Math.max(0, alphabet.indexOf(encoded[i + 2])) << 6) |
      Math.max(0, alphabet.indexOf(encoded[i + 3]));
    bytes[j++] = n >> 16;
    if (j < length) bytes[j++] = n >> 8;
    if (j < length) bytes[j++] = n;
  }
  if (String.fromCharCode(...bytes.subarray(0, 16)) !== "\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
    return false;
  const view = new DataView(bytes.buffer);
  const width = view.getUint32(16),
    height = view.getUint32(20);
  if (!width || !height || width > 1600 || height > 1600) return false;
  let hasPixels = false;
  for (let offset = 8; offset + 12 <= length;) {
    const size = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + size;
    if (end > length || ["acTL", "fcTL", "fdAT"].includes(type)) return false;
    if (type === "IDAT") hasPixels = true;
    if (type === "IEND") return hasPixels && size === 0 && end === length;
    offset = end;
  }
  return false;
}

export const personalThemeSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().trim().min(1).max(60),
  scheme: z.enum(["dark", "light"]),
  colors: z.strictObject({
    background: hex,
    surface: hex,
    text: hex,
    primary: hex,
    accent: hex,
    ornament: hex,
  }),
  typography: z.strictObject({
    body: fontSchema,
    heading: fontSchema,
    narrative: fontSchema,
    scale: bounded(90, 150),
  }),
  background: z
    .strictObject({
      mode: z.enum(["solid", "gradient", "image"]),
      color: hex,
      angle: bounded(0, 360),
      image: z.string().refine(isBoundedPng, "Use a bounded PNG image").nullable(),
      opacity: bounded(0, 100),
      blur: bounded(0, 12),
      position: z.enum(["center", "top", "bottom"]),
    })
    .refine((value) => value.mode !== "image" || value.image !== null, "An image is required"),
  effects: z.strictObject({
    radius: bounded(0, 24),
    glow: bounded(0, 100),
    shadow: bounded(0, 100),
    density: bounded(75, 150),
    border: bounded(1, 3),
    panelOpacity: bounded(60, 100),
  }),
});
export type PersonalTheme = z.infer<typeof personalThemeSchema>;

export const themeAccessibilitySchema = z.strictObject({
  highContrast: z.boolean(),
  reducedMotion: z.boolean(),
  lowStimulation: z.boolean(),
  textScale: bounded(100, 200),
});
export type ThemeAccessibility = z.infer<typeof themeAccessibilitySchema>;
export const defaultThemeAccessibility: ThemeAccessibility = {
  highContrast: false,
  reducedMotion: false,
  lowStimulation: false,
  textScale: 100,
};

export const themeLibrarySchema = z
  .strictObject({
    version: z.literal(1),
    activeId: z.string().max(80),
    custom: z
      .array(
        z.strictObject({
          id: z.string().regex(/^custom-[a-z0-9-]{1,64}$/),
          theme: personalThemeSchema,
        }),
      )
      .max(MAX_THEMES),
    accessibility: themeAccessibilitySchema,
  })
  .refine(
    (library) => new Set(library.custom.map((entry) => entry.id)).size === library.custom.length,
    "Duplicate theme IDs",
  );
export type ThemeLibrary = z.infer<typeof themeLibrarySchema>;

export function parseThemeDocument(raw: string): PersonalTheme {
  if (raw.length > MAX_THEME_DOCUMENT_CHARS) throw new Error("Theme document exceeds size limit");
  return personalThemeSchema.parse(JSON.parse(raw));
}
