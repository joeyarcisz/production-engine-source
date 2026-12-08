import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { getSessionSecret } from "@/lib/session-token";
import { privateBlobAuth } from "@/lib/private-blob";
import { readSearchJson } from "@/lib/search/jev-contract";
import { getMarketplaceDownload, type DownloadSlug } from "./downloads";

export const DOWNLOAD_GRANT_SECONDS = 15 * 60;
const PURPOSE = "marketplace-download";
const BODY_LIMIT = 2048;
const schema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  slug: z.string().refine((slug) => Boolean(getMarketplaceDownload(slug))),
}).strict();

export function downloadBlobKey(slug: DownloadSlug): string {
  return `marketplace/templates/v1/${getMarketplaceDownload(slug)!.filename}`;
}

export async function signDownloadGrant(slug: DownloadSlug, secret = getSessionSecret(), now = Math.floor(Date.now() / 1000)) {
  return new SignJWT({ purpose: PURPOSE, slug })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt(now).setExpirationTime(now + DOWNLOAD_GRANT_SECONDS)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyDownloadGrant(token: string, slug: DownloadSlug, secret = getSessionSecret(), now = Math.floor(Date.now() / 1000)) {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"], typ: "JWT", currentDate: new Date(now * 1000),
      requiredClaims: ["exp", "iat"],
    });
    return payload.purpose === PURPOSE && payload.slug === slug &&
      typeof payload.iat === "number" && payload.iat <= now &&
      typeof payload.exp === "number" && payload.exp - payload.iat === DOWNLOAD_GRANT_SECONDS;
  } catch { return false; }
}

async function readPdf(slug: DownloadSlug) {
  const { get } = await import("@vercel/blob");
  const result = await get(downloadBlobKey(slug), { access: "private", ...(await privateBlobAuth()) });
  if (!result || result.statusCode !== 200) return null;
  return result.stream;
}

async function captureLead(email: string, slug: DownloadSlug) {
  const { prisma } = await import("@/lib/prisma");
  await prisma.marketingLead.create({ data: { email, source: `marketplace_download:${slug}` } });
}

async function throttle() {
  const { rateLimitGuard } = await import("@/lib/rate-limit");
  return rateLimitGuard({ action: "marketplace_download", windowMs: 15 * 60 * 1000, maxRequests: 10 });
}

// Narrow injection points let tests prove failures cannot unlock or capture.
const defaults = { readPdf, captureLead, throttle, secret: getSessionSecret };
type Dependencies = typeof defaults;
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: PRIVATE_HEADERS });
}

export async function captureDownload(request: Request, deps: Dependencies = defaults): Promise<Response> {
  const origin = new URL(request.url);
  origin.host = request.headers.get("host") ?? origin.host;
  if (request.headers.get("origin") !== origin.origin || request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "Submit the form from this site." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return json({ error: "Send a JSON form." }, 415);
  }
  try {
    const guard = await deps.throttle();
    if (guard.blocked) return guard.response;
    if (Number(request.headers.get("content-length")) > BODY_LIMIT) return json({ error: "The form is too large." }, 413);
    let input: unknown;
    try { input = await readSearchJson(request, BODY_LIMIT); }
    catch (error) {
      return json({ error: "Enter a valid email and select a template." }, error instanceof Error && error.message === "search_body_too_large" ? 413 : 400);
    }
    const parsed = schema.safeParse(input);
    if (!parsed.success) return json({ error: "Enter a valid email and select a template." }, 400);
    const { email } = parsed.data;
    const slug = parsed.data.slug as DownloadSlug;
    // Check signing and actual private file access before collecting an email.
    const secret = deps.secret();
    const stream = await deps.readPdf(slug);
    if (!stream) return json({ error: "This PDF is unavailable. Please try again later." }, 503);
    await stream.cancel();
    await deps.captureLead(email, slug);
    const token = await signDownloadGrant(slug, secret);
    return json({ downloadUrl: `/api/marketing/downloads/${slug}?grant=${encodeURIComponent(token)}`, expiresIn: DOWNLOAD_GRANT_SECONDS });
  } catch {
    return json({ error: "We could not prepare your download. Please try again." }, 503);
  }
}

export async function serveDownload(request: Request, slug: string, deps: Pick<Dependencies, "readPdf" | "secret"> = defaults): Promise<Response> {
  const entry = getMarketplaceDownload(slug);
  if (!entry) return json({ error: "Template not found." }, 404);
  try {
    const token = new URL(request.url).searchParams.get("grant") ?? "";
    if (token.length > 2048 || !await verifyDownloadGrant(token, entry.slug, deps.secret())) {
      return json({ error: "This download link is invalid or expired. Return to the template page and submit your email again." }, 403);
    }
    const stream = await deps.readPdf(entry.slug);
    if (!stream) return json({ error: "This PDF is unavailable. Please try again later." }, 503);
    return new Response(stream, { headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${entry.filename}"`,
      "X-Content-Type-Options": "nosniff",
    } });
  } catch { return json({ error: "This PDF is unavailable. Please try again later." }, 503); }
}
