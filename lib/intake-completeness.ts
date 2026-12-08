/**
 * Brief intake completeness scoring (Phase 3).
 *
 * Pure function: takes a Brief shape, returns a 0-100 score plus the
 * list of missing-or-unknown fields. The scoring weights mirror the
 * spec's section 5:
 *
 *   Client / brand          15%
 *   Primary contact         15%
 *   Deliverables            15%
 *   Dates                   15%
 *   Budget                  10%
 *   Locations               10%
 *   Creative brief          10%
 *   Crew / scope clarity    10%
 *
 * The scoring is generous about partial credit, the producer
 * shouldn't see a 0% just because one of three fields is missing.
 * Each band returns a 0-1 ratio that gets multiplied by its weight,
 * so within a band you can score 0%, 50%, or 100% depending on how
 * many sub-signals are present.
 *
 * The "missing" list feeds the intake review screen and the Create +
 * Build Checklist action: it's what the producer needs to chase to
 * fully qualify the lead.
 */
import type { Brief } from "@prisma/client";
import type { ParsedBrief } from "./parse-brief";
import {
  MISSING_INFO_REVIEW_CATEGORIES,
  type MissingInfoCategoryId,
} from "./intake-types";

export interface CompletenessBand {
  key: string;
  label: string;
  weight: number;
  /** 0-1 score within this band. */
  ratio: number;
  /** Free-form note about what's missing or what was found. */
  note: string;
}

export interface CompletenessResult {
  /** 0-100 integer score. */
  score: number;
  bands: CompletenessBand[];
  missing: string[];
}

/** Subset of Brief columns the scorer needs. */
export type BriefScorable = Pick<
  Brief,
  | "rawText"
  | "clientName"
  | "agency"
  | "primaryContactName"
  | "primaryContactEmail"
  | "primaryContactPhone"
  | "targetStartDate"
  | "targetEndDate"
  | "deliveryDeadline"
  | "proposalDueDate"
  | "scheduleFlexibility"
  | "budgetKnown"
  | "budgetRangeMinCents"
  | "budgetRangeMaxCents"
  | "projectType"
  | "intakeStage"
  | "parsedBrief"
>;

