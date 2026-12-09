import { get } from "@vercel/blob";
import { privateBlobAuth } from "@/lib/private-blob";

function escapeAttribute(value: string) { return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"); }
/**
 * A proposal is a document, not an app. Any member can attach the project's
 * proposal file, and it opens under the owner's session on /app, so its
 * scripts must never be trusted: <style> blocks get the request nonce so the
 * layout renders, and every <script> is removed outright. A script left in
 * would already be blocked by the workspace CSP (it carries no nonce), and
 * removing it keeps that true even if the policy ever loosens. The proposals
 * this app ships (public/example-project/*) carry no scripts.
 */
export function stripProposalScripts(html: string): string {
  // Repeat until nothing changes: one pass over "<scr<script>ipt>" would
  // stitch a fresh <script> tag together out of the pieces around it.
  let current = html;
  for (let pass = 0; pass < 20; pass += 1) {
    const next = current
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<\/?script\b[^>]*>/gi, "");
    if (next === current) return next;
    current = next;
  }
  return current.replace(/<\/?script/gi, "");
}

export function applyProposalNonce(html: string, nonce: string | null): string {
  const withoutScripts = stripProposalScripts(html);
  if (!nonce) return withoutScripts;
  const safe = escapeAttribute(nonce);
  return withoutScripts.replace(/<style(?![^>]*\bnonce=)([^>]*)>/gi, `<style nonce="${safe}"$1>`);
}

/** Proposals the app ships with its example jobs, served from public/. */
const EXAMPLE_PROPOSAL_PATH = /^\/example-project\/[a-z0-9-]+\/[a-z0-9-]+\.html$/;

/**
 * Reads the proposal source from one of two places and nowhere else: the
 * private Blob store, or an example proposal this app serves from its own
 * public folder. A file row can hold any outside link a member typed in, and
 * the server must never fetch that on their behalf (it would reach internal
 * addresses and hand the response back).
 */
export async function readProposalBlob(blobUrl: string, requestUrl: string): Promise<string | null> {
  if (blobUrl.startsWith("/")) {
    if (!EXAMPLE_PROPOSAL_PATH.test(blobUrl)) return null;
    const response = await fetch(new URL(blobUrl, requestUrl), { cache: "no-store", redirect: "error" });
    return response.ok ? response.text() : null;
  }
  try {
    const result = await get(blobUrl, { access: "private", ...(await privateBlobAuth()) });
    if (!result || result.statusCode === 304) return null;
    return new Response(result.stream).text();
  } catch {
    return null;
  }
}

