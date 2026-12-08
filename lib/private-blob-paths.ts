/**
 * The two kinds of browser upload in the private store, told apart by the
 * first path segment. Shared by the browser and the server, so it imports
 * nothing.
 *
 * - `uploads/<uuid>/<name>` (proxied): review cuts and project files. Read
 *   only through a route that checks the session and the row, never by URL.
 * - `links/<uuid>/<name>` (linked): logos, board images, location photos,
 *   portal assets and the other files that used to be public Blob URLs. They
 *   are read through /api/uploads/file/links/..., which serves whoever holds
 *   the link, as the public Blob URL did. The random id is what keeps it
 *   unguessable, and the prefix is what keeps that route away from anything
 *   else in the store.
 */
export type PrivateUploadKind = "proxied" | "linked";

const PREFIX: Record<PrivateUploadKind, string> = { proxied: "uploads", linked: "links" };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const NAME = "[A-Za-z0-9_][A-Za-z0-9._-]{0,119}";

const PATTERN: Record<PrivateUploadKind, RegExp> = {
  proxied: new RegExp(`^uploads/${UUID}/${NAME}$`),
  linked: new RegExp(`^links/${UUID}/${NAME}$`),
};

export const LINKED_UPLOAD_ROUTE = "/api/uploads/file/";

export function safeUploadFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^[.-]+/, "").slice(0, 120);
  return safe || "file";
}

export function uploadPathname(kind: PrivateUploadKind, id: string, fileName: string): string {
  return `${PREFIX[kind]}/${id}/${safeUploadFileName(fileName)}`;
}

export function isUploadPathname(kind: PrivateUploadKind, pathname: string): boolean {
  return PATTERN[kind].test(pathname);
}

/** The same-origin link a linked upload is stored and rendered as. */
export function linkedUploadHref(pathname: string): string {
  return `${LINKED_UPLOAD_ROUTE}${pathname}`;
}

/**
 * The store pathname behind a stored linked-upload link, relative or
 * absolute, or null for anything else (an older public Blob URL, a pasted
 * link). Callers that read or delete bytes use this to reach the store.
 */
export function linkedUploadPathname(url: string | null | undefined): string | null {
  if (!url) return null;
  let path = url;
  if (!url.startsWith("/")) {
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
  }
  if (!path.startsWith(LINKED_UPLOAD_ROUTE)) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(path.slice(LINKED_UPLOAD_ROUTE.length));
  } catch {
    return null;
  }
  return isUploadPathname("linked", pathname) ? pathname : null;
}

/**
 * The private store pathname behind a stored upload URL: a linked upload's
 * link, relative or absolute, or a proxied upload's store URL. Null for
 * anything else (an outside link, an older public Blob URL, a bare string).
 */
export function storedUploadPathname(url: string | null | undefined): string | null {
  if (!url) return null;
  const linked = linkedUploadPathname(url);
  if (linked) return linked;
  try {
    const pathname = decodeURIComponent(new URL(url).pathname.slice(1));
    return isUploadPathname("proxied", pathname) ? pathname : null;
  } catch {
    return null;
  }
}