const BAND_DEFS: Array<{
  key: string;
  label: string;
  weight: number;
  evaluate: (brief: BriefScorable, parsed: ParsedBrief | null) => {
    ratio: number;
    note: string;
  };
}> = [
  {
    key: "client",
    label: "Client / brand",
    weight: 15,
    evaluate: (brief) => {
      const has = Boolean(brief.clientName?.trim());
      return {
        ratio: has ? 1 : 0,
        note: has
          ? `Client: ${brief.clientName}`
          : "No client / brand named yet.",
      };
    },
  },
  {
    key: "contact",
    label: "Primary contact",
    weight: 15,
    evaluate: (brief) => {
      const sub = [
        Boolean(brief.primaryContactName?.trim()),
        Boolean(brief.primaryContactEmail?.trim()),
        Boolean(brief.primaryContactPhone?.trim()),
      ];
      const filled = sub.filter(Boolean).length;
      const missingBits: string[] = [];
      if (!sub[0]) missingBits.push("name");
      if (!sub[1]) missingBits.push("email");
      if (!sub[2]) missingBits.push("phone");
      return {
        ratio: filled / 3,
        note:
          filled === 3
            ? `Primary contact: ${brief.primaryContactName}`
            : `Primary contact missing ${missingBits.join(", ")}.`,
      };
    },
  },
  {
    key: "deliverables",
    label: "Deliverables",
    weight: 15,
    evaluate: (_brief, parsed) => {
      const count = parsed?.deliverables?.length ?? 0;
      if (count === 0) {
        return { ratio: 0, note: "No deliverables defined yet." };
      }
      // 1 deliverable → 0.5; 2 → 0.75; 3+ → 1.0. Conservative band.
      const ratio = Math.min(1, 0.25 + count * 0.25);
      return { ratio, note: `${count} deliverable${count === 1 ? "" : "s"} parsed.` };
    },
  },
  {
    key: "dates",
    label: "Dates",
    weight: 15,
    evaluate: (brief) => {
      const sub = [
        brief.targetStartDate,
        brief.targetEndDate,
        brief.deliveryDeadline,
      ];
      const filled = sub.filter((d) => d != null).length;
      const missingBits: string[] = [];
      if (!brief.targetStartDate) missingBits.push("shoot start");
      if (!brief.targetEndDate) missingBits.push("shoot end");
      if (!brief.deliveryDeadline) missingBits.push("delivery deadline");
      return {
        ratio: filled / 3,
        note:
          filled === 3
            ? "Shoot window + delivery deadline locked."
            : `Date${missingBits.length === 1 ? "" : "s"} missing: ${missingBits.join(", ")}.`,
      };
    },
  },
  {
    key: "budget",
    label: "Budget",
    weight: 10,
    evaluate: (brief) => {
      if (!brief.budgetKnown) {
        return { ratio: 0, note: "Budget not yet shared." };
      }
      const hasMin = brief.budgetRangeMinCents != null;
      const hasMax = brief.budgetRangeMaxCents != null;
      if (hasMin && hasMax) {
        return {
          ratio: 1,
          // PE seam (C2): the columns are integer cents; the note is dollars.
          note: `Budget range: $${Math.round((brief.budgetRangeMinCents ?? 0) / 100).toLocaleString()} – $${Math.round((brief.budgetRangeMaxCents ?? 0) / 100).toLocaleString()}.`,
        };
      }
      if (hasMin || hasMax) {
        return { ratio: 0.5, note: "Budget known but range incomplete." };
      }
      return { ratio: 0.25, note: "Budget known but no range entered." };
    },
  },
  {
    key: "locations",
    label: "Locations",
    weight: 10,
    evaluate: (_brief, parsed) => {
      const count = parsed?.locations?.length ?? 0;
      if (count === 0) {
        return { ratio: 0, note: "No locations identified yet." };
      }
      const ratio = Math.min(1, 0.4 + count * 0.3);
      return {
        ratio,
        note: `${count} location${count === 1 ? "" : "s"} parsed.`,
      };
    },
  },
  {
    key: "brief",
    label: "Creative brief",
    weight: 10,
    evaluate: (brief, parsed) => {
      const len = brief.rawText?.length ?? 0;
      // Length is a proxy, a 1-line brief gets little credit even if
      // the parser ran. 200+ chars is the floor for "real brief"; 800+
      // is full credit. Parsed unknowns being ZERO is also a positive
      // signal because it suggests the brief was clear.
      const lenRatio =
        len >= 800 ? 1 : len >= 200 ? 0.7 : len >= 50 ? 0.3 : 0;
      const parsedBoost = parsed && parsed.unknowns.length === 0 ? 0.1 : 0;
      const ratio = Math.min(1, lenRatio + parsedBoost);
      return {
        ratio,
        note:
          len >= 200
            ? `Brief: ${len.toLocaleString()} chars` +
              (parsed && parsed.unknowns.length > 0
                ? `, ${parsed.unknowns.length} open question${parsed.unknowns.length === 1 ? "" : "s"}.`
                : ".")
            : "Raw brief text is too short to be useful.",
      };
    },
  },
  {
    key: "scope",
    label: "Crew / scope clarity",
    weight: 10,
    evaluate: (brief, parsed) => {
      // Three signals: project type set, schedule flexibility set,
      // and parsed crew/equipment lists non-empty (or at least one of
      // them present).
      const sub = [
        Boolean(brief.projectType),
        Boolean(brief.scheduleFlexibility),
        Boolean(
          (parsed?.crew?.length ?? 0) > 0 ||
            (parsed?.equipment?.length ?? 0) > 0,
        ),
      ];
      const filled = sub.filter(Boolean).length;
      return {
        ratio: filled / 3,
        note:
          filled === 3
            ? "Project type, flexibility, and scope hints all in."
            : filled === 0
              ? "No project type, schedule flexibility, or scope hints yet."
              : `${filled}/3 scope signals present.`,
      };
    },
  },
];

export function scoreBriefIntake(brief: BriefScorable): CompletenessResult {
  const parsed = brief.parsedBrief
    ? (brief.parsedBrief as unknown as ParsedBrief)
    : null;

  const bands: CompletenessBand[] = BAND_DEFS.map((def) => {
    const { ratio, note } = def.evaluate(brief, parsed);
    return {
      key: def.key,
      label: def.label,
      weight: def.weight,
      ratio: Math.max(0, Math.min(1, ratio)),
      note,
    };
  });

  const score = Math.round(
    bands.reduce((acc, b) => acc + b.weight * b.ratio, 0),
  );

  // Anything under 0.5 ratio counts as "still missing meaningful info."
  const missing = bands
    .filter((b) => b.ratio < 0.5)
    .map((b) => `${b.label}: ${b.note}`);

  return { score, bands, missing };
}

/**
 * Generate a starter checklist from a parsed brief: used by the
 * "Create + Build Checklist" action and by the intake review screen.
 *
 * Pulls from the parser's `unknowns` and `recommended_next_steps`,
 * plus the missing fields surfaced by scoreBriefIntake. Deduped,
 * ordered: completeness gaps first, then unknowns, then recommended
 * steps.
 */
export interface ChecklistItem {
  id: string;
  label: string;
  source: "completeness" | "parsed_unknown" | "next_step";
}

