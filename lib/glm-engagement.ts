/**
 * Workspace engagement posture: is the tenant the producing company on this
 * job, or a hired vendor working under someone else's production?
 *
 * This distinction decides which line items are legitimately the tenant's to
 * charge. When the tenant is hired by another production company (or the client's own
 * production team, or a lead agency acting as producer) to supply a bounded
 * package (gear, an operator/DP, a specialty rig), the producer, additional
 * crew, craft services, expendables, media/data management, production
 * insurance, contingency, and production fee all belong to the company that
 * hired the tenant, not to the tenant. The estimator historically had no notion of this and
 * always priced a full production budget, so a gear-plus-DP vendor job came out
 * padded with a producer, gaffer, grip, craft, insurance, fee, and contingency
 * that were never the hired vendor's to bill.
 *
 * Default is prime_production. Only a clear signal that the tenant is working
 * under another producer flips it to hired_vendor, so a tenant-produced job is never
 * stripped of its legitimate production lines.
 */

export const GLM_ENGAGEMENT_POSTURES = [
  "prime_production",
  "hired_vendor",
] as const;

export type GlmEngagementPosture = (typeof GLM_ENGAGEMENT_POSTURES)[number];

export function isGlmEngagementPosture(
  value: unknown,
): value is GlmEngagementPosture {
  return (
    typeof value === "string" &&
    (GLM_ENGAGEMENT_POSTURES as readonly string[]).includes(value)
  );
}

/**
 * Line-item families that belong to the producing company, not to a hired
 * vendor. Surfaced for prompts and reviewer copy so the same list drives the
 * gate everywhere.
 */
export const HIRED_VENDOR_EXCLUDED_SCOPE = [
  "producer, line producer, executive producer",
  "production or on-set coordinator, production manager, AD",
  "gaffer, best boy, grip, electric, or any crew the hired vendor is not supplying",
  "lighting or grip packages the hired vendor does not own",
  "craft services, catering, meals",
  "expendables",
  "media/data management or DIT (unless the hired vendor is specifically engaged to do it)",
  "locations, permits, location fees",
  "art department, set build, talent",
  "production insurance",
  "production contingency",
  "production fee / company overhead markup, agency markup",
  "payroll burden on crew the hired vendor is not running",
] as const;

