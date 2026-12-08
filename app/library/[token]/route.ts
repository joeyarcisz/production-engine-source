import { prisma } from "@/lib/prisma";
import { resolveCompanyDocumentShareToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import {
  COMPANY_DOCUMENT_HTML_HEADERS,
  sanitizeCompanyDocumentHtml,
} from "@/lib/company-documents";
import { withLocalDocumentFonts } from "@/lib/document-local-fonts";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = {
  ...COMPANY_DOCUMENT_HTML_HEADERS,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
} as const;

function htmlResponse(body: string, status: number): Response {
  return new Response(body, { status, headers: PRIVATE_HEADERS });
}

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

async function getLibraryDocument(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const resolved = await resolveCompanyDocumentShareToken(token);
  if (!resolved) {
    return htmlResponse(
      noticePage("Production Engine", "Link not found", "This document link is not valid. Please request a new one."),
      404,
    );
  }

  return withTenant({ tenantId: resolved.tenantId }, async () => {
    const now = new Date();
    const [share, config] = await Promise.all([
      prisma.companyDocumentShare.findFirst({
        where: { id: resolved.shareId, tenantId: resolved.tenantId },
        include: { companyDocument: { select: { id: true, html: true, deletedAt: true } } },
      }),
      prisma.tenantConfig.findFirst({ select: { companyName: true } }),
    ]);
    const companyName = config?.companyName?.trim() || "Production Engine";

    if (!share || share.companyDocumentId !== resolved.companyDocumentId || share.companyDocument.deletedAt) {
      return htmlResponse(
        noticePage(companyName, "Link not found", "This document link is not valid. Please request a new one."),
        404,
      );
    }
    if (share.revokedAt || (share.expiresAt && share.expiresAt <= now)) {
      return htmlResponse(
        noticePage(companyName, "Link unavailable", "This document link has expired or been revoked. Please request a new one."),
        410,
      );
    }

    // Atomic and lifecycle-conditional: a concurrent revoke/expiry cannot be
    // counted as a valid open, and no read-modify-write loses increments.
    const tracked = await prisma.companyDocumentShare.updateMany({
      where: {
        id: share.id,
        tenantId: resolved.tenantId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        companyDocument: { deletedAt: null },
      },
      data: { viewCount: { increment: 1 }, lastViewedAt: now },
    });
    if (tracked.count !== 1) {
      return htmlResponse(
        noticePage(companyName, "Link unavailable", "This document link has expired or been revoked. Please request a new one."),
        410,
      );
    }

    // Sanitize, then restore the typography the sanitizer's <link> strip took
    // away. Order matters: the injected stylesheet is a <link>, so sanitizing
    // after this would remove it again.
    return htmlResponse(
      withLocalDocumentFonts(sanitizeCompanyDocumentHtml(share.companyDocument.html)),
      200,
    );
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    return await getLibraryDocument(request, context);
  } catch (error) {
    logError({ route: "GET /library/[token]" }, error);
    return htmlResponse(
      noticePage("Production Engine", "Something went wrong", "We could not load this document. Please try again shortly."),
      500,
    );
  }
}
