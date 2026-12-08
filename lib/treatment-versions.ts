import { createHash } from "node:crypto";
import { Prisma, type TreatmentSlide } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { CANONICAL_SLOTS, emptyContentFor } from "@/lib/treatment-slides";
import { isTreatmentAssetKey, treatmentAssetUrl } from "@/lib/treatment-assets";
import {
  TreatmentAgentError, treatmentAgentContextSchema, validateTreatmentAgentDraft,
  type TreatmentAgentContext, type TreatmentAgentSlide,
} from "@/lib/treatment-agent-contract";

export const TREATMENT_INCLUDE = { slides: { orderBy: { sortOrder: "asc" as const } }, files: { orderBy: { id: "asc" as const } } } as const;
export type TreatmentWithRelations = Prisma.TreatmentGetPayload<{ include: typeof TREATMENT_INCLUDE }>;

function stable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]));
  return value;
}

/** Hash persisted state, including child edits that do not touch the parent. */
export function treatmentFingerprint(row: Record<string, unknown>): string {
  const fields = ["id", "tenantId", "projectId", "version", "title", "status", "content", "revisionNotes", "createdBy", "createdAt", "updatedAt", "clientName", "partnershipCredit", "directorName", "directorRole", "tagline", "viewToken", "viewTokenExpiresAt", "supersededByTreatmentId", "agentContext"];
  const data = Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
  const sort = (value: unknown) => Array.isArray(value) ? [...value].sort((a, b) => String(a.id).localeCompare(String(b.id))) : [];
  return createHash("sha256").update(JSON.stringify(stable({ ...data, slides: sort(row.slides), files: sort(row.files) }))).digest("hex");
}

export function serializeTreatment(row: TreatmentWithRelations) {
  const context = treatmentAgentContextSchema.safeParse(row.agentContext);
  return {
    ...row,
    agentContext: context.success ? context.data : null,
    fingerprint: treatmentFingerprint(row),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    viewTokenExpiresAt: row.viewTokenExpiresAt?.toISOString() ?? null,
    slides: row.slides.map((slide) => ({ ...slide, content: slide.content as Record<string, unknown>, createdAt: slide.createdAt.toISOString(), updatedAt: slide.updatedAt.toISOString() })),
    files: row.files.map((file) => ({ ...file, createdAt: file.createdAt.toISOString(), updatedAt: file.updatedAt.toISOString() })),
  };
}

type VersionTransaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Version creation and workspace edits serialize on the authorized project. */
export async function lockTreatmentProject(tx: VersionTransaction, projectId: string, tenantId: string) {
  const project = await tx.project.findFirst({ where: { id: projectId, tenantId }, select: { id: true, tenantId: true, name: true, clientName: true } });
  if (!project) throw new TreatmentAgentError("Project not found.", 404);
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Project" WHERE "id" = ${projectId} AND "tenantId" = ${tenantId} FOR UPDATE
  `;
  if (!locked.length) throw new TreatmentAgentError("Project not found.", 404);
  return project;
}

export async function findCompletedTreatmentRequest(projectId: string, requestId: string) {
  return prisma.treatment.findFirst({
    where: { projectId, agentContext: { path: ["requestId"], equals: requestId } },
    include: TREATMENT_INCLUDE,
  });
}

function copySlide(slide: TreatmentSlide) {
  return {
    slotKey: slide.slotKey, layoutType: slide.layoutType, sortOrder: slide.sortOrder,
    enabled: slide.enabled, kicker: slide.kicker, heading: slide.heading, body: slide.body,
    content: slide.content as Prisma.InputJsonObject,
    backgroundImageUrl: slide.backgroundImageUrl, backgroundCropPosition: slide.backgroundCropPosition,
    overlayDirection: slide.overlayDirection,
  };
}

function applyGeneratedSlide(slide: TreatmentAgentSlide, context: TreatmentAgentContext, projectId: string, original?: TreatmentSlide) {
  const image = slide.imageId ? context.images.find((candidate) => candidate.id === slide.imageId) : null;
  return {
    enabled: slide.enabled, kicker: slide.kicker, heading: slide.heading, body: slide.body,
    content: slide.content as Prisma.InputJsonObject,
    backgroundImageUrl: slide.imageId === undefined ? original?.backgroundImageUrl ?? null : image ? treatmentAssetUrl(projectId, image.key) : null,
    backgroundCropPosition: slide.backgroundCropPosition === undefined ? original?.backgroundCropPosition ?? null : slide.backgroundCropPosition,
    overlayDirection: slide.overlayDirection === undefined ? original?.overlayDirection ?? null : slide.overlayDirection,
  };
}

export async function createTreatmentVersion(input: {
  projectId: string; createdBy: string; requestId: string; baseTreatmentId?: string;
  baseFingerprint?: string; draft?: unknown; slotKey?: string; agentContext?: TreatmentAgentContext;
  title?: string; clientName?: string | null;
}) {
  const { tenantId, writable } = requireTenant();
  if (writable === false) throw new TreatmentAgentError("This workspace is read-only. Reactivate the plan to create a draft.", 402);
  if (!z.string().uuid().safeParse(input.requestId).success) throw new TreatmentAgentError("Invalid request ID.");
  if (input.slotKey && !input.baseTreatmentId) throw new TreatmentAgentError("A selected-page revision needs an existing treatment.");
  return prisma.$transaction(async (tx) => {
    const project = await lockTreatmentProject(tx, input.projectId, tenantId);
    // Complete requests win before stale-base validation: a retry has already saved.
    const completed = await tx.treatment.findFirst({ where: { projectId: project.id, agentContext: { path: ["requestId"], equals: input.requestId } }, include: TREATMENT_INCLUDE });
    if (completed) return serializeTreatment(completed);
    const base = input.baseTreatmentId ? await tx.treatment.findFirst({ where: { id: input.baseTreatmentId, projectId: project.id }, include: TREATMENT_INCLUDE }) : null;
    if (input.baseTreatmentId && !base) throw new TreatmentAgentError("Treatment not found.", 404);
    if (base && (!input.baseFingerprint || treatmentFingerprint(base) !== input.baseFingerprint)) throw new TreatmentAgentError("This treatment changed while you were working. Open the latest version and try again.", 409);

    const previousContext = treatmentAgentContextSchema.safeParse(base?.agentContext);
    const contextResult = treatmentAgentContextSchema.safeParse({
      ...(input.agentContext ?? (previousContext.success ? previousContext.data : { direction: "", sources: [], images: [], reviewNotes: [] })),
      requestId: input.requestId,
    });
    if (!contextResult.success) throw new TreatmentAgentError("Treatment source context is invalid.");
    const context = contextResult.data;
    if (input.slotKey && previousContext.success) context.direction = previousContext.data.direction;
    for (const image of context.images) if (!isTreatmentAssetKey(image.key, tenantId, project.id)) throw new TreatmentAgentError("Reference image not found in this project.", 404);

    let draft = null;
    if (input.draft !== undefined) {
      let value = input.draft;
      if (input.slotKey && base && value && typeof value === "object") {
        const generated = value as Record<string, unknown>;
        // Generated changes outside the selected page have no authority.
        value = { ...generated, title: base.title, clientName: base.clientName, partnershipCredit: base.partnershipCredit, directorName: base.directorName, directorRole: base.directorRole, tagline: base.tagline, slides: Array.isArray(generated.slides) ? generated.slides.filter((slide) => slide?.slotKey === input.slotKey) : [] };
      }
      draft = validateTreatmentAgentDraft(value, { sourceIds: context.sources.map((source) => source.id), imageIds: context.images.map((image) => image.id), slotKey: input.slotKey });
      context.reviewNotes = draft.reviewNotes;
    }
    if (input.slotKey && (!draft || !base?.slides.some((slide) => slide.slotKey === input.slotKey))) throw new TreatmentAgentError("The selected page does not exist.");

    const metadata = base ? {
      title: base.title, clientName: base.clientName, partnershipCredit: base.partnershipCredit,
      directorName: base.directorName, directorRole: base.directorRole, tagline: base.tagline,
      content: base.content, revisionNotes: base.revisionNotes,
    } : { title: input.title?.trim().slice(0, 200) || `${project.name} treatment`, clientName: input.clientName ?? project.clientName, partnershipCredit: null, directorName: null, directorRole: null, tagline: null, content: null, revisionNotes: null };
    if (draft && !input.slotKey) Object.assign(metadata, { title: draft.title, clientName: draft.clientName, partnershipCredit: draft.partnershipCredit, directorName: draft.directorName, directorRole: draft.directorRole, tagline: draft.tagline });
    const max = await tx.treatment.aggregate({ where: { projectId: project.id }, _max: { version: true } });
    const created = await tx.treatment.create({ data: { ...metadata, tenantId, projectId: project.id, version: (max._max.version ?? 0) + 1, status: "DRAFT", createdBy: input.createdBy, agentContext: context as unknown as Prisma.InputJsonObject } });

    let slides: ReturnType<typeof copySlide>[];
    if (!draft && base) slides = base.slides.map(copySlide);
    else if (draft && input.slotKey && base) slides = base.slides.map((slide) => slide.slotKey === input.slotKey ? {
      ...copySlide(slide), ...applyGeneratedSlide(draft.slides[0], context, project.id, slide),
      // Page rewrites change words; image and framing changes have direct controls.
      backgroundImageUrl: slide.backgroundImageUrl,
      backgroundCropPosition: slide.backgroundCropPosition,
      overlayDirection: slide.overlayDirection,
    } : copySlide(slide));
    else slides = CANONICAL_SLOTS.map((slot) => {
      const generated = draft?.slides.find((slide) => slide.slotKey === slot.slotKey);
      const original = base?.slides.find((slide) => slide.slotKey === slot.slotKey);
      return { slotKey: slot.slotKey, layoutType: slot.layoutType, sortOrder: slot.sortOrder, enabled: !draft, kicker: null, heading: null, body: null, content: emptyContentFor(slot.layoutType) as Prisma.InputJsonObject, backgroundImageUrl: original?.backgroundImageUrl ?? null, backgroundCropPosition: original?.backgroundCropPosition ?? null, overlayDirection: original?.overlayDirection ?? null, ...(generated ? applyGeneratedSlide(generated, context, project.id, original) : {}) };
    });
    if (slides.length) await tx.treatmentSlide.createMany({ data: slides.map((slide) => ({ ...slide, tenantId, treatmentId: created.id })) });
    if (base?.files.length) await tx.treatmentFile.createMany({ data: base.files.map((file) => ({ tenantId, treatmentId: created.id, fileName: file.fileName, fileUrl: file.fileUrl, fileType: file.fileType, fileSize: file.fileSize })) });
    const result = await tx.treatment.findFirst({ where: { id: created.id }, include: TREATMENT_INCLUDE });
    if (!result) throw new TreatmentAgentError("The draft could not be saved.", 500);
    return serializeTreatment(result);
  }, { maxWait: 15_000, timeout: 20_000 });
}
