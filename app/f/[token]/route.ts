/**
 * One project file, opened by a link and no login.
 *
 * The donor serves this from a public GET on the file's own cuid, and PE's
 * copy of that route is session-gated with a note saying the no-login link
 * returns when a public-token seam for project files lands. It has, in
 * lib/public-tokens.ts, so this is the surface that note promised.
 *
 * The route reads exactly like /library/[token], because it is the same
 * problem: resolve a workspace from an unguessable token outside any tenant
 * scope, then re-enter that scope and read everything else again. The blob is
 * private and is streamed through the server; the link never exposes a blob
 * URL, so copying one out of the network tab gets nothing that outlives the
 * share.
 */
import { prisma } from "@/lib/prisma";
import { resolveProjectFileShareToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";

const NOTICE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  // proxy.ts leaves /f/ responses to set their own CSP. The notice page is
  // static, escaped text with one inline <style>, so it needs nothing else.
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
} as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function noticePage(companyName: string, heading: string, message: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive,nosnippet"><title>${escapeHtml(heading)}</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#090909;color:#eee;font-family:Inter,ui-sans-serif,system-ui,sans-serif}.card{max-width:520px;text-align:center;border:1px solid #292929;padding:40px;background:#111}h1{margin:0 0 14px;font-size:24px;letter-spacing:.06em;text-transform:uppercase}p{margin:0;color:#aaa;line-height:1.65}.brand{margin-top:30px;color:#777;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase}</style></head><body><main class="card"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p><div class="brand">${escapeHtml(companyName)}</div></main></body></html>`;
}

function notice(companyName: string, heading: string, message: string, status: number) {
  return new Response(noticePage(companyName, heading, message), {
    status,
    headers: NOTICE_HEADERS,
  });
}

async function getSharedFile(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const resolved = await resolveProjectFileShareToken(token);
  if (!resolved) {
    return notice(
      "Production Engine",
      "Link not found",
      "This file link is not valid. Please request a new one.",
      404,
    );
  }

  return withTenant({ tenantId: resolved.tenantId }, async () => {
    const now = new Date();
    const [share, config] = await Promise.all([
      prisma.projectFileShare.findFirst({
        where: { id: resolved.shareId },
        include: {
          projectFile: { select: { id: true, fileName: true, blobUrl: true } },
        },
      }),
      prisma.tenantConfig.findFirst({ select: { companyName: true } }),
    ]);
    const companyName = config?.companyName?.trim() || "Production Engine";

    if (!share || share.projectFileId !== resolved.projectFileId) {
      return notice(
        companyName,
        "Link not found",
        "This file link is not valid. Please request a new one.",
        404,
      );
    }

    // Expired and revoked get one answer. Which of the two it was says
    // something about what the workspace did with a file the reader no longer
    // has access to, and that is not theirs to learn from a 410 body.
    if (share.revokedAt || (share.expiresAt && share.expiresAt <= now)) {
      return notice(
        companyName,
        "Link unavailable",
        "This file link has expired or been revoked. Please request a new one.",
        410,
      );
    }

    // Atomic and lifecycle-conditional, the same as /library/[token]: a revoke
    // landing between the read above and here must not be counted as a valid
    // open, and no read-modify-write loses a count.
    const tracked = await prisma.projectFileShare.updateMany({
      where: {
        id: share.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      data: { viewCount: { increment: 1 }, lastViewedAt: now },
    });
    if (tracked.count !== 1) {
      return notice(
        companyName,
        "Link unavailable",
        "This file link has expired or been revoked. Please request a new one.",
        410,
      );
    }

    // `download=1` matches the in-app proxy's own parameter, so the two paths
    // to the same file behave the same way.
    const download = new URL(request.url).searchParams.get("download") === "1";
    return streamPrivateBlob(share.projectFile.blobUrl, "GET /f/[token]", {
      ...(download ? { fileName: share.projectFile.fileName } : {}),
    });
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    return await getSharedFile(request, context);
  } catch (error) {
    logError({ route: "GET /f/[token]" }, error);
    return notice(
      "Production Engine",
      "Something went wrong",
      "We could not load this file. Please try again shortly.",
      500,
    );
  }
}
