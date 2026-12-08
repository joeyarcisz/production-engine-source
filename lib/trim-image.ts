/**
 * Client-side logo trimming.
 *
 * Client logos render via `object-contain` into a fixed box on the Production
 * Book cover, the per-section letterhead, and the admin preview strip. That
 * holds the *bounding box* constant, not the visible mark: a logo whose canvas
 * carries baked-in padding (transparent margins, or a solid-color plate) renders
 * tiny because object-contain fits the whole padded canvas, not the artwork.
 *
 * The only real fix is to trim the padding out of the pixels before upload, so
 * every stored logo's canvas equals its artwork. Then object-contain produces a
 * consistent visual size across logos, which is the "auto-scale within reason"
 * behavior we want.
 *
 * This runs in the browser (canvas) so the upload flow stays as-is: the trimmed
 * File is what gets handed to Vercel Blob. Existing already-padded assets are
 * handled separately by a one-time backfill.
 *
 * Trimmed classes:
 *   - PNG / WebP: transparent borders (alpha-based) when present, else solid
 *     corner-color borders.
 *   - JPEG: solid corner-color borders (no alpha).
 * Passed through untouched:
 *   - SVG (vector; nothing to rasterize), GIF (animation would be flattened),
 *     non-images, and anything already tight to its edges.
 */

// How close to the reference background a pixel must be to count as "border".
const ALPHA_BORDER_MAX = 16; // alpha <= this is treated as transparent
const COLOR_BORDER_TOL = 18; // per-channel distance from the corner color

// Don't bother re-encoding for a sliver of padding, and never produce a
// degenerate crop.
const MIN_PADDING_PX = 2;
const MIN_CONTENT_PX = 4;

export async function trimImageBorders(file: File): Promise<File> {
  // SSR guard + skip formats we must not rasterize.
  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }
  if (
    !file.type.startsWith("image/") ||
    file.type === "image/svg+xml" ||
    file.type === "image/gif"
  ) {
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file; // decode failed: upload original untouched
  }

  const w = bitmap.width;
  const h = bitmap.height;
  if (!w || !h) {
    bitmap.close?.();
    return file;
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    bitmap.close?.();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();

  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return file; // tainted canvas (shouldn't happen for a local File)
  }

  const at = (x: number, y: number) => (y * w + x) * 4;

  // If any corner is transparent, treat the background as "transparent".
  // Otherwise use the top-left pixel color as the background plate reference.
  const corners: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  const alphaBackground = corners.some(
    ([x, y]) => pixels[at(x, y) + 3] <= ALPHA_BORDER_MAX
  );
  const bgR = pixels[0];
  const bgG = pixels[1];
  const bgB = pixels[2];

  const isBorder = (x: number, y: number): boolean => {
    const i = at(x, y);
    if (alphaBackground) return pixels[i + 3] <= ALPHA_BORDER_MAX;
    return (
      Math.abs(pixels[i] - bgR) <= COLOR_BORDER_TOL &&
      Math.abs(pixels[i + 1] - bgG) <= COLOR_BORDER_TOL &&
      Math.abs(pixels[i + 2] - bgB) <= COLOR_BORDER_TOL
    );
  };

  let top = 0;
  let bottom = h - 1;
  let left = 0;
  let right = w - 1;

  const rowIsBorder = (y: number): boolean => {
    for (let x = 0; x < w; x++) if (!isBorder(x, y)) return false;
    return true;
  };
  const colIsBorder = (x: number): boolean => {
    for (let y = top; y <= bottom; y++) if (!isBorder(x, y)) return false;
    return true;
  };

  while (top < bottom && rowIsBorder(top)) top++;
  while (bottom > top && rowIsBorder(bottom)) bottom--;
  while (left < right && colIsBorder(left)) left++;
  while (right > left && colIsBorder(right)) right--;

  const cw = right - left + 1;
  const ch = bottom - top + 1;

  // Nothing meaningful to trim, or a degenerate result: keep the original.
  if (w - cw < MIN_PADDING_PX && h - ch < MIN_PADDING_PX) return file;
  if (cw < MIN_CONTENT_PX || ch < MIN_CONTENT_PX) return file;

  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  const outCtx = out.getContext("2d");
  if (!outCtx) return file;
  outCtx.drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);

  // Preserve alpha-capable formats; JPEG stays JPEG; otherwise emit PNG.
  const outType =
    file.type === "image/jpeg" || file.type === "image/webp"
      ? file.type
      : "image/png";

  const blob = await new Promise<Blob | null>((resolve) =>
    out.toBlob(resolve, outType, 0.92)
  );
  if (!blob) return file;

  return new File([blob], file.name, {
    type: outType,
    lastModified: file.lastModified,
  });
}
