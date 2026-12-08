import { z } from "zod";

/** Browser-safe contract shared by intake, the workspace, and generation. */
export const TREATMENT_SLOT_KEYS = [
  "cover", "opportunity", "vision", "camera", "tests-1", "tests-2",
  "tone", "production", "crew", "location", "closing",
] as const;
export type TreatmentSlotKey = typeof TREATMENT_SLOT_KEYS[number];

export const treatmentSourceSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(240),
  text: z.string().max(32_000),
  warnings: z.array(z.string().max(1000)).max(20),
}).strict();
export const treatmentImageSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(240),
  key: z.string().min(1).max(500),
}).strict();
export type TreatmentSource = z.infer<typeof treatmentSourceSchema>;
export type TreatmentImage = z.infer<typeof treatmentImageSchema>;

export const treatmentAgentContextSchema = z.object({
  direction: z.string().max(6000),
  sources: z.array(treatmentSourceSchema).max(12),
  images: z.array(treatmentImageSchema).max(8),
  reviewNotes: z.array(z.string().max(1000)).max(20),
  requestId: z.string().uuid(),
}).strict().superRefine((value, ctx) => {
  if (value.sources.reduce((sum, source) => sum + source.text.length, 0) > 120_000) ctx.addIssue({ code: "custom", path: ["sources"], message: "Sources exceed 120,000 characters." });
  for (const key of ["sources", "images"] as const) {
    if (new Set(value[key].map((item) => item.id)).size !== value[key].length) ctx.addIssue({ code: "custom", path: [key], message: "Each material needs a unique ID." });
  }
});
export type TreatmentAgentContext = z.infer<typeof treatmentAgentContextSchema>;

export const treatmentAgentRequestSchema = z.object({
  requestId: z.string().uuid(),
  mode: z.enum(["build", "revise"]).optional(),
  direction: z.string().trim().max(6000),
  briefDirection: z.string().trim().max(6000).optional(),
  sources: z.array(treatmentSourceSchema).max(12),
  images: z.array(treatmentImageSchema).max(8),
  baseTreatmentId: z.string().min(1).max(120).optional(),
  baseFingerprint: z.string().min(1).max(128).optional(),
  slotKey: z.enum(TREATMENT_SLOT_KEYS).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.mode === "build" && value.slotKey) ctx.addIssue({ code: "custom", path: ["slotKey"], message: "Build a complete treatment or choose a page revision." });
  if (value.mode === "revise" && !value.baseTreatmentId) ctx.addIssue({ code: "custom", path: ["baseTreatmentId"], message: "A revision needs an existing treatment." });
  if (value.slotKey && value.briefDirection !== undefined) ctx.addIssue({ code: "custom", path: ["briefDirection"], message: "Revise the whole treatment to change its original brief." });
  const total = value.sources.reduce((sum, source) => sum + source.text.length, 0);
  if (total > 120_000) ctx.addIssue({ code: "custom", path: ["sources"], message: "Sources exceed 120,000 characters." });
  for (const key of ["sources", "images"] as const) {
    if (new Set(value[key].map((item) => item.id)).size !== value[key].length) {
      ctx.addIssue({ code: "custom", path: [key], message: "Each material needs a unique ID." });
    }
  }
  if (value.baseTreatmentId) {
    if (!value.baseFingerprint) ctx.addIssue({ code: "custom", path: ["baseFingerprint"], message: "Reload this version before revising it." });
    if (value.mode === "build") {
      if (value.direction.length + value.sources.reduce((sum, source) => sum + source.text.trim().length, 0) < 40) ctx.addIssue({ code: "custom", path: ["direction"], message: "Add a brief or at least 40 characters describing the film." });
    } else if (!value.direction) ctx.addIssue({ code: "custom", path: ["direction"], message: "Describe the change to make." });
  } else {
    if (value.slotKey || value.baseFingerprint) ctx.addIssue({ code: "custom", path: ["baseTreatmentId"], message: "A revision needs an existing treatment." });
    if (value.direction.length + value.sources.reduce((sum, source) => sum + source.text.trim().length, 0) < 40) {
      ctx.addIssue({ code: "custom", path: ["direction"], message: "Add a brief or at least 40 characters describing the film." });
    }
  }
});
export type TreatmentAgentRequest = z.infer<typeof treatmentAgentRequestSchema>;

export interface TreatmentAgentSlide {
  slotKey: TreatmentSlotKey;
  enabled: boolean;
  kicker: string | null;
  heading: string | null;
  body: string | null;
  content: Record<string, unknown>;
  imageId?: string | null;
  backgroundCropPosition?: string | null;
  overlayDirection?: string | null;
}
export interface TreatmentAgentDraft {
  title: string;
  clientName: string | null;
  partnershipCredit: string | null;
  directorName: string | null;
  directorRole: string | null;
  tagline: string | null;
  reviewNotes: string[];
  sourceIds: string[];
  slides: TreatmentAgentSlide[];
}

export class TreatmentAgentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "TreatmentAgentError";
  }
}

