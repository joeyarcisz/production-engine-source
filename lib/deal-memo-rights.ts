import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";

/**
 * What a deal memo actually licensed.
 *
 * `DealMemo.rightsTerms` is the record of what a client may do with the footage
 * a person appears in: which media, which territory, for how long, and whether
 * anyone else in their category is locked out. The route stored it as
 * unvalidated JSON, so a memo could be written with no media list at all, a
 * misspelled territory, or a custom territory naming nothing, and the first
 * anyone would learn of it is a rights dispute a year later. There was also no
 * way to print the terms back to a producer in one line.
 *
 * ── PE seam ──
 * The donor's territory list opens with `dfw`, its own metro. A workspace in
 * Chicago licenses Chicago, so the local option here is `local`, meaning the
 * workspace's own market, and `custom` carries anything the fixed list cannot
 * express. Same reasoning as lib/people-locality.ts: a market is tenant data,
 * never a constant.
 */

export const MEDIA_TYPES = [
  "broadcast",
  "ctv",
  "digital",
  "paid_social",
  "organic_social",
  "out_of_home",
  "theatrical",
  "internal",
  "industrial",
  "other",
] as const;

export const TERRITORIES = [
  /** The workspace's own market, as configured on TenantConfig. */
  "local",
  "regional",
  "us",
  "north_america",
  "worldwide",
  "custom",
] as const;

export const ExclusivitySchema = z.object({
  type: z.enum(["none", "category", "competitive", "full"]),
  categories: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export const RightsTermsSchema = z
  .object({
    // At least one medium. A memo licensing nothing is not a memo, and an
    // empty array here reads on every downstream surface as "unrestricted".
    media: z.array(z.enum(MEDIA_TYPES)).min(1),
    territory: z.enum(TERRITORIES),
    customTerritory: z.string().optional(),
    termStart: adminDateInputSchema.nullable().optional(),
    termEnd: adminDateInputSchema.nullable().optional(),
    termDescription: z.string().optional(),
    editsAllowed: z.boolean(),
    editNotes: z.string().optional(),
    exclusivity: ExclusivitySchema,
    paidMedia: z.boolean().optional(),
    whitelisting: z.boolean().optional(),
    moralsClause: z.boolean().optional(),
    aiUseConsent: z.boolean().optional(),
    notes: z.string().optional(),
  })
  .refine(
    (data) =>
      data.territory !== "custom" ||
      (data.customTerritory !== undefined && data.customTerritory.length > 0),
    {
      message: "customTerritory is required when territory is 'custom'",
      path: ["customTerritory"],
    },
  );

export type RightsTerms = z.infer<typeof RightsTermsSchema>;

/**
 * The terms in one line, for a list row or a memo header.
 *
 * `localMarketLabel` lets a caller inside a tenant scope print the workspace's
 * actual market ("Dallas-Fort Worth") where the stored value is the neutral
 * `local`. Callers without it get the literal, which is still true.
 *
 * An absent term reads "term unspecified" rather than being omitted: silence
 * about how long a license runs is the single most expensive gap in a memo, and
 * it should look like a gap.
 */
export function summarizeRightsTerms(
  terms: RightsTerms,
  options: { localMarketLabel?: string | null } = {},
): string {
  const mediaLabel = terms.media.join(", ");
  let territoryLabel: string;
  if (terms.territory === "custom") {
    territoryLabel = terms.customTerritory ?? "custom";
  } else if (terms.territory === "local") {
    territoryLabel = options.localMarketLabel?.trim() || "local";
  } else {
    territoryLabel = terms.territory;
  }
  let termLabel: string;
  if (terms.termDescription) {
    termLabel = terms.termDescription;
  } else if (terms.termEnd) {
    termLabel = `through ${terms.termEnd.slice(0, 10)}`;
  } else {
    termLabel = "term unspecified";
  }
  const editSuffix = terms.editsAllowed ? ", edits allowed" : "";
  return `${mediaLabel} · ${territoryLabel} · ${termLabel}${editSuffix}`;
}

/**
 * Parse stored `rightsTerms` JSON back into terms, or null.
 *
 * Reads must not throw on a row written before this schema existed: those rows
 * are real memos with real bookings behind them, and a list that 500s because
 * one legacy row is shaped differently is worse than one that shows the row
 * without its summary line.
 */
export function readRightsTerms(value: unknown): RightsTerms | null {
  const parsed = RightsTermsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
