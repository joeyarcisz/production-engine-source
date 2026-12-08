import { TreatmentSlideLayout } from "@prisma/client";

/**
 * Canonical slot definitions for a v1 treatment. Every new Treatment is
 * seeded with these 11 slots in this order. Producers can hide a slot
 * (TreatmentSlide.enabled = false) but cannot reorder, add, or rename slots
 * in v1; that ships in v2.
 *
 * The label is editable in the admin UI (so a producer can rename
 * "Tests (1 of 2)" to "The Five Deadly Sins, Part One" on the deck) but the
 * slotKey is immutable and used by both the canonical ordering and any
 * cross-slide references.
 */
export interface CanonicalSlot {
  slotKey: string;
  label: string;
  layoutType: TreatmentSlideLayout;
  sortOrder: number;
}

export const CANONICAL_SLOTS: readonly CanonicalSlot[] = [
  { slotKey: "cover", label: "Cover", layoutType: "COVER", sortOrder: 0 },
  { slotKey: "opportunity", label: "The Opportunity", layoutType: "STATS_COLUMN", sortOrder: 1 },
  { slotKey: "vision", label: "Creative Vision", layoutType: "NUMBERED_LIST", sortOrder: 2 },
  { slotKey: "camera", label: "Camera and High-Speed", layoutType: "THREE_COLUMN", sortOrder: 3 },
  { slotKey: "tests-1", label: "Tests (1 of 2)", layoutType: "TEST_ITEMS", sortOrder: 4 },
  { slotKey: "tests-2", label: "Tests (2 of 2)", layoutType: "TEST_ITEMS", sortOrder: 5 },
  { slotKey: "tone", label: "Tone and Voice", layoutType: "TEST_ITEMS", sortOrder: 6 },
  { slotKey: "production", label: "Production Approach", layoutType: "SCHEDULE_GRID", sortOrder: 7 },
  { slotKey: "crew", label: "Crew and Equipment", layoutType: "THREE_COLUMN", sortOrder: 8 },
  { slotKey: "location", label: "Location", layoutType: "LOCATION_THREE_COL", sortOrder: 9 },
  { slotKey: "closing", label: "Closing", layoutType: "CLOSING", sortOrder: 10 },
] as const;

/**
 * Returns the canonical slot definition for a given slotKey, or null if the
 * slotKey is not part of the v1 canon. v2 will need a different lookup
 * (per-treatment dynamic slots).
 */
export function getCanonicalSlot(slotKey: string): CanonicalSlot | null {
  return CANONICAL_SLOTS.find((s) => s.slotKey === slotKey) ?? null;
}

/**
 * Returns a minimal valid empty content shape for a layoutType. Used when
 * seeding the 11 slots on Treatment create so every row has a JSON object
 * that satisfies its Zod schema with all required-array fields present.
 */
export function emptyContentFor(layoutType: TreatmentSlideLayout): Record<string, unknown> {
  switch (layoutType) {
    case "COVER":
      return {};
    case "STATS_COLUMN":
      return { stats: [] };
    case "NUMBERED_LIST":
      return { items: [] };
    case "TEST_ITEMS":
      return { items: [] };
    case "THREE_COLUMN":
      return { columns: [] };
    case "SCHEDULE_GRID":
      return { prep: [], shoot: [] };
    case "LOCATION_THREE_COL":
      return { columns: [] };
    case "CLOSING":
      return {};
  }
}
