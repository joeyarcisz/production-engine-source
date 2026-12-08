import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Per-slot slide content mutations.
 *
 * PUT     Replace one slide's content + chrome (kicker, heading, body) and
 *         optional background image fields. Layout-aware Zod validation
 *         routes through slideContentSchemaFor(layoutType).
 * DELETE  Clear a slot back to its empty shape and remove the background
 *         image. The slot row itself is not deleted (v1 keeps a fixed 11)
 *         so reverting just resets content + enabled flag.
 */
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { z } from "zod";
import { formatZodError } from "@/lib/validations";
import {
  slideContentSchemaFor,
  type TreatmentLayoutType,
} from "@/lib/treatment-content-schemas";
import { emptyContentFor } from "@/lib/treatment-slides";
import { requireTenant } from "@/lib/tenant-context";
import { TreatmentAgentError, treatmentAgentContextSchema, treatmentImageSchema } from "@/lib/treatment-agent-contract";
import { normalizeTreatmentBackgroundUrl, treatmentAssetKeyFromUrl, validateTreatmentImageBytes } from "@/lib/treatment-assets";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { lockTreatmentProject, serializeTreatment, treatmentFingerprint, TREATMENT_INCLUDE } from "@/lib/treatment-versions";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const savedBaseSchema = z.object({ baseFingerprint: z.string().max(128).optional() }).strict();

