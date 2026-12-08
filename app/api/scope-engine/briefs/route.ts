import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import {
  authorizeRequest,
  assertRelationTenants,
  getSessionUserFromRequest,
} from "@/lib/admin-auth";
import { ensureUnassignedClient } from "@/lib/crm";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { scoreBriefIntake } from "@/lib/intake-completeness";
import { parsedBriefSchema } from "@/lib/parse-brief";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import { formatZodError } from "@/lib/validations";

const PROJECT_TYPE_VALUES = [
  "commercial",
  "brand_film",
  "social_campaign",
  "event",
  "interview_doc",
  "product_launch",
  "corporate_internal",
  "spec",
  "other",
] as const;

const INTAKE_STAGE_VALUES = [
  "lead",
  "bid_request",
  "hold",
  "internal",
  "awarded",
] as const;

const SCHEDULE_FLEXIBILITY_VALUES = [
  "fixed",
  "semi_flexible",
  "flexible",
] as const;

const CreateSchema = z.object({
  title: z.string().min(1).max(200),
  rawText: z.string().min(10, "Brief needs at least 10 characters of text"),
  market: z.string().optional(),
  contactId: z.string().optional(),
  opportunityId: z.string().optional(),
  agency: z.string().optional(),
  targetStartDate: adminDateInputSchema.optional(),
  targetEndDate: adminDateInputSchema.optional(),

  // Intake overhaul (Phase 1)
  projectType: z.enum(PROJECT_TYPE_VALUES).optional(),
  intakeStage: z.enum(INTAKE_STAGE_VALUES).optional(),
  clientName: z.string().max(200).optional(),
  primaryContactName: z.string().max(200).optional(),
  primaryContactEmail: z.string().email().optional().or(z.literal("")),
  primaryContactPhone: z.string().max(40).optional(),
  proposalDueDate: adminDateInputSchema.optional(),
  deliveryDeadline: adminDateInputSchema.optional(),
  scheduleFlexibility: z.enum(SCHEDULE_FLEXIBILITY_VALUES).optional(),
  budgetKnown: z.boolean().optional(),
  budgetRangeMin: z.number().nonnegative().optional(),
  budgetRangeMax: z.number().nonnegative().optional(),
  stagedDocumentIds: z.array(z.string()).max(12).optional(),
  extractionRunId: z.string().optional(),
});

