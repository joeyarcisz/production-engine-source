import { LocationVisitType } from "@prisma/client";

/**
 * A tech scout and a recce are the same row.
 *
 * They were two byte-identical Prisma models (TechScout and Recce) with four
 * routes between them and no UI on either, so a producer could not schedule a
 * scout at all. Merging them into one LocationVisit with a type keeps the
 * distinction a producer actually makes (who is walking the location, and why)
 * without a second table, a second set of routes, and a second list on the
 * same card.
 */

export const LOCATION_VISIT_TYPES = [
  {
    value: LocationVisitType.TECH_SCOUT,
    label: "Tech scout",
    /** Said on the card, because the two are easy to mix up when booking. */
    hint: "Crew walking the location for power, access, rigging and sound.",
  },
  {
    value: LocationVisitType.RECCE,
    label: "Recce",
    hint: "Director and creative walking the location for shots and blocking.",
  },
] as const;

export function locationVisitTypeLabel(type: LocationVisitType): string {
  return (
    LOCATION_VISIT_TYPES.find((entry) => entry.value === type)?.label ?? "Visit"
  );
}

export function parseLocationVisitType(value: unknown): LocationVisitType | null {
  return value === LocationVisitType.TECH_SCOUT || value === LocationVisitType.RECCE
    ? value
    : null;
}

/**
 * A date the browser sent, as an ISO day from a date input or a full instant.
 * Null when the string is missing or unparseable, so a route can answer 400
 * rather than storing an Invalid Date.
 */
export function parseLocationVisitDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
