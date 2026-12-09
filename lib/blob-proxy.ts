import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { logWarn } from "./logger";
import { privateBlobAuth } from "./private-blob";
import { linkedUploadPathname } from "./private-blob-paths";
import { dispositionFileName, isInlineSafeContentType } from "@/lib/inline-content-type";

/**
 * Stream a private Vercel Blob through this server, authenticated by the
 * caller's existing route-level auth check.
 *
 * Why this exists: as of the 2026-05-19 audit (SEC P0-1, P0-2, P2-11),
 * portal project files (and, formerly, rental documents in the
 * since-removed rentals feature) moved from access: "public" to
 * access: "private". Private blobs cannot be linked directly; they
 * must be fetched server-side and streamed to the authenticated client.
 * This helper is that stream. Production has no BLOB_READ_WRITE_TOKEN,
 * so the fetch names the private store and its OIDC token explicitly
 * (lib/private-blob.ts).
 *
 * Backward compatibility: any blob row stored before the flip still has
 * access: "public" semantics. We try `get(..., access: "private")` first
 * because new uploads are private; on failure, we fall back to a 302
 * redirect to the raw URL (which still works for public blobs and was
 * the historical behavior). The logWarn surfaces these fallbacks so we
 * can track migration progress.
 *
 * Route: callers must already have validated auth + ownership before
 * reaching this helper. There is no auth here.
 *
 * @param blobUrl - The blob URL stored on the row.
 * @param route - Route identifier for log context.
 * @param opts.fileName - When set, sends Content-Disposition: attachment
 *   so the browser downloads instead of inlining. Use for download
 *   buttons; omit for image/PDF previews that render inline.
 */
export async function streamPrivateBlob(
  blobUrl: string,
  route: string,
  opts: { fileName?: string } = {},
): Promise<Response> {
  try {
    // A linked upload is stored as its same-origin link; read its pathname.
    const target = linkedUploadPathname(blobUrl) ?? blobUrl;
    const result = await get(target, { access: "private", ...(await privateBlobAuth()) });
    if (!result) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }
    if (result.statusCode === 304) {
      // result.headers comes from undici; rebuild as web Headers so
      // the Response constructor accepts it under strict types.
      const passthrough = new Headers();
      for (const [k, v] of result.headers.entries()) {
        passthrough.set(k, v);
      }
      return new Response(null, { status: 304, headers: passthrough });
    }

    const headers = new Headers();
    headers.set(
      "Content-Type",
      result.blob.contentType || "application/octet-stream",
    );
    if (result.blob.size != null) {
      headers.set("Content-Length", String(result.blob.size));
    }
    // No-store: private content must never sit in a shared cache. The
    // proxy is per-request anyway; the underlying blob fetch is cached
    // by the Vercel Blob CDN layer when useCache: true (default).
    headers.set("Cache-Control", "private, no-store");

    // A file opens in the tab only when its type cannot run script (see
    // lib/inline-content-type.ts). An uploaded SVG or HTML file served inline
    // from this origin would run with the viewer's session, including a viewer
    // from another workspace who opened a /f/ share link. Everything else
    // downloads, whether or not the caller asked for a download.
    const contentType = headers.get("Content-Type");
    const inline = !opts.fileName && isInlineSafeContentType(contentType);
    if (!inline) {
      const name =
        opts.fileName ?? (result.blob.pathname.split("/").pop() || "file");
      headers.set(
        "Content-Disposition",
        `attachment; filename="${dispositionFileName(name)}"`,
      );
    }
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    );

    return new Response(result.stream, { status: 200, headers });
  } catch (err) {
    // Old rows uploaded with access: "public" cannot be read with
    // access: "private". Fall back to redirecting to the raw URL so the
    // viewer keeps working during the staged migration. New rows are
    // private; this path will go quiet once old rows expire or get
    // re-uploaded.
    const message = err instanceof Error ? err.message : String(err);
    // A linked upload was never public, so there is no public URL to fall
    // back to (and a relative one cannot be redirected to from here).
    if (linkedUploadPathname(blobUrl)) {
      logWarn({ route, blobUrl }, `Private blob fetch failed: ${message}`);
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }
    logWarn(
      { route, blobUrl },
      `Private blob fetch failed, falling back to public URL: ${message}`,
    );
    return NextResponse.redirect(blobUrl, 302);
  }
}

/**
 * Stream a private video blob with byte-range support, so a <video> element
 * can seek without downloading the whole file first.
 *
 * streamPrivateBlob above always answers 200 with the full body, which is right
 * for a PDF and wrong for a player: without 206 and Content-Range, Safari
 * refuses to play at all and every other browser cannot scrub. The SDK forwards
 * extra request headers and hands back the upstream response headers, so a
 * forwarded Range comes back with the Content-Range we need to relay.
 *
 * There is no public-URL fallback here. A review cut that cannot be read
 * privately answers 404 rather than redirecting a reviewer to a raw URL.
 *
 * Callers must already have validated auth, or a live review link, and ownership.
 */
export async function streamPrivateVideo(
  blobUrl: string,
  request: Request,
  route: string,
  opts: { downloadFileName?: string } = {},
): Promise<Response> {
  const range = request.headers.get("range");
  try {
    const result = await get(linkedUploadPathname(blobUrl) ?? blobUrl, {
      access: "private",
      ...(await privateBlobAuth()),
      headers: range ? { range } : undefined,
    });
    if (!result || result.statusCode !== 200) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 });
    }
    const upstream = result.headers;
    const headers = new Headers();
    headers.set("Content-Type", result.blob.contentType || "application/octet-stream");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "private, no-store");
    const contentLength = upstream.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    const contentRange = upstream.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);
    // Same rule as streamPrivateBlob: a stored file whose type could run
    // script never opens in the tab, even on the review-cut path.
    if (opts.downloadFileName || !isInlineSafeContentType(headers.get("Content-Type"))) {
      const name =
        opts.downloadFileName ?? (result.blob.pathname.split("/").pop() || "file");
      headers.set("Content-Disposition", `attachment; filename="${dispositionFileName(name)}"`);
    }
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(result.stream, { status: contentRange ? 206 : 200, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logWarn({ route, blobUrl }, `Private video fetch failed: ${message}`);
    return NextResponse.json({ error: "Video not found" }, { status: 404 });
  }
}
