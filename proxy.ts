/**
 * Session middleware (native auth, owner decision 2026-07-09: no Clerk).
 *
 * Named proxy.ts per the Next.js 16 convention (the rename of Next's default
 * middleware file). Runs on the Edge runtime, so it verifies the signed
 * pe_session cookie with Web Crypto only (lib/session-token.ts), no Node
 * APIs, no third-party auth service.
 *
 * Edge check = fast rejection + redirect UX. The real enforcement lives at
 * the request seam (lib/app-auth.ts): every tenant read re-verifies the
 * membership row inside the tenant scope, so this layer failing open would
 * still not expose tenant data.
 *
 * Public routes (marketing, estimator demo, the public estimate approval
 * pages, webhooks, and the auth endpoints themselves) are never protected.
 *
 * It also mints the per-request correlation id. This is the only layer every
 * request passes through, authenticated or not, so it is the only place an id
 * can be assigned exactly once. It goes inbound on x-request-id (the request
 * seams read it into AsyncLocalStorage, and every log line and monitoring
 * event carries it) and outbound on x-request-id (so whoever saw the failure
 * can quote it). Minting only, no auth decision depends on it.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  getSessionSecret,
  verifySessionToken,
} from "./lib/session-token";
import {
  REQUEST_ID_HEADER,
  newRequestId,
  normalizeRequestId,
} from "./lib/observability/request-id";
import { demoEmbedTarget } from "./app/demo/cal-embed";

const PROTECTED = [/^\/app(\/|$)/, /^\/api\/app(\/|$)/, /^\/platform(\/|$)/];

function isProtected(pathname: string): boolean {
  if (pathname === "/app/forgot-password") return false;
  return PROTECTED.some((re) => re.test(pathname));
}

/**
 * A React Server Component layout is never told which URL it is rendering, so
 * the section gate in app/app/layout.tsx cannot see the path on its own. This
 * header is how it finds out.
 *
 * It is set on the REQUEST, not the response, so it is not something a browser
 * can send: Next strips and re-adds request headers set here, and the value the
 * layout reads is whatever this function wrote. The layout still fails closed
 * when the header is absent, so a matcher change cannot quietly open a section.
 */
export const PATHNAME_HEADER = "x-pe-pathname";

// ── Content Security Policy ────────────────────────────────────────────────
//
// The app had no CSP at all: an injected script on any surface could read the
// DOM of a signed-in workspace and beacon it anywhere. script-src here carries
// no 'unsafe-inline', so every inline <script> has to present the per-request
// nonce (lib/csp-nonce.ts) or the browser drops it.

// sha256 of the stylesheet sonner appends to <head> as a bare <style> element
// at import time (node_modules/sonner/dist/index.mjs, __insertCSS). That element
// carries no nonce, so a nonce-only style policy blocks it and every toast in
// the workspace renders unstyled at position: static, below the fold.
//
// The functional fix is the `import "sonner/dist/styles.css"` in the workspace
// layout, which ships the same rules in the Next CSS chunk under 'self'. This
// hash exists so the runtime injection stops logging a violation on every page
// load, which is exactly the kind of console noise that gets filtered as
// "known" and then hides a real block.
const SONNER_STYLE_SHA256 =
  "'sha256-CIxDM5jnsGiKqXs2v7NKCY5MzdR9gu6TtiMJrDw29AY='";

// sha256 of the empty string. __insertCSS appends the <style> element BEFORE it
// sets the text, so the browser evaluates it twice: once empty (blocked) and
// once full (allowed by the hash above). Allowing an empty stylesheet grants
// nothing, since the hash only ever matches content that is exactly zero bytes.
const EMPTY_STYLE_SHA256 =
  "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";

// sha256 of the <style> element the Google Drive Picker (apis.google.com
// api.js, picker module) appends to <head> with no nonce. Blocked, the picker
// dialog renders unstyled: an invisible white overlay covers the page, the
// dialog has no size and its buttons stay hidden, so Integrations freezes.
// Measured in Safari on production 2026-09-22. If Google changes that CSS the
// hash stops matching and the freeze returns; the console names the new hash.
const GOOGLE_PICKER_STYLE_SHA256 =
  "'sha256-O5RJqRuy+/mksltO9mWs9LuNKQs/41ZS8QoMC9SP/Fg='";

function isHtmlDocumentRequest(request: NextRequest): boolean {
  return request.headers.get("accept")?.includes("text/html") ?? false;
}