const putSchema = z
  .object({
    baseFingerprint: z.string().max(128).optional(),
    kicker: z.string().max(160).nullable().optional(),
    heading: z.string().max(400).nullable().optional(),
    body: z.string().max(8000).nullable().optional(),
    content: z.unknown().optional(),
    backgroundImageUrl: z.string().max(2048).nullable().optional(),
    referenceImage: treatmentImageSchema.optional(),
    backgroundCropPosition: z.string().max(40).nullable().optional(),
    overlayDirection: z
      .enum(["top", "bottom", "left", "right"])
      .nullable()
      .optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

function normalizeNullable(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

async function PUT_inner(
  request: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; treatmentId: string; slotKey: string }>;
  },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId, slotKey } = await params;

    const closedRefusal = await refuseIfProjectClosed(id, "edit a treatment slide");
    if (closedRefusal) return closedRefusal;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = putSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }

    const { tenantId } = requireTenant();
    const updated = await prisma.$transaction(async (tx) => {
      await lockTreatmentProject(tx, id, tenantId);
      const treatment = await tx.treatment.findFirst({
        where: { id: treatmentId, projectId: id }, include: TREATMENT_INCLUDE,
      });
      const slide = treatment?.slides.find((row) => row.slotKey === slotKey);
      if (!treatment || !slide) throw new TreatmentAgentError("Slot not found", 404);
      if (!parsed.data.baseFingerprint || treatmentFingerprint(treatment) !== parsed.data.baseFingerprint) {
        throw new TreatmentAgentError("This treatment changed while you were working. Reload the saved version to review it. Your edits have not been applied.", 409);
      }
      if (treatment.status !== "DRAFT") throw new TreatmentAgentError("Create a new draft version before editing this treatment.", 409);
      const data: Record<string, unknown> = {};
      if (parsed.data.content !== undefined) {
        const schema = slideContentSchemaFor(slide.layoutType as TreatmentLayoutType);
        const contentParsed = schema.safeParse(parsed.data.content);
        if (!contentParsed.success) throw new TreatmentAgentError(formatZodError(contentParsed.error));
        data.content = contentParsed.data as object;
      }
      for (const field of ["kicker", "heading", "body"] as const) {
        const value = normalizeNullable(parsed.data[field]);
        if (value !== undefined) data[field] = value;
      }
      if ("backgroundImageUrl" in parsed.data) {
        const value = parsed.data.backgroundImageUrl;
        const normalized = value ? normalizeTreatmentBackgroundUrl(value, tenantId, id, new URL(request.url).origin) : null;
        const key = treatmentAssetKeyFromUrl(normalized, tenantId, id);
        if (key) {
          const bytes = await getTreatmentBlobStore().get(key);
          if (!bytes) throw new TreatmentAgentError("This image is no longer available. Add it again.");
          await validateTreatmentImageBytes(bytes);
        }
        if (parsed.data.referenceImage && parsed.data.referenceImage.key !== key) throw new TreatmentAgentError("The reference image must match the image selected for this page.");
        data.backgroundImageUrl = normalized;
      }
      if (parsed.data.referenceImage) {
        if (!("backgroundImageUrl" in parsed.data)) throw new TreatmentAgentError("Select the page image together with its reference.");
        const previous = treatmentAgentContextSchema.safeParse(treatment.agentContext);
        const context = previous.success ? previous.data : { direction: "", sources: [], images: [], reviewNotes: [], requestId: randomUUID() };
        const image = parsed.data.referenceImage;
        const otherImages = [...new Map(context.images.filter((item) => item.key !== image.key).map((item) => [item.key, item])).values()];
        if (otherImages.length >= 8) throw new TreatmentAgentError("This treatment already has 8 reference images. Remove a reference in Materials and build a new version before adding another.");
        const merged = treatmentAgentContextSchema.safeParse({ ...context, images: [...otherImages, image] });
        if (!merged.success) throw new TreatmentAgentError("The reference image could not be saved. Add the image again.");
        await tx.treatment.update({ where: { id: treatmentId }, data: { agentContext: merged.data as unknown as Prisma.InputJsonObject } });
      }
      if ("backgroundCropPosition" in parsed.data) data.backgroundCropPosition = normalizeNullable(parsed.data.backgroundCropPosition) ?? null;
      if ("overlayDirection" in parsed.data) data.overlayDirection = parsed.data.overlayDirection ?? null;
      if (typeof parsed.data.enabled === "boolean") data.enabled = parsed.data.enabled;
      const updatedSlide = await tx.treatmentSlide.update({ where: { id: slide.id }, data });
      const saved = await tx.treatment.findFirstOrThrow({ where: { id: treatmentId, projectId: id }, include: TREATMENT_INCLUDE });
      return { slide: updatedSlide, treatment: serializeTreatment(saved) };
    }, { maxWait: 15_000, timeout: 20_000 });

    try {
      await logActivity({
        type: "updated",
        description: `Edited treatment slot "${slotKey}"`,
        projectId: id,
        metadata: { treatmentId, slotKey, action: "edit-slide" },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "PUT /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey] logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
    logError(
      {
        route:
          "PUT /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey]",
      },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  request: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; treatmentId: string; slotKey: string }>;
  },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId, slotKey } = await params;

    const closedRefusal = await refuseIfProjectClosed(id, "clear a treatment slide");
    if (closedRefusal) return closedRefusal;

    let body: unknown;
    try {
      const text = await request.text();
      body = text ? JSON.parse(text) : {};
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = savedBaseSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });

    const { tenantId } = requireTenant();
    const cleared = await prisma.$transaction(async (tx) => {
      await lockTreatmentProject(tx, id, tenantId);
      const treatment = await tx.treatment.findFirst({
        where: { id: treatmentId, projectId: id }, include: TREATMENT_INCLUDE,
      });
      const slide = treatment?.slides.find((row) => row.slotKey === slotKey);
      if (!treatment || !slide) throw new TreatmentAgentError("Slot not found", 404);
      if (!parsed.data.baseFingerprint || treatmentFingerprint(treatment) !== parsed.data.baseFingerprint) {
        throw new TreatmentAgentError("This treatment changed while you were working. Reload the saved version to review it. Your edits have not been applied.", 409);
      }
      if (treatment.status !== "DRAFT") throw new TreatmentAgentError("Create a new draft version before editing this treatment.", 409);
      const clearedSlide = await tx.treatmentSlide.update({
        where: { id: slide.id },
        data: {
          kicker: null, heading: null, body: null, content: emptyContentFor(slide.layoutType),
          backgroundImageUrl: null, backgroundCropPosition: null, overlayDirection: null, enabled: true,
        },
      });
      const saved = await tx.treatment.findFirstOrThrow({ where: { id: treatmentId, projectId: id }, include: TREATMENT_INCLUDE });
      return { slide: clearedSlide, treatment: serializeTreatment(saved) };
    });

    try {
      await logActivity({
        type: "updated",
        description: `Cleared treatment slot "${slotKey}"`,
        projectId: id,
        metadata: { treatmentId, slotKey, action: "clear-slide" },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "DELETE /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey] logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json(cleared);
  } catch (error) {
    if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
    logError(
      {
        route:
          "DELETE /api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey]",
      },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PUT = withTenantRoute(PUT_inner);
export const DELETE = withTenantRoute(DELETE_inner);
