import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import {
  extractReceipt,
  receiptDraftSchema,
  type ReceiptBudgetLineOption,
} from "@/lib/receipt-extraction";
import { ModelCallError } from "@/lib/ai/model-call";
import { privateBlobAuth } from "@/lib/private-blob";
import { linkedUploadPathname } from "@/lib/private-blob-paths";

/**
 * The file has already been uploaded to Vercel Blob by the client (the same
 * `upload()` client-upload flow FileUpload.tsx and /api/uploads already use
 * elsewhere in this app); this route only reads it back to run AI extraction
 * against it. Restricting the fetch to Vercel Blob's own storage hosts is
 * what keeps a client-supplied URL from turning this into an open fetch
 * proxy (SSRF): only a blob this app itself just produced can be read here.
 *
 * A receipt uploaded now arrives as its same-origin link
 * (/api/uploads/file/links/..., lib/private-blob-paths.ts). That one is read
 * straight from the private store by pathname, never fetched, so the host
 * rule below only governs older public Blob URLs.
 */
const BLOB_HOST_PATTERN = /\.public\.blob\.vercel-storage\.com$/i;
const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

async function readLinkedReceipt(pathname: string): Promise<Response> {
  const { get } = await import("@vercel/blob");
  const result = await get(pathname, { access: "private", ...(await privateBlobAuth()) });
  if (!result || result.statusCode !== 200) return new Response(null, { status: 404 });
  const length = result.headers.get("content-length");
  return new Response(result.stream, { headers: length ? { "content-length": length } : {} });
}

const extractSchema = z.object({
  url: z.string().trim().min(1).max(2000),
  fileName: z.string().trim().max(200).optional(),
  mediaType: z.string().trim().min(1).max(200),
});

const emptyDraft = receiptDraftSchema.parse({
  vendorName: null,
  totalCents: null,
  date: null,
  description: null,
  suggestedBudgetLineItemId: null,
  confidence: 0,
});

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id: projectId } = await params;
    const body = extractSchema.parse(await request.json());

    const linkedPathname = linkedUploadPathname(body.url);
    let parsedUrl: URL | null = null;
    if (!linkedPathname) {
      try {
        parsedUrl = new URL(body.url);
      } catch {
        return NextResponse.json({ error: "Invalid receipt URL" }, { status: 400 });
      }
      if (parsedUrl.protocol !== "https:" || !BLOB_HOST_PATTERN.test(parsedUrl.hostname)) {
        return NextResponse.json(
          { error: "The receipt must come from this workspace's own upload." },
          { status: 400 },
        );
      }
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const budget = await prisma.projectBudget.findFirst({
      where: { projectId },
      select: {
        lineItems: { select: { id: true, category: true, description: true } },
      },
    });
    const budgetLines: ReceiptBudgetLineOption[] = budget?.lineItems ?? [];

    let bytes: Uint8Array;
    try {
      const response = linkedPathname
        ? await readLinkedReceipt(linkedPathname)
        : await fetch(parsedUrl!.toString());
      if (!response.ok) {
        return NextResponse.json(
          { error: "Could not read the uploaded receipt. Try uploading again." },
          { status: 400 },
        );
      }
      const contentLength = Number(response.headers.get("content-length") || "0");
      if (contentLength > MAX_RECEIPT_BYTES) {
        return NextResponse.json(
          { error: "That receipt file is too large." },
          { status: 400 },
        );
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_RECEIPT_BYTES) {
        return NextResponse.json(
          { error: "That receipt file is too large." },
          { status: 400 },
        );
      }
      bytes = new Uint8Array(buffer);
    } catch (fetchError) {
      logError(
        { route: "POST /api/production/projects/[id]/receipts/extract" },
        fetchError,
      );
      return NextResponse.json(
        {
          error: "Could not read the uploaded receipt. Try uploading again.",
          draft: emptyDraft,
        },
        { status: 502 },
      );
    }

    try {
      const { draft, raw, diagnostics } = await extractReceipt({
        bytes,
        filename: body.fileName || "receipt",
        mediaType: body.mediaType,
        budgetLines,
      });
      return NextResponse.json({
        draft,
        aiExtracted: raw,
        diagnostics: { model: diagnostics.model, attempts: diagnostics.attempts },
        receiptUrl: body.url,
      });
    } catch (aiError) {
      // AI failure is honest, not fatal: the form still works manually. The
      // caller shows this as "AI could not read this receipt" and lets the
      // producer fill the fields in by hand, receiptUrl included so the
      // upload itself is never lost.
      logError(
        { route: "POST /api/production/projects/[id]/receipts/extract" },
        aiError,
      );
      return NextResponse.json({
        draft: emptyDraft,
        aiExtracted: null,
        aiFailed: true,
        aiError:
          aiError instanceof ModelCallError
            ? "AI could not read this receipt. Fill the fields in by hand."
            : "AI could not read this receipt. Fill the fields in by hand.",
        receiptUrl: body.url,
      });
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: zodMessage(error, "Invalid receipt upload") },
        { status: 400 },
      );
    }
    logError(
      { route: "POST /api/production/projects/[id]/receipts/extract" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