/**
 * Pages that get the strict nonce policy instead of the marketing one.
 *
 * Two different reasons land here. `/app` and `/platform` are the signed-in
 * workspace, which is where a stolen session actually costs. `/blog` is public,
 * but it renders customer-authored HTML from BlogPost.contentHtml with
 * dangerouslySetInnerHTML: the marketing policy carries 'unsafe-inline' for
 * script-src (static prerenders cannot hold a per-request nonce), so serving
 * post bodies under it would execute any <script> an author pasted into a post,
 * on this origin. Blog pages read the database per request and are dynamic
 * anyway, so they can carry a nonce, and under a nonce the browser ignores
 * 'unsafe-inline' and drops the injected script. That is the enforcement;
 * lib/blog.ts `sanitizePostHtml` is the second layer, not the first.
 */
function isWorkspaceDocumentRequest(request: NextRequest): boolean {
  const { pathname } = request.nextUrl;
  return (
    isHtmlDocumentRequest(request) &&
    (pathname === "/app" ||
      pathname.startsWith("/app/") ||
      pathname === "/platform" ||
      pathname.startsWith("/platform/") ||
      pathname === "/blog" ||
      pathname.startsWith("/blog/")) &&
    !pathname.startsWith("/api/")
  );
}

/**
 * The Pre-Pro studio is embedded in a project's Creative section from whatever
 * origin PRE_PRO_STUDIO_ORIGIN names. Absent env, no frame allowance is added.
 */
function preProStudioFrameSrc(): string[] {
  const origin = process.env.PRE_PRO_STUDIO_ORIGIN?.replace(/\/$/, "").trim();
  if (!origin) return [];
  try {
    return [new URL(origin).origin];
  } catch {
    return [];
  }
}

/** Sources one public page needs on top of the shared public policy. */
interface PublicCspExtras {
  script: string[];
  font: string[];
  frame: string[];
}

const NO_EXTRAS: PublicCspExtras = { script: [], font: [], frame: [] };

/**
 * /demo mounts the cal.com calendar inline (app/demo/CalBookingPanel.tsx).
 * Without this allowance the policy refuses the embed script, and every
 * visitor gets the "calendar did not load" note instead of a calendar.
 *
 * Only /demo carries it, and only for the origin demoEmbedTarget() returns,
 * which lib/marketing-booking.ts has already checked is https on cal.com or a
 * cal.com subdomain. An unset or invalid booking URL adds nothing.
 */
function demoCalendarSrc(pathname: string): PublicCspExtras {
  if (pathname !== "/demo") return NO_EXTRAS;
  const target = demoEmbedTarget();
  if (!target) return NO_EXTRAS;
  return {
    script: [target.origin],
    // embed.js declares Cal's own face for the loader it draws on our page.
    font: [target.origin],
    // Measured 2026-09-24: with the booking URL on cal.com itself, embed.js
    // loads from cal.com but frames the booking page from app.cal.com.
    frame:
      target.origin === "https://cal.com"
        ? [target.origin, "https://app.cal.com"]
        : [target.origin],
  };
}

const POSTHOG_HOST = (
  process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com"
).replace(/\/$/, "");

/**
 * Public marketing, the estimator, the portal, and every public token page
 * (/d, /sl, /tcs, /w9, /treatment).
 *
 * style-src still allows 'unsafe-inline'. Tailwind v4's inline theme and the
 * Next streaming style chunks on these pages would need a coordinated nonce
 * pass across every server component to flip, and a blocked stylesheet on the
 * marketing site is a visibly broken page rather than a contained failure.
 *
 * `extras` is the /demo calendar allowance above, empty on every other page.
 */
