import { randomBytes } from "node:crypto";

export const COMPANY_DOCUMENT_CATEGORIES = [
  "Capabilities",
  "Proposal",
  "SOW",
  "Financial",
  "Tax",
  "General",
] as const;

export const COMPANY_DOCUMENT_MAX_HTML_BYTES = 2_000_000;
export const COMPANY_DOCUMENT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type CompanyDocumentShareState = "active" | "revoked" | "expired";

export function companyDocumentShareState(
  share: { revokedAt: Date | null; expiresAt: Date | null },
  now = new Date(),
): CompanyDocumentShareState {
  if (share.revokedAt) return "revoked";
  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export function generateCompanyDocumentShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function companyDocumentShareExpiry(
  option: "7d" | "30d" | "90d" | "never",
  now = new Date(),
): Date | null {
  if (option === "never") return null;
  const days = Number.parseInt(option, 10);
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Company collateral is authored HTML, but it is still untrusted active content.
 * Strip executable/embedding primitives before storage and again before serving.
 * CSP is the second line of defence, not a substitute for this boundary.
 */
const SANITIZE_MAX_PASSES = 8;

export function sanitizeCompanyDocumentHtml(input: string): string {
  // One pass can rebuild what it removes: stripping the inner tag from
  // "<scr<script>ipt>" leaves a working "<script>". Repeat until a pass
  // changes nothing, so the result is a fixed point no pattern matches. The
  // cap bounds the work; anything still changing after it is refused whole.
  // Entity-encoded links (&#106;avascript:) still get past these patterns; the
  // route CSP, script-src 'none', is what stops those.
  let current = input;
  for (let pass = 0; pass < SANITIZE_MAX_PASSES; pass += 1) {
    const next = sanitizeCompanyDocumentHtmlOnce(current);
    if (next === current) return next;
    current = next;
  }
  return "";
}

function sanitizeCompanyDocumentHtmlOnce(input: string): string {
  return input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|iframe|object|embed|applet|form|base|link|meta)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|iframe|object|embed|applet|form|base|link|meta)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(?:srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(href|src|action)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[\s\S]*?\2/gi, "")
    .replace(/url\s*\(\s*(["']?)\s*javascript:[\s\S]*?\1\s*\)/gi, "none");
}

/**
 * `style-src` carries `'self'` as well as `'unsafe-inline'`.
 *
 * `'unsafe-inline'` alone covers a `<style>` block and a `style=` attribute and
 * nothing else: with `default-src 'none'` behind it, an external stylesheet was
 * refused even from this origin. That made the self-hosted font stylesheet
 * (lib/document-local-fonts.ts) unloadable, so a client's document rendered in
 * a fallback face. `'self'` admits stylesheets this app serves and no others;
 * a remote one is still refused, which is the part that matters.
 *
 * `font-src 'self' data:` is unchanged and is what the woff2 files need.
 */
export const COMPANY_DOCUMENT_HTML_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Content-Security-Policy":
    "default-src 'none'; img-src 'self' data: https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
} as const;