// Specific phrases that indicate the tenant is engaged by another producer to
// supply a bounded package. Kept deliberately specific so a tenant-produced job is not
// misread as a vendor job and stripped of legitimate production lines.
const BASE_HIRED_VENDOR_PATTERNS: readonly RegExp[] = [
  /\bhired\s+(?:by|to\s+provide|to\s+supply|as\s+(?:a\s+)?(?:vendor|dp|operator|shooter|crew))\b/i,
  /\b(?:sub[-\s]?vendor|sub[-\s]?contract(?:ed|or)?|sub[-\s]?rental\s+to)\b/i,
  /\bwe(?:'re|\s+are)\s+(?:just\s+)?(?:the\s+)?(?:vendor|hired\s+(?:gear|crew|dp|operator))\b/i,
  /\bas\s+(?:a\s+)?hired\s+vendor\b/i,
  /\bworking\s+under\s+(?:another|the)\b/i,
  /\banother\s+production\s+company\b/i,
  /\bproduction\s+company\s+(?:is|:)\s/i,
  /\b(?:our|this)\s+(?:company|team)\s+is\s+not\s+(?:the\s+)?(?:producer|producing|prime|lead)\b/i,
  /\b(?:gear|camera|package)\s*(?:\+|and|&|plus)\s*(?:operator|dp|shooter)\b/i,
  /\b(?:operator|dp|shooter)\s*(?:\+|and|&|plus)\s*(?:gear|camera|package)\b/i,
  /\bday\s+rate\s+for\s+(?:gear|camera|package|operator|dp)\b/i,
  /\bthey\s+(?:need|want|hired\s+(?:us|our\s+(?:company|team))\s+for)\s+(?:a\s+)?(?:dp|operator|camera|gear|shooter|package)\b/i,
  /\bhiring\s+(?:us|our\s+(?:company|team))\s+(?:for|to|as)\b/i,
  /\b(?:we|our\s+(?:company|team))\s+(?:are|is)?\s*(?:their|the\s+client'?s?)\s+vendor\b/i,
];

// Phrases that reaffirm the tenant is the producing company. Used to suppress a false
// vendor read and as the explicit human override in producer correction notes.
const BASE_PRIME_PATTERNS: readonly RegExp[] = [
  /\b(?:we|our\s+(?:company|team))\s+(?:are|is)?\s*(?:the\s+)?(?:prime|producer|producing|lead\s+production)\b/i,
  /\b(?:we|our\s+(?:company|team))\s+(?:are|is)?\s*produc(?:es|ing)\b/i,
  /\bfull[-\s]?service\s+production\b/i,
  /\b(?:we|our\s+(?:company|team))\s+runs?\s+the\s+(?:whole\s+)?(?:show|production|shoot|project)\b/i,
  /\bwe(?:'re|\s+are)\s+(?:the\s+)?produc(?:ing|er|tion\s+company)\b/i,
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function engagementPatterns(companyName?: string | null): {
  hired: readonly RegExp[];
  prime: readonly RegExp[];
} {
  const name = companyName?.trim();
  if (!name || name === "the production company") {
    return { hired: BASE_HIRED_VENDOR_PATTERNS, prime: BASE_PRIME_PATTERNS };
  }
  const company = escapeRegex(name);
  return {
    hired: [
      ...BASE_HIRED_VENDOR_PATTERNS,
      new RegExp(`\\b${company}\\s+is\\s+not\\s+(?:the\\s+)?(?:producer|producing|prime|lead)\\b`, "i"),
      new RegExp(`\\bhiring\\s+${company}\\s+(?:for|to|as)\\b`, "i"),
      new RegExp(`\\b${company}\\s+(?:is\\s+)?(?:their|the\\s+client'?s?)\\s+vendor\\b`, "i"),
    ],
    prime: [
      ...BASE_PRIME_PATTERNS,
      new RegExp(`\\b${company}\\s+(?:is\\s+)?(?:the\\s+)?(?:prime|producer|producing|lead\\s+production)\\b`, "i"),
      new RegExp(`\\b${company}\\s+(?:is\\s+)?produc(?:es|ing)\\b`, "i"),
      new RegExp(`\\b${company}\\s+runs?\\s+the\\s+(?:whole\\s+)?(?:show|production|shoot|project)\\b`, "i"),
    ],
  };
}

function countMatches(text: string, patterns: readonly RegExp[]): number {
  let hits = 0;
  for (const pattern of patterns) {
    if (pattern.test(text)) hits += 1;
  }
  return hits;
}

/**
 * Conservative keyword read of whether the free text describes the tenant as a hired
 * vendor. True only when at least one specific vendor phrase is present AND no
 * competing "the tenant is the producer" phrase is present, so an ambiguous or
 * prime-affirming brief never trips it.
 */
export function detectHiredVendorSignalFromText(
  text: string,
  companyName?: string | null,
): boolean {
  if (!text) return false;
  const patterns = engagementPatterns(companyName);
  const hired = countMatches(text, patterns.hired);
  if (hired === 0) return false;
  const prime = countMatches(text, patterns.prime);
  return prime === 0;
}

export type GlmEngagementResolution = {
  posture: GlmEngagementPosture;
  source: "producer_notes" | "model" | "heuristic" | "default";
  heuristicHiredVendor: boolean;
  /**
   * When true, the estimate must NOT be padded upward to hit a scenario budget
   * range. A hired-vendor estimate prices only the tenant's slice and is legitimately
   * small, so range-fill padding would re-inject exactly the producer / fee /
   * insurance / contingency lines that do not belong to the hired vendor.
   */
  disableUpwardRangePadding: boolean;
};

/**
 * Resolve the tenant's engagement posture from every available signal, in precedence
 * order:
 *   1. Producer correction notes (explicit human override) win outright.
 *   2. The estimator model's own declared posture (it decided while pricing).
 *   3. A conservative keyword read of the brief text as a fallback.
 *   4. Default prime_production.
 *
 * The keyword read also independently gates upward range padding, so an
 * estimate is never inflated toward a full-production range when the brief
 * reads like a vendor engagement, even if the model forgot to declare it.
 */
export function resolveGlmEngagementPosture(input: {
  modelPosture?: string | null;
  correctionNotes?: string | null;
  briefText?: string | null;
  companyName?: string | null;
}): GlmEngagementResolution {
  const correction = input.correctionNotes ?? "";
  const brief = input.briefText ?? "";

  const patterns = engagementPatterns(input.companyName);
  const heuristicHiredVendor = detectHiredVendorSignalFromText(
    brief,
    input.companyName,
  );

  const correctionHired = countMatches(correction, patterns.hired);
  const correctionPrime = countMatches(correction, patterns.prime);
  if (correctionPrime > 0 && correctionHired === 0) {
    return {
      posture: "prime_production",
      source: "producer_notes",
      heuristicHiredVendor,
      // A human said the tenant is the producer. Honor it; do not skip padding on a
      // heuristic hunch that contradicts the explicit note.
      disableUpwardRangePadding: false,
    };
  }
  if (correctionHired > 0 && correctionPrime === 0) {
    return {
      posture: "hired_vendor",
      source: "producer_notes",
      heuristicHiredVendor,
      disableUpwardRangePadding: true,
    };
  }

  if (isGlmEngagementPosture(input.modelPosture)) {
    const posture = input.modelPosture;
    return {
      posture,
      source: "model",
      heuristicHiredVendor,
      disableUpwardRangePadding:
        posture === "hired_vendor" || heuristicHiredVendor,
    };
  }

  if (heuristicHiredVendor) {
    return {
      posture: "hired_vendor",
      source: "heuristic",
      heuristicHiredVendor,
      disableUpwardRangePadding: true,
    };
  }

  return {
    posture: "prime_production",
    source: "default",
    heuristicHiredVendor,
    disableUpwardRangePadding: false,
  };
}
