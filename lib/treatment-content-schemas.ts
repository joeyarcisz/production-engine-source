import { z } from "zod";
import { TreatmentSlideLayout } from "@prisma/client";

/**
 * Zod schemas for the per-layout `content` JSON of a TreatmentSlide. Each
 * schema matches the typed shape declared in
 * components/admin/production/treatment/slides/types.ts. The API boundary
 * (admin save endpoint, public render fetcher) runs `treatmentSlideContent
 * Schema(layoutType).safeParse(content)` before persisting or rendering,
 * which gives the typed components downstream the shape they expect.
 *
 * Field-length limits mirror lib/validations.ts conventions (`MAX_TEXT` 500,
 * `MAX_LONG_TEXT` 5000). Arrays are bounded at small reasonable counts to
 * prevent runaway content from blowing past the slide canvas.
 */

const MAX_TEXT = 500;
const MAX_LONG_TEXT = 5000;
const shortText = z.string().trim().min(1).max(MAX_TEXT);
const optionalShortText = z.string().trim().max(MAX_TEXT).optional();
const longText = z.string().trim().min(1).max(MAX_LONG_TEXT);
const optionalLongText = z.string().trim().max(MAX_LONG_TEXT).optional();

// ── COVER ───────────────────────────────────────────────
export const coverContentSchema = z.object({
  titleTop: optionalShortText,
  titleAccent: optionalShortText,
  titleBottom: optionalShortText,
  primaryTagline: optionalShortText,
  secondaryTagline: optionalShortText,
});

// ── STATS_COLUMN ────────────────────────────────────────
const statItemSchema = z.object({
  num: z.string().trim().min(1).max(32),
  label: shortText,
});

export const statsColumnContentSchema = z.object({
  stats: z.array(statItemSchema).max(8),
});

// ── NUMBERED_LIST ───────────────────────────────────────
export const numberedListContentSchema = z.object({
  items: z.array(shortText).max(12),
  tagline: optionalLongText,
});

// ── TEST_ITEMS ──────────────────────────────────────────
const testItemSchema = z.object({
  header: shortText,
  tagline: optionalShortText,
  desc: longText,
});

export const testItemsContentSchema = z.object({
  items: z.array(testItemSchema).max(8),
  safetyNote: optionalLongText,
});

// ── THREE_COLUMN ────────────────────────────────────────
const columnItemSchema = z.object({
  title: shortText,
  text: longText,
});

export const threeColumnContentSchema = z.object({
  columns: z.array(columnItemSchema).max(4),
  experience: columnItemSchema.optional(),
});

// ── SCHEDULE_GRID ───────────────────────────────────────
const scheduleRowSchema = z.object({
  title: shortText,
  date: shortText,
  desc: longText,
});

export const scheduleGridContentSchema = z.object({
  prep: z.array(scheduleRowSchema).max(8),
  shoot: z.array(scheduleRowSchema).max(12),
  safetyNote: optionalLongText,
});

// ── LOCATION_THREE_COL ──────────────────────────────────
export const locationThreeColContentSchema = z.object({
  columns: z.array(columnItemSchema).max(4),
});

// ── CLOSING ─────────────────────────────────────────────
export const closingContentSchema = z.object({
  closingHeading: optionalShortText,
  closingHeadingLine2: optionalShortText,
});

/**
 * Returns the right Zod schema for a given layoutType. Use this at the API
 * boundary to validate the inbound `content` blob before writing it to
 * TreatmentSlide.content.
 *
 * Example:
 *   const schema = treatmentSlideContentSchema(slide.layoutType);
 *   const parsed = schema.safeParse(input.content);
 *   if (!parsed.success) return badRequest(parsed.error);
 *   await prisma.treatmentSlide.update({ data: { content: parsed.data } });
 */
export function treatmentSlideContentSchema(layoutType: TreatmentSlideLayout) {
  switch (layoutType) {
    case "COVER":
      return coverContentSchema;
    case "STATS_COLUMN":
      return statsColumnContentSchema;
    case "NUMBERED_LIST":
      return numberedListContentSchema;
    case "TEST_ITEMS":
      return testItemsContentSchema;
    case "THREE_COLUMN":
      return threeColumnContentSchema;
    case "SCHEDULE_GRID":
      return scheduleGridContentSchema;
    case "LOCATION_THREE_COL":
      return locationThreeColContentSchema;
    case "CLOSING":
      return closingContentSchema;
  }
}

/**
 * Sibling API route (app/api/production/projects/[id]/treatment/[treatmentId]/
 * slides/[slotKey]/route.ts) imports the per-layout dispatcher under the
 * `slideContentSchemaFor` name and a `TreatmentLayoutType` alias. Keep both
 * exports as aliases of the canonical names so the integration surface is
 * stable from either side.
 */
export const slideContentSchemaFor = treatmentSlideContentSchema;
export type TreatmentLayoutType = TreatmentSlideLayout;

export type CoverContentInput = z.infer<typeof coverContentSchema>;
export type StatsColumnContentInput = z.infer<typeof statsColumnContentSchema>;
export type NumberedListContentInput = z.infer<typeof numberedListContentSchema>;
export type TestItemsContentInput = z.infer<typeof testItemsContentSchema>;
export type ThreeColumnContentInput = z.infer<typeof threeColumnContentSchema>;
export type ScheduleGridContentInput = z.infer<typeof scheduleGridContentSchema>;
export type LocationThreeColContentInput = z.infer<typeof locationThreeColContentSchema>;
export type ClosingContentInput = z.infer<typeof closingContentSchema>;