function buildPublicCsp(
  isDevelopment: boolean,
  extras: PublicCspExtras,
): string {
  return [
    "default-src 'self'",
    [
      "script-src",
      "'self'",
      // 'unsafe-inline', not a nonce, and this is a deliberate limit rather
      // than an oversight.
      //
      // The marketing pages are static prerenders. Their HTML is generated at
      // build time, so Next cannot stamp a per-request nonce on the inline
      // bootstrap scripts it injects for hydration, and a nonce in the policy
      // makes the browser IGNORE 'unsafe-inline', which blocks those scripts
      // and leaves the landing page as dead HTML (React error #412, verified).
      // The only ways out are to make every marketing page dynamic, paying a
      // server render on each cold visit for the page whose whole job is to
      // load fast, or to allow inline here.
      //
      // What that costs: script injection on a public page is not contained by
      // script-src. What still holds: object-src, base-uri, form-action,
      // frame-ancestors, and a connect-src that names its destinations. The
      // WORKSPACE policy below is the strict one, and it is where a session
      // actually lives.
      "'unsafe-inline'",
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
      "https://va.vercel-scripts.com",
      "https://vercel.live",
      ...extras.script,
    ].join(" "),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    ["font-src", "'self'", "data:", ...extras.font].join(" "),
    "img-src 'self' data: blob: https:",
    "media-src 'self' https: blob:",
    [
      "connect-src",
      "'self'",
      "https:",
      "wss:",
      ...(isDevelopment ? ["ws:"] : []),
      POSTHOG_HOST,
      "https://va.vercel-scripts.com",
      "https://vitals.vercel-insights.com",
    ].join(" "),
    [
      "frame-src",
      "'self'",
      "https://www.youtube.com",
      "https://player.vimeo.com",
      "https://vercel.live",
      ...extras.frame,
    ].join(" "),
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

/**
 * The signed-in workspace. Stricter than public in two ways: styles are
 * nonce-and-hash rather than 'unsafe-inline', and the frame allowance carries
 * the Pre-Pro studio origin.
 */
function buildWorkspaceCsp(nonce: string, isDevelopment: boolean): string {
  return [
    "default-src 'self'",
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      ...(isDevelopment ? ["'unsafe-eval'"] : []),
      "https://va.vercel-scripts.com",
      "https://vercel.live",
      // The Google Drive Picker on Integrations loads its script from here.
      "https://apis.google.com",
      // Plaid Link (Connect bank on Integrations) loads its script from here.
      "https://cdn.plaid.com",
    ].join(" "),
    "script-src-attr 'none'",
    [
      "style-src",
      "'self'",
      ...(isDevelopment ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`]),
    ].join(" "),
    // style-src-elem governs <style> elements and <link rel="stylesheet">.
    // Declaring it means style-src no longer applies to them, so it repeats
    // 'self' and the nonce and adds the two sonner hashes. Everything the
    // nonce-only style-src allowed is still allowed here.
    [
      "style-src-elem",
      "'self'",
      ...(isDevelopment
        ? ["'unsafe-inline'"]
        : [
            `'nonce-${nonce}'`,
            SONNER_STYLE_SHA256,
            EMPTY_STYLE_SHA256,
            GOOGLE_PICKER_STYLE_SHA256,
          ]),
    ].join(" "),
    // React and Tailwind both write element style attributes at runtime, and
    // an attribute cannot carry a nonce. This is the one inline allowance that
    // survives, and it grants no script execution.
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' https: blob:",
    [
      "connect-src",
      "'self'",
      "https:",
      "wss:",
      ...(isDevelopment ? ["ws:"] : []),
      POSTHOG_HOST,
      "https://va.vercel-scripts.com",
    ].join(" "),
    [
      "frame-src",
      "'self'",
      "https://www.youtube.com",
      "https://player.vimeo.com",
      "https://vercel.live",
      // The Google Drive Picker renders in a frame served from here.
      "https://docs.google.com",
      // Plaid Link renders its bank sign-in in a frame served from here.
      "https://cdn.plaid.com",
      ...preProStudioFrameSrc(),
    ].join(" "),
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

/**
 * The policy for this request, and the nonce it references, or null when the
 * request is not an HTML document (an API call, a data fetch, an image
 * handler). `nonce` is null on the public surface, which has none.
 */
/**
 * Routes that set their own, stricter Content-Security-Policy. Next keeps a
 * header the proxy set over the same header from the route, so a proxy CSP on
 * these responses would silently replace a sandbox or `script-src 'none'` with
 * the looser public policy. The proxy leaves the CSP to the route here:
 *
 * - /library/<token> and the in-app document preview serve customer-authored
 *   HTML under `script-src 'none'` (lib/company-documents.ts);
 * - /api/uploads/file/... and the /api/.../content and /api/.../file streams
 *   (lib/blob-proxy.ts) serve uploaded files under a sandbox;
 * - /f/<token> streams through lib/blob-proxy.ts, and its notice page carries
 *   its own policy.
 */
const ROUTE_OWNED_CSP: readonly RegExp[] = [
  /^\/library\/[^/]+$/,
  /^\/api\/library\/documents\/[^/]+\/preview$/,
  /^\/api\/uploads\/file\//,
  /^\/api\/.+\/(content|file)$/,
  /^\/f\/[^/]+$/,
];

function routeOwnsCsp(pathname: string): boolean {
  return ROUTE_OWNED_CSP.some((pattern) => pattern.test(pathname));
}

function cspForRequest(
  request: NextRequest,
): { nonce: string | null; csp: string } | null {
  if (!isHtmlDocumentRequest(request)) return null;
  if (routeOwnsCsp(request.nextUrl.pathname)) return null;
  const isDevelopment = process.env.NODE_ENV === "development";
  if (!isWorkspaceDocumentRequest(request)) {
    return {
      nonce: null,
      csp: buildPublicCsp(
        isDevelopment,
        demoCalendarSrc(request.nextUrl.pathname),
      ),
    };
  }
  // Minted per request: a reused nonce is the same as no nonce.
  const nonce = btoa(crypto.randomUUID());
  return { nonce, csp: buildWorkspaceCsp(nonce, isDevelopment) };
}

/**
 * Baseline security headers, applied to every response this proxy hands back
 * (protected, public, redirect, and API-denied alike). None of these are set
 * anywhere else: next.config.ts has no `headers()` export and vercel.json
 * carries no header rules, so this is the only place they can be added
 * without duplicating or contradicting another config.
 *
 * X-Frame-Options is SAMEORIGIN, not DENY: app/app/library/[id]/page.tsx
 * legitimately iframes /api/library/documents/[id]/preview on this same
 * origin, and DENY would block that frame along with any clickjacking
 * attempt. This matches frame-ancestors 'self', already the strictest value
 * either CSP policy above carries for the same reason.
 */
function applySecurityHeaders(headers: Headers): void {
  headers.set(
    "Strict-Transport-Security",
    "max-age=63072000; includeSubDomains; preload",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
}

/**
 * Continues the request with the correlation id readable downstream and echoed
 * to the caller. An inbound id is reused only when it is a plain bounded token,
 * so a client cannot inject arbitrary text into log lines.
 */
function proceed(
  request: NextRequest,
  requestId: string,
  pathname?: string,
): NextResponse {
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  if (pathname !== undefined) headers.set(PATHNAME_HEADER, pathname);
  // The nonce goes on the REQUEST so server components can read it back
  // through lib/csp-nonce.ts, and the policy goes on the RESPONSE where the
  // browser enforces it. Both are set here so every exit that continues the
  // request is covered by construction rather than by remembering to.
  const policy = cspForRequest(request);
  if (policy) {
    if (policy.nonce) headers.set("x-nonce", policy.nonce);
    // Next reads the nonce back OUT of the request's own CSP header and stamps
    // it on the inline bootstrap scripts it injects for streaming and flight
    // data. Without this line those scripts carry no nonce, the browser drops
    // all four of them, and hydration dies with React error #412: every
    // workspace page renders as static HTML with no interactivity. The x-nonce
    // header above is for our own server components; this one is for Next.
    headers.set("Content-Security-Policy", policy.csp);
  }
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  if (policy) response.headers.set("Content-Security-Policy", policy.csp);
  applySecurityHeaders(response.headers);
  return response;
}

/**
 * The authenticated protected exit: the one case the section gate runs in, so
 * the one case that gets PATHNAME_HEADER. Widening it would put the header on
 * public requests that have no gate to feed.
 */
function withPathname(request: NextRequest, requestId: string): NextResponse {
  return proceed(request, requestId, request.nextUrl.pathname);
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId =
    normalizeRequestId(request.headers.get(REQUEST_ID_HEADER)) ?? newRequestId();

  if (!isProtected(pathname)) return proceed(request, requestId);

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token
    ? await verifySessionToken(token, getSessionSecret())
    : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      const denied = NextResponse.json(
        { error: "Sign in to continue." },
        { status: 401 },
      );
      denied.headers.set(REQUEST_ID_HEADER, requestId);
      applySecurityHeaders(denied.headers);
      return denied;
    }
    const signIn = request.nextUrl.clone();
    signIn.pathname = "/sign-in";
    signIn.search = "";
    const redirect = NextResponse.redirect(signIn);
    redirect.headers.set(REQUEST_ID_HEADER, requestId);
    applySecurityHeaders(redirect.headers);
    return redirect;
  }

  return withPathname(request, requestId);
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes.
    "/(api|trpc)(.*)",
  ],
};
