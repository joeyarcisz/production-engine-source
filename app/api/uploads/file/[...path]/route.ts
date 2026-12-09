import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { logError } from "@/lib/logger";
import { privateBlobAuth } from "@/lib/private-blob";
import { isUploadPathname } from "@/lib/private-blob-paths";
import { dispositionFileName, isInlineSafeContentType } from "@/lib/inline-content-type";

/**
 * Serve a linked upload (lib/private-blob-paths.ts): the logos, board images,
 * location photos, portal assets and other files that used to be public Blob
 * URLs. Production has no BLOB_READ_WRITE_TOKEN, so they now land in the
 * private store and are read back here.
 *
 * Public on purpose, like the public Blob URL it replaces: a logo prints on a
 * call sheet that has no session. The key carries a random id, and only keys
 * under links/<uuid>/ are readable, so nothing else in the private store
 * (W-9s, treatments, review cuts, project files) is reachable through here.
 *
 * The bytes are served from this app's own origin now, not Blob's, so an
 * uploaded SVG or HTML file must not run as a page here: every response is
 * sandboxed, and anything that cannot run script (lib/inline-content-type.ts:
 * raster images, PDF, video, audio, plain text) downloads. SVG downloads too.
 */

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const pathname = path.join("/");
  if (!isUploadPathname("linked", pathname)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const range = request.headers.get("range");
  try {
    const result = await get(pathname, {
      access: "private",
      ...(await privateBlobAuth()),
      headers: range ? { range } : undefined,
    });
    if (!result || result.statusCode !== 200) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const contentType = result.blob.contentType || "application/octet-stream";
    const download = new URL(request.url).searchParams.get("download") === "1";
    const inline = !download && isInlineSafeContentType(contentType);
    const fileName = pathname.split("/").pop() ?? "file";

    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${dispositionFileName(fileName)}"`);
    headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Accept-Ranges", "bytes");
    // The key never changes content, but a link can be to a signed document,
    // so browsers may keep it and shared caches may not.
    headers.set("Cache-Control", "private, max-age=86400");
    const contentLength = result.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);
    const contentRange = result.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);

    return new Response(result.stream, { status: contentRange ? 206 : 200, headers });
  } catch (error) {
    logError({ route: "GET /api/uploads/file/[...path]", pathname }, error);
    return NextResponse.json({ error: "File unavailable" }, { status: 503 });
  }
}