export function buildIntakeChecklist(
  brief: BriefScorable,
): ChecklistItem[] {
  const result = scoreBriefIntake(brief);
  const parsed = brief.parsedBrief
    ? (brief.parsedBrief as unknown as ParsedBrief)
    : null;

  const items: ChecklistItem[] = [];
  const seen = new Set<string>();

  const push = (label: string, source: ChecklistItem["source"]) => {
    const key = label.toLowerCase().trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push({
      id: `${source}-${items.length}`,
      label,
      source,
    });
  };

  for (const band of result.bands) {
    if (band.ratio >= 0.5) continue;
    push(band.note, "completeness");
  }
  if (parsed) {
    for (const u of parsed.unknowns) push(u, "parsed_unknown");
    for (const step of parsed.recommended_next_steps)
      push(step, "next_step");
  }

  return items;
}

export type MissingInfoCategoryStatus = "present" | "missing" | "needs_review";

export interface MissingInfoReviewCategory {
  id: MissingInfoCategoryId;
  label: string;
  description: string;
  status: MissingInfoCategoryStatus;
  note: string;
}

const CORE_MISSING_INFO_CATEGORIES = new Set<MissingInfoCategoryId>([
  "client_brand",
  "primary_contact",
  "shoot_date",
  "timeline_deadline",
  "budget",
  "deliverables",
]);

function hasRawSignal(raw: string, terms: string[]): boolean {
  return terms.some((term) => raw.includes(term));
}

function categoryStatus(
  id: MissingInfoCategoryId,
  signal: boolean,
  presentNote: string,
  emptyNote: string,
): Pick<MissingInfoReviewCategory, "status" | "note"> {
  if (signal) return { status: "present", note: presentNote };
  return {
    status: CORE_MISSING_INFO_CATEGORIES.has(id) ? "missing" : "needs_review",
    note: emptyNote,
  };
}