const copy = (max: number) => z.string().trim().max(max);
const column = z.object({ title: copy(60), text: copy(320) }).strict();
const row = z.object({ title: copy(60), date: copy(40), desc: copy(150) }).strict();
const cover = z.object({
  titleTop: copy(60).optional(), titleAccent: copy(60).optional(), titleBottom: copy(60).optional(),
  primaryTagline: copy(120).optional(), secondaryTagline: copy(160).optional(),
}).strict();
const columns = z.object({ columns: z.array(column).max(3), experience: z.object({ title: copy(60), text: copy(320) }).strict().optional() }).strict();
const items = z.object({
  items: z.array(z.object({ header: copy(60), tagline: copy(100).optional(), desc: copy(240) }).strict()).max(3),
  safetyNote: copy(160).optional(),
}).strict();
const contentSchemas: Record<TreatmentSlotKey, z.ZodType<Record<string, unknown>>> = {
  cover,
  opportunity: z.object({ stats: z.array(z.object({ num: copy(24), label: copy(60) }).strict()).max(4) }).strict(),
  vision: z.object({ items: z.array(copy(130)).max(5), tagline: copy(200).optional() }).strict(),
  camera: columns, "tests-1": items, "tests-2": items, tone: items,
  production: z.object({ prep: z.array(row).max(2), shoot: z.array(row).max(4), safetyNote: copy(160).optional() }).strict(),
  crew: columns,
  location: z.object({ columns: z.array(column).max(3) }).strict(),
  closing: z.object({ closingHeading: copy(80).optional(), closingHeadingLine2: copy(80).optional() }).strict(),
};

const cropPosition = z.string().max(40).regex(/^(?:(?:left|center|right|top|bottom)|(?:100|\d{1,2})(?:\.\d+)?%)(?: (?:(?:left|center|right|top|bottom)|(?:100|\d{1,2})(?:\.\d+)?%))?$/);
const draftShape = z.object({
  title: copy(200).min(1), clientName: copy(200).nullable(), partnershipCredit: copy(200).nullable(),
  directorName: copy(120).nullable(), directorRole: copy(120).nullable(), tagline: copy(400).nullable(),
  reviewNotes: z.array(copy(1000)).max(20), sourceIds: z.array(copy(120)).max(12),
  slides: z.array(z.object({
    slotKey: z.enum(TREATMENT_SLOT_KEYS), enabled: z.boolean(),
    kicker: copy(60).nullable(), heading: copy(100).nullable(), body: copy(650).nullable(),
    content: z.record(z.string(), z.unknown()), imageId: copy(120).nullable().optional(),
    backgroundCropPosition: cropPosition.nullable().optional(),
    overlayDirection: z.enum(["top", "bottom", "left", "right"]).nullable().optional(),
  }).strict()).min(1).max(11),
}).strict();

// The SDK closes object schemas, so the provider needs explicit content fields.
// Share common slide fields to stay within its optional/union parameter limits.
const providerDraftShape = draftShape.extend({
  slides: z.array(draftShape.shape.slides.element.extend({
    content: z.union([
      contentSchemas.cover, contentSchemas.opportunity, contentSchemas.vision, contentSchemas.camera,
      contentSchemas["tests-1"], contentSchemas.production, contentSchemas.location, contentSchemas.closing,
    ]),
  })).min(1).max(11),
});

function hasCopy(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasCopy);
  return value !== null && typeof value === "object" && Object.values(value).some(hasCopy);
}

type DraftReferences = { sourceIds: string[]; imageIds: string[]; slotKey?: string };

function treatmentDraftRules(options: DraftReferences) {
  return (draft: TreatmentAgentDraft, ctx: z.RefinementCtx) => {
    const fail = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (new Set(draft.slides.map((slide) => slide.slotKey)).size !== draft.slides.length) fail(["slides"], "Duplicate pages are not allowed.");
    if (draft.sourceIds.some((id) => !options.sourceIds.includes(id))) fail(["sourceIds"], "Use only supplied source IDs.");
    if (options.slotKey) {
      if (!draft.slides.some((slide) => slide.slotKey === options.slotKey)) fail(["slides"], "The selected page is missing.");
    } else {
      const enabled = draft.slides.filter((slide) => slide.enabled);
      if (enabled.length < 5 || !enabled.some((slide) => slide.slotKey === "cover") || !enabled.some((slide) => slide.slotKey === "closing")) {
        fail(["slides"], "A treatment needs a cover, closing, and at least three substantive pages.");
      }
    }
    draft.slides.forEach((slide, index) => {
      const rendersBody = ["cover", "opportunity", "vision", "location"].includes(slide.slotKey);
      if (!rendersBody && hasCopy(slide.body)) fail(["slides", index, "body"], "This page does not display body text. Put the copy in its content fields and leave body null.");
      if (slide.imageId && !options.imageIds.includes(slide.imageId)) fail(["slides", index, "imageId"], "Use only supplied image IDs.");
      const result = contentSchemas[slide.slotKey].safeParse(slide.content);
      if (!result.success) result.error.issues.forEach((issue) => fail(["slides", index, "content", ...issue.path.filter((part): part is string | number => typeof part !== "symbol")], issue.message));
      if (slide.enabled && !(rendersBody && hasCopy(slide.body)) && !hasCopy(slide.content)) {
        // The cover/closing components can use their heading directly.
        if (!["cover", "closing"].includes(slide.slotKey) || !hasCopy(slide.heading)) fail(["slides", index], "An enabled page needs substantive content.");
      }
    });
  };
}

export function treatmentAgentDraftSchemaFor(options: DraftReferences) {
  // Validate each layout separately so repair messages name its exact fields.
  return draftShape.superRefine(treatmentDraftRules(options));
}

export function treatmentAgentProviderSchemaFor(options: DraftReferences) {
  return providerDraftShape.superRefine(treatmentDraftRules(options));
}

export function validateTreatmentAgentDraft(
  value: unknown,
  options: { sourceIds: string[]; imageIds: string[]; slotKey?: string },
): TreatmentAgentDraft {
  const parsed = treatmentAgentDraftSchemaFor(options).safeParse(value);
  if (!parsed.success) throw new TreatmentAgentError(parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  return { ...parsed.data, slides: parsed.data.slides.map((slide) => ({ ...slide, content: contentSchemas[slide.slotKey].parse(slide.content) })) };
}
