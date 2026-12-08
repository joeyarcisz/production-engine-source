/**
 * Start a bid.
 *
 * The product's entry point, and deliberately the smallest one that works. GLM's
 * own intake at `/api/scope-engine/briefs` carries staged document uploads,
 * extraction runs, an AI parse step, and a completeness score, because a brief
 * there feeds the scope engine. None of that is on this path: P1-4 is bid-only
 * entry, so a brief here is a container for the bid, not a document to be read.
 * A producer on the phone with an agency needs a title and a client, and the
 * builder does the rest.
 *
 * Three things this route is careful about.
 *
 *   1. `tenantId` comes from the session and nowhere else. The schema is
 *      `.strict()`, so a body carrying `tenantId` is refused by name rather
 *      than accepted and overridden. Two tenants posting the same payload get
 *      two briefs neither can see.
 *   2. The client contact is resolved through `resolveBriefEstimateContact`,
 *      which matches an existing Person or Contact inside this tenant before
 *      creating one. Without a linked contact carrying an email, the approval
 *      send in P1-6 has no recipient and refuses, so collecting it here is what
 *      makes the bid sendable later. It stays optional: a producer commonly
 *      starts a bid before knowing who signs it.
 *   3. `Brief.rawText` is NOT NULL in the schema and holds the client's brief
 *      text. A bid built from a phone call has none, so `notes` is optional and
 *      an absent one stores the empty string. Empty is the honest value. A
 *      placeholder would be a brief nobody wrote.
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireProductApiUser } from "@/lib/prod-co-bid/product-auth";
import {
  adminDateInputSchema,
  normalizeAdminDateInput,
} from "@/lib/admin-date-input";
import { resolveBriefEstimateContact } from "@/lib/estimate-contact-resolution";
import { MAX_PRODUCT_BID_NOTES_LENGTH } from "@/lib/prod-co-bid/intake-autofill";
import { ensureUnassignedClient } from "@/lib/crm";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    title: z.string().min(1).max(200),
    clientName: z.string().max(200).optional(),
    contactName: z.string().max(200).optional(),
    // `.or(z.literal(""))` so an untouched form field is not a validation
    // error. Blank is normalized away below.
    contactEmail: z.string().email().optional().or(z.literal("")),
    contactPhone: z.string().max(40).optional(),
    targetStartDate: adminDateInputSchema.optional(),
    targetEndDate: adminDateInputSchema.optional(),
    // A producer may paste context before dropping a document. Keep both
    // bounded inputs reviewable instead of rejecting the resulting bid.
    notes: z.string().max(MAX_PRODUCT_BID_NOTES_LENGTH).optional(),
    stagedDocumentIds: z.array(z.string()).max(12).optional(),
    extractionRunId: z.string().optional(),
  })
  .strict()
  .refine(
    (data) =>
      !data.targetStartDate ||
      !data.targetEndDate ||
      new Date(data.targetStartDate).getTime() <=
        new Date(data.targetEndDate).getTime(),
    {
      message: "Target start must be on or before target end",
      path: ["targetEndDate"],
    },
  );

function cleaned(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function inputDocumentIdsFromExtractionRun(inputDocuments: unknown) {
  if (!Array.isArray(inputDocuments)) return new Set<string>();
  return new Set(
    inputDocuments.flatMap((document) => {
      if (!document || typeof document !== "object") return [];
      const id = (document as { id?: unknown }).id;
      return typeof id === "string" ? [id] : [];
    }),
  );
}

class IntakeEvidenceAlreadyUsedError extends Error {}

async function POSTInner(request: Request) {
  const auth = await requireProductApiUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", detail: z.treeifyError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;
    const stagedDocumentIds = Array.from(new Set(body.stagedDocumentIds ?? []));
    const hasStagedDocuments = stagedDocumentIds.length > 0;
    const hasExtractionRun = Boolean(body.extractionRunId);
    if (hasStagedDocuments !== hasExtractionRun) {
      return NextResponse.json(
        {
          error:
            "Uploaded documents and their extraction run must be submitted together",
        },
        { status: 400 },
      );
    }
    const now = new Date();
    const stagedDocuments =
      stagedDocumentIds.length > 0
        ? await prisma.intakeStaging.findMany({
            where: {
              id: { in: stagedDocumentIds },
              tenantId: user.tenantId,
              consumedAt: null,
              expiresAt: { gt: now },
            },
          })
        : [];

    if (stagedDocuments.length !== stagedDocumentIds.length) {
      return NextResponse.json(
        { error: "One or more uploaded documents are expired or unavailable" },
        { status: 400 },
      );
    }
    if (
      stagedDocuments.some(
        (document) =>
          !document.filename || !document.mimeType || !document.blobUrl,
      )
    ) {
      return NextResponse.json(
        { error: "One or more uploaded documents are expired or unavailable" },
        { status: 400 },
      );
    }

    const extractionRun = body.extractionRunId
      ? await prisma.intakeExtractionRun.findFirst({
          where: { id: body.extractionRunId, tenantId: user.tenantId },
        })
      : null;

    if (body.extractionRunId && !extractionRun) {
      return NextResponse.json(
        { error: "Document extraction was not found" },
        { status: 400 },
      );
    }

    if (extractionRun) {
      if (stagedDocumentIds.length === 0) {
        return NextResponse.json(
          { error: "Document extraction requires uploaded documents" },
          { status: 400 },
        );
      }
      if (extractionRun.briefId || extractionRun.status === "CONSUMED") {
        return NextResponse.json(
          { error: "Document extraction has already been used" },
          { status: 400 },
        );
      }
      const uploadSessionMatches = stagedDocuments.every(
        (document) =>
          document.uploadSessionId === extractionRun.uploadSessionId,
      );
      const runDocumentIds = inputDocumentIdsFromExtractionRun(
        extractionRun.inputDocuments,
      );
      const allDocumentsBelongToRun =
        runDocumentIds.size === stagedDocumentIds.length &&
        stagedDocumentIds.every((id) => runDocumentIds.has(id));
      if (!uploadSessionMatches || !allDocumentsBelongToRun) {
        return NextResponse.json(
          {
            error: "Document extraction does not match the uploaded documents",
          },
          { status: 400 },
        );
      }
    }

    const { id: clientId } = await ensureUnassignedClient();
    const brief = await prisma.$transaction(async (tx) => {
      // Explicitly tenant-scoped inside, so it cannot match or reuse another
      // company's contact even though Contact is a shared-lookup model.
      const contactId = await resolveBriefEstimateContact(tx, {
        tenantId: user.tenantId,
        clientName: cleaned(body.clientName),
        primaryContactName: cleaned(body.contactName),
        primaryContactEmail: cleaned(body.contactEmail),
        primaryContactPhone: cleaned(body.contactPhone),
      });

      const brief = await tx.brief.create({
        data: {
          tenantId: user.tenantId,
          clientId,
          title: body.title.trim(),
          rawText: body.notes?.trim() ?? "",
          status: "draft",
          intakeStage: "bid_request",
          clientName: cleaned(body.clientName),
          primaryContactName: cleaned(body.contactName),
          primaryContactEmail: cleaned(body.contactEmail),
          primaryContactPhone: cleaned(body.contactPhone),
          contactId,
          targetStartDate: normalizeAdminDateInput(body.targetStartDate),
          targetEndDate: normalizeAdminDateInput(body.targetEndDate),
          createdById: user.id,
        },
        select: { id: true, title: true },
      });

      if (stagedDocuments.length > 0) {
        await tx.briefAttachment.createMany({
          data: stagedDocuments.map((document) => ({
            tenantId: user.tenantId,
            briefId: brief.id,
            extractionRunId: extractionRun?.id ?? null,
            stagedDocumentId: document.id,
            filename: document.filename!,
            mimeType: document.mimeType!,
            sizeBytes: document.sizeBytes,
            url: document.blobUrl!,
            sourceHash: document.sourceHash,
            extractionMetadata: {
              uploadSessionId: document.uploadSessionId,
              extractionStatus: document.extractionStatus,
              qualityWarnings: document.qualityWarnings,
              extractionMetadata: document.extractionMetadata,
            },
          })),
        });
        const consumedDocuments = await tx.intakeStaging.updateMany({
          where: {
            id: { in: stagedDocuments.map((document) => document.id) },
            tenantId: user.tenantId,
            consumedAt: null,
          },
          data: {
            status: "consumed",
            consumedByBriefId: brief.id,
            consumedAt: now,
          },
        });
        if (consumedDocuments.count !== stagedDocuments.length) {
          throw new IntakeEvidenceAlreadyUsedError();
        }
      }

      if (extractionRun) {
        const consumedRun = await tx.intakeExtractionRun.updateMany({
          where: {
            id: extractionRun.id,
            tenantId: user.tenantId,
            briefId: null,
            status: { not: "CONSUMED" },
          },
          data: { briefId: brief.id, status: "CONSUMED" },
        });
        if (consumedRun.count !== 1) {
          throw new IntakeEvidenceAlreadyUsedError();
        }
      }

      return brief;
    });

    return NextResponse.json(brief, { status: 201 });
  } catch (error) {
    if (error instanceof IntakeEvidenceAlreadyUsedError) {
      return NextResponse.json(
        {
          error:
            "One or more uploaded documents were already used. Start the bid again from the current files.",
        },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/prod-co-bid/briefs" }, error);
    return NextResponse.json(
      { error: "Could not start this bid" },
      { status: 500 },
    );
  }
}

/**
 * withTenantRoute is the load-bearing scope: requireProductApiUser calls
 * requireAdminUser, whose enterTenantScope (enterWith) does NOT reach this
 * body's continuation after the await. Without this wrapper every scoped
 * query below throws TenantContextError and the route 500s.
 */
export const POST = withTenantRoute(POSTInner);