export function buildMissingInfoReviewCategories(
  brief: BriefScorable,
): MissingInfoReviewCategory[] {
  const parsed = brief.parsedBrief
    ? (brief.parsedBrief as unknown as ParsedBrief)
    : null;
  const raw = (brief.rawText ?? "").toLowerCase();
  const parsedClient = parsed?.client?.trim() ?? "";
  const parsedAgency = parsed?.agency?.trim() ?? "";
  const parsedContact = parsed?.contacts?.[0];
  const parsedDates = parsed?.dates;

  const signals = {
    client_brand: categoryStatus(
      "client_brand",
      Boolean(brief.clientName?.trim() || parsedClient),
      brief.clientName?.trim() || parsedClient || "Client / brand signal found.",
      "No client / brand signal yet.",
    ),
    agency: categoryStatus(
      "agency",
      Boolean(brief.agency?.trim() || parsedAgency || hasRawSignal(raw, ["agency", "aor"])),
      brief.agency?.trim() || parsedAgency || "Agency signal found.",
      "No agency signal yet; confirm direct-to-brand if none.",
    ),
    primary_contact: categoryStatus(
      "primary_contact",
      Boolean(
        brief.primaryContactName?.trim() ||
          brief.primaryContactEmail?.trim() ||
          brief.primaryContactPhone?.trim() ||
          parsedContact,
      ),
      brief.primaryContactName?.trim() ||
        parsedContact?.name ||
        "Primary contact signal found.",
      "No primary contact signal yet.",
    ),
    shoot_date: categoryStatus(
      "shoot_date",
      Boolean(
        brief.targetStartDate ||
          brief.targetEndDate ||
          parsedDates?.shoot_start ||
          parsedDates?.shoot_end ||
          hasRawSignal(raw, ["shoot date", "shoot day", "production date", "film date"]),
      ),
      "Shoot date or production window signal found.",
      "No shoot date or production window signal yet.",
    ),
    timeline_deadline: categoryStatus(
      "timeline_deadline",
      Boolean(
        brief.proposalDueDate ||
          brief.deliveryDeadline ||
          brief.scheduleFlexibility ||
          parsedDates?.delivery ||
          parsedDates?.proposal_due ||
          hasRawSignal(raw, ["deadline", "due", "deliver by", "turnaround", "timeline"]),
      ),
      "Timeline or deadline signal found.",
      "No timeline or deadline signal yet.",
    ),
    budget: categoryStatus(
      "budget",
      Boolean(
        brief.budgetKnown ||
          brief.budgetRangeMinCents != null ||
          brief.budgetRangeMaxCents != null ||
          parsed?.budget_clues?.trim() ||
          hasRawSignal(raw, ["budget", "estimate", "quote", "$", "dollars"]),
      ),
      "Budget signal found.",
      "No budget signal yet.",
    ),
    deliverables: categoryStatus(
      "deliverables",
      Boolean(
        (parsed?.deliverables?.length ?? 0) > 0 ||
          hasRawSignal(raw, [
            "deliverable",
            "deliverables",
            "cutdown",
            "cutdowns",
            "spot",
            "spots",
            "video",
            "photos",
            "stills",
          ]),
      ),
      "Deliverable signal found.",
      "No deliverable count, runtime, or output signal yet.",
    ),
    aspect_ratios_versions: categoryStatus(
      "aspect_ratios_versions",
      hasRawSignal(raw, [
        "16:9",
        "9:16",
        "1:1",
        "4:5",
        "vertical",
        "horizontal",
        "version",
        "versions",
        "cutdown",
        "platform",
      ]),
      "Version or aspect-ratio signal found.",
      "No aspect ratio, platform version, or cutdown signal yet.",
    ),
    usage_rights: categoryStatus(
      "usage_rights",
      hasRawSignal(raw, [
        "usage",
        "rights",
        "license",
        "licensing",
        "term",
        "territory",
        "exclusivity",
        "release",
        "releases",
      ]),
      "Usage or rights signal found.",
      "No usage rights, term, territory, or release signal yet.",
    ),
    locations: categoryStatus(
      "locations",
      Boolean(
        (parsed?.locations?.length ?? 0) > 0 ||
          hasRawSignal(raw, ["location", "locations", "studio", "office", "on-site", "onsite"]),
      ),
      "Location signal found.",
      "No location signal yet.",
    ),
    travel: categoryStatus(
      "travel",
      hasRawSignal(raw, ["travel", "flight", "hotel", "lodging", "mileage", "per diem"]),
      "Travel signal found.",
      "No travel signal yet; confirm whether local crew can cover it.",
    ),
    crew_needs: categoryStatus(
      "crew_needs",
      Boolean(
        (parsed?.crew?.length ?? 0) > 0 ||
          hasRawSignal(raw, ["crew", "dp", "producer", "gaffer", "sound", "hmua", "stylist"]),
      ),
      "Crew signal found.",
      "No crew-role signal yet.",
    ),
    gear_needs: categoryStatus(
      "gear_needs",
      Boolean(
        (parsed?.equipment?.length ?? 0) > 0 ||
          hasRawSignal(raw, ["camera", "lighting", "grip", "audio", "drone", "gear", "equipment"]),
      ),
      "Gear signal found.",
      "No gear or equipment signal yet.",
    ),
    talent: categoryStatus(
      "talent",
      hasRawSignal(raw, [
        "talent",
        "actor",
        "actors",
        "cast",
        "creator",
        "influencer",
        "voiceover",
        "vo",
        "extra",
        "extras",
      ]),
      "Talent signal found.",
      "No talent, cast, creator, or VO signal yet.",
    ),
    permits: categoryStatus(
      "permits",
      hasRawSignal(raw, ["permit", "permits", "city", "street", "sidewalk", "fire marshal"]),
      "Permit signal found.",
      "No permit signal yet.",
    ),
    insurance_coi: categoryStatus(
      "insurance_coi",
      hasRawSignal(raw, ["insurance", "coi", "certificate of insurance", "endorsement"]),
      "Insurance or COI signal found.",
      "No insurance or COI signal yet.",
    ),
    drone_faa: categoryStatus(
      "drone_faa",
      hasRawSignal(raw, ["drone", "faa", "airspace", "uas", "aerial"]),
      "Drone / FAA signal found.",
      "No drone or FAA signal yet.",
    ),
    music_licensing: categoryStatus(
      "music_licensing",
      hasRawSignal(raw, ["music", "needle drop", "license", "track", "song", "composer"]),
      "Music or licensing signal found.",
      "No music or licensing signal yet.",
    ),
    post_scope: categoryStatus(
      "post_scope",
      hasRawSignal(raw, [
        "edit",
        "editing",
        "color",
        "sound mix",
        "audio mix",
        "graphics",
        "motion",
        "review rounds",
        "post",
      ]),
      "Post-production scope signal found.",
      "No post-production scope signal yet.",
    ),
    approval_contact: categoryStatus(
      "approval_contact",
      Boolean(
        brief.primaryContactName?.trim() ||
          parsedContact ||
          hasRawSignal(raw, ["approve", "approval", "sign off", "signoff", "decision maker"]),
      ),
      "Approval contact signal found.",
      "No approval-contact signal yet.",
    ),
    risk_flags: categoryStatus(
      "risk_flags",
      Boolean((parsed?.risks?.length ?? 0) > 0),
      `${parsed?.risks?.length ?? 0} risk flag${(parsed?.risks?.length ?? 0) === 1 ? "" : "s"} found.`,
      "No risk flags yet; run the Assistant Producer review for a deeper pass.",
    ),
  } satisfies Record<
    MissingInfoCategoryId,
    Pick<MissingInfoReviewCategory, "status" | "note">
  >;

  return MISSING_INFO_REVIEW_CATEGORIES.map((category) => ({
    ...category,
    ...signals[category.id],
  }));
}
