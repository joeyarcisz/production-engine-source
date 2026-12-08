import { headers } from "next/headers";

/**
 * Per-request CSP nonce, read from the `x-nonce` header that proxy.ts stamps on
 * every HTML document request (workspace and public surfaces both).
 *
 * Returns `undefined` when called outside a request scope so a caller can
 * render without a nonce attribute rather than throw.
 *
 * Every inline `<script>` on a page must pass this value to its `nonce`
 * attribute or the browser blocks it: script-src carries no 'unsafe-inline'.
 * Server components only: the header does not exist in a client bundle.
 */
export async function getNonce(): Promise<string | undefined> {
  const headerList = await headers();
  return headerList.get("x-nonce") ?? undefined;
}