function parsedBriefFromExtractionRun(outputDraft: unknown) {
  const maybeObject = outputDraft && typeof outputDraft === "object"
    ? (outputDraft as { parsedBrief?: unknown })
    : null;
  const parsed = parsedBriefSchema.safeParse(maybeObject?.parsedBrief);
  return parsed.success ? parsed.data : null;
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function inputDocumentIdsFromExtractionRun(inputDocuments: unknown) {
  if (!Array.isArray(inputDocuments)) return new Set<string>();
  return new Set(
    inputDocuments
      .map((document) =>
        document && typeof document === "object"
          ? (document as { id?: unknown }).id
          : null,
      )
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  );
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = CreateSchema.parse(await request.json());
    const stagedDocumentIds = Array.from(new Set(body.stagedDocumentIds ?? []));
    const now = new Date();
    const stagedDocuments =
      stagedDocumentIds.length > 0
        ? await prisma.intakeStaging.findMany({
            where: {
              id: { in: stagedDocumentIds },
              tenantId: session.tenantId,
              consumedAt: null,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
          })
        : [];

    if (stagedDocuments.length !== stagedDocumentIds.length) {
      return NextResponse.json(
        { error: "One or more staged intake documents are expired or unavailable" },
        { status: 400 },
      );
    }

    const extractionRun = body.extractionRunId
      ? await prisma.intakeExtractionRun.findFirst({
          where: {
            id: body.extractionRunId,
            tenantId: session.tenantId,
          },
        })
      : null;

    if (body.extractionRunId && !extractionRun) {
      return NextResponse.json(
        { error: "Extraction run not found" },
        { status: 400 },
      );
    }

    const extractionManifest = jsonRecord(extractionRun?.manifest);

    if (extractionRun) {
      if (stagedDocumentIds.length === 0) {
        return NextResponse.json(
          { error: "Extraction run requires staged intake documents" },
          { status: 400 },
        );
      }
      if (extractionRun.briefId || extractionRun.status === "CONSUMED") {
        return NextResponse.json(
          { error: "Extraction run has already been consumed" },
          { status: 400 },
        );
      }

      const runUploadSessionId =
        extractionRun.uploadSessionId ??
        (typeof extractionManifest.uploadSessionId === "string"
          ? extractionManifest.uploadSessionId
          : null);
      const uploadSessionMatches = stagedDocuments.every(
        (doc) => doc.uploadSessionId === null || doc.uploadSessionId === runUploadSessionId,
      );
      const runDocumentIds = inputDocumentIdsFromExtractionRun(
        extractionRun.inputDocuments ?? extractionManifest.inputDocuments,
      );
      const allDocumentsBelongToRun = stagedDocumentIds.every((documentId) =>
        runDocumentIds.has(documentId),
      );

      if (!uploadSessionMatches || !allDocumentsBelongToRun) {
        return NextResponse.json(
          { error: "Extraction run does not match the staged intake documents" },
          { status: 400 },
        );
      }
    }

    const extractedParsedBrief = extractionRun
      ? parsedBriefFromExtractionRun(
          extractionRun.outputDraft ?? extractionManifest.outputDraft,
        )
      : null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, body.contactId ?? null],
      [prisma.opportunity, body.opportunityId ?? null],
    ]);
    if (deniedRelation) return deniedRelation;

    // PE extra (Client-FK Migration B): every brief carries a client.
    const { id: clientId } = await ensureUnassignedClient();

    // A brief with no market of its own is this workspace's home market. The
    // parse and pricing prompts read brief.market ahead of the home market, so
    // a market left blank here, or one fixed in page code, prices the job as
    // if it were somewhere else.
    const tenantConfig = body.market?.trim()
      ? null
      : await prisma.tenantConfig.findFirst({ select: { homeMarket: true } });
    const market = body.market?.trim() || tenantConfig?.homeMarket?.trim() || null;

    const { brief, score } = await prisma.$transaction(async (tx) => {
      let brief = await tx.brief.create({
        data: {
          // tenantId from session; extension re-stamps it from context as
          // defense-in-depth.
          tenantId: session.tenantId,
          clientId,
          title: body.title,
          rawText: body.rawText,
          market,
          contactId: body.contactId ?? null,
          opportunityId: body.opportunityId ?? null,
          agency: body.agency?.trim() || null,
          targetStartDate: body.targetStartDate ? new Date(body.targetStartDate) : null,
          targetEndDate: body.targetEndDate ? new Date(body.targetEndDate) : null,
          createdById: session.id,
          status: "draft",
          // Intake overhaul (Phase 1)
          projectType: body.projectType ?? null,
          intakeStage: body.intakeStage ?? null,
          clientName: body.clientName?.trim() || null,
          primaryContactName: body.primaryContactName?.trim() || null,
          primaryContactEmail: body.primaryContactEmail?.trim() || null,
          primaryContactPhone: body.primaryContactPhone?.trim() || null,
          proposalDueDate: body.proposalDueDate ? new Date(body.proposalDueDate) : null,
          deliveryDeadline: body.deliveryDeadline ? new Date(body.deliveryDeadline) : null,
          scheduleFlexibility: body.scheduleFlexibility ?? null,
          budgetKnown: body.budgetKnown ?? false,
          // Payload is donor dollars; convert to integer cents at the write.
          budgetRangeMinCents:
            body.budgetRangeMin != null
              ? Math.round(body.budgetRangeMin * 100)
              : null,
          budgetRangeMaxCents:
            body.budgetRangeMax != null
              ? Math.round(body.budgetRangeMax * 100)
              : null,
          parsedBrief: extractedParsedBrief ?? undefined,
          parsedBriefAt: extractedParsedBrief ? now : undefined,
        },
      });

      if (stagedDocuments.length > 0) {
        await tx.briefAttachment.createMany({
          data: stagedDocuments.map((doc) => ({
            tenantId: session.tenantId,
            briefId: brief.id,
            extractionRunId: extractionRun?.id ?? null,
            stagedDocumentId: doc.id,
            filename: doc.filename ?? "",
            mimeType: doc.mimeType ?? doc.declaredMime ?? "",
            sizeBytes: doc.sizeBytes,
            url: doc.blobUrl ?? doc.blobKey ?? "",
            sourceHash: doc.sourceHash ?? doc.sha256,
            extractionMetadata: {
              uploadSessionId: doc.uploadSessionId,
              extractionStatus: doc.extractionStatus,
              qualityWarnings: doc.qualityWarnings,
              extractionMetadata: doc.extractionMetadata,
              detector: doc.detector,
              magikaLabel: doc.magikaLabel,
              magikaMime: doc.magikaMime,
              magikaScore: doc.magikaScore,
              route: doc.route,
            },
          })),
        });
        await tx.intakeStaging.updateMany({
          where: {
            id: { in: stagedDocuments.map((doc) => doc.id) },
            tenantId: session.tenantId,
            consumedAt: null,
          },
          data: {
            status: "consumed",
            consumedByBriefId: brief.id,
            consumedAt: now,
          },
        });
      }

      if (extractionRun) {
        await tx.intakeExtractionRun.update({
          where: { id: extractionRun.id },
          data: {
            briefId: brief.id,
            status: "CONSUMED",
          },
        });
      }

      // Phase 3: compute and persist completeness score immediately
      // so the intake review screen can show it without re-fetching.
      const score = scoreBriefIntake(brief).score;
      if (score !== brief.intakeCompletenessScore) {
        const updatedBrief = await tx.brief.update({
          where: { id: brief.id },
          data: { intakeCompletenessScore: score },
        });
        brief = updatedBrief ?? { ...brief, intakeCompletenessScore: score };
      }

      return { brief, score };
    });

    try {
      await logActivity({
        type: "created",
        description: `Created brief "${brief.title}" (intake ${score}%)`,
        opportunityId: body.opportunityId ?? undefined,
      });
    } catch (actErr) {
      logError({ route: "POST /api/scope-engine/briefs (activity)" }, actErr);
    }

    // PostHog: brief submission is the entry point of the scope/estimate
    // funnel. Intake score is the most useful filter dim, it tells us how
    // complete the producer's input was at submit time.
    trackServerEvent(
      Events.BRIEF_SUBMITTED,
      { distinctId: session.id, tenantId: session.tenantId },
      {
        briefId: brief.id,
        projectType: brief.projectType ?? null,
        intakeStage: brief.intakeStage ?? null,
        intakeCompletenessScore: score,
        userRole: session.role,
      },
    );

    return NextResponse.json(brief, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 }
      );
    }
    logError({ route: "POST /api/scope-engine/briefs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner() {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const briefs = await prisma.brief.findMany({
      // Brief.status is a workflow lifecycle (draft/analyzing/ready/promoted/archived);
      // it intentionally does NOT use the deletedAt convention.
      where: { status: { not: "archived" } },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        market: true,
        updatedAt: true,
        contact: { select: { id: true, name: true } },
        scopeSnapshots: {
          where: { supersededById: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            confidence: true,
            shootDays: true,
            projectType: true,
          },
        },
      },
    });
    return NextResponse.json(briefs);
  } catch (error) {
    logError({ route: "GET /api/scope-engine/briefs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
