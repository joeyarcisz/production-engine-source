/**
 * Which stored files may open in the browser tab on this app's own origin.
 *
 * Anything served from production-engine.com runs with the viewer's session
 * if it can run at all. A raster image, a PDF, video, audio and plain text
 * cannot execute script, so those may open inline. SVG is an image format that
 * carries <script>, and HTML is a page, so both always download, along with
 * every type not named here.
 *
 * A Content-Security-Policy `sandbox` on the response is not enough on its own:
 * proxy.ts sets the CSP on every HTML navigation, and Next keeps the proxy's
 * header over a route's own, so a route-level sandbox can be silently dropped.
 * Content-Disposition is never set by the proxy, so attachment holds.
 */
export const INLINE_SAFE_CONTENT_TYPE =
  /^(image\/(png|jpe?g|gif|webp|avif|heic|heif)|application\/pdf|video\/[\w.+-]+|audio\/[\w.+-]+|text\/(plain|markdown))(\s*;.*)?$/i;

export function isInlineSafeContentType(contentType: string | null | undefined): boolean {
  return INLINE_SAFE_CONTENT_TYPE.test((contentType ?? "").trim());
}

/** A filename safe to put inside a quoted Content-Disposition value. */
export function dispositionFileName(name: string): string {
  const cleaned = name.replace(/["\\\r\n]/g, "").trim();
  return cleaned || "file";
}
