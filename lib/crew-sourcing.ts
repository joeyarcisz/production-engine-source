import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { LIVE_PROJECT_BOOKING, LIVE_PROJECT_HOLD } from "@/lib/people/crew-conflicts";

/**
 * Crew sourcing: rank the CrewMember directory for a producer's "find crew"
 * query using signals that already exist in the data, no schema change.
 *
 * Read-only. It adds the signals a producer actually sources on: who they have
 * worked with before (collaboration history via ProjectCrew), availability in a
 * date window (Avail / Hold / Booking), rate fit, rating, tier, recency, and
 * reachability.
 *
 * The older, thinner ranking (filter, then reachable-first by tier) is not a
 * module here. It lives inline in GET /api/people/crew/suggest, which is where
 * the donor found it before hoisting it into a lib of its own. This header used
 * to describe itself as built alongside that lib and as leaving a `suggestCrew`
 * function alone; neither exists in this tree, so a reader chasing either found
 * nothing.
 *
 * Tenant scoping is enforced by the Prisma client extension (see lib/prisma.ts),
 * so there is no tenantId filter here.
 *
 * CrewMember.dayRate*Cents are INTEGER CENTS, like every other money column in
 * this schema. This header previously said whole dollars, which is worth being
 * blunt about: acting on it means a rate shown or compared at 100x. Everything
 * around it already disagreed. The maxDayRate parameter below documents cents,
 * the budget filter compares against these columns directly, and every display
 * path divides by 100 (app/app/crew/page.tsx, app/app/crew/[id]/page.tsx) or
 * formats with formatCents. The one live row reads 150000 / 200000, which is a
 * $1,500 to $2,000 day rate in cents and $150,000 a day in dollars.
 *
 * The scoring is a pure function (scoreCrewCandidate) so it is fully unit
 * testable and so the "why them" reasons shown to the producer are exactly the
 * signals that moved the score. Nothing here writes.
 */

export interface SourceCrewParams {
  /** Matched against CrewMember.role (exact, insensitive) OR headlinePosition (contains). */
  role?: string;
  /** Matched against CrewMember.canonicalDepartment (contains, insensitive). */
  department?: string;
  /** Matched against CrewMember.metroArea (contains, insensitive). */
  metro?: string;
  /** Free text over notes / tags / headlinePosition (gear, specialty, etc.). */
  keyword?: string;
  /** Minimum CrewMember.rating (1-5). Crew with no rating are NOT excluded. */
  minRating?: number;
  /**
   * Budget ceiling in INTEGER CENTS (the route converts the form's dollars). Crew whose KNOWN rate (dayRateCents, else
   * dayRateLowCents) is above this are excluded; crew with an unknown rate are kept
   * (we never hide someone just because we have not recorded their rate).
   */
  maxDayRate?: number;
  /**
   * Lowest acceptable priority tier. Omitted means no tier filter at all, so
   * crew with no tier recorded stay in the results.
   */
  minTier?: "A" | "B" | "C" | "D";
  /**
   * Boost crew who have shared a project with this Person (any of their crew
   * projections). The classic "who else was on that job" source.
   */
  workedWithPersonId?: string;
  /** Availability window start (inclusive). Requires availableTo. */
  availableFrom?: Date;
  /** Availability window end (inclusive). Requires availableFrom. */
  availableTo?: Date;
  /** Max results returned. Default 20, hard cap 100. */
  limit?: number;
}

export type CrewAvailability = "available" | "conflict" | "unknown";

export interface SourcedCrew {
  id: string;
  personId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  headlinePosition: string | null;
  metroArea: string | null;
  canonicalDepartment: string | null;
  priorityTier: string | null;
  /** Whole dollars. */
  dayRateCents: number | null;
  dayRateLowCents: number | null;
  dayRateHighCents: number | null;
  rating: number | null;
  lastBooked: Date | null;
  hasDirectContact: boolean;
  /** Count of the company's projects this person has been crewed on. */
  collaborations: number;
  /** True when they shared a project with workedWithPersonId. */
  workedWithTarget: boolean;
  availability: CrewAvailability;
  score: number;
  /** Human-readable signals that moved the score, highest first. */
  why: string[];
}

// Scoring weights. Named so the ranking is transparent and tunable. Higher =
// stronger pull. Collaboration is intentionally the dominant signal: a producer
// trusts someone they have actually worked with over any directory attribute.
const WEIGHTS = {
  workedWithTarget: 30,
  collaborationPerProject: 4,
  collaborationCap: 24, // up to 6 shared projects counts
  available: 12,
  conflict: -1000, // effectively drops conflicted crew when a window is set
  ratingPerPoint: 3, // rating 1-5 -> up to 15
  tierA: 8,
  tierB: 5,
  tierC: 2,
  tierD: 0,
  rateFit: 6, // known rate at or under budget
  recentlyBooked: 4, // booked within the last 12 months
  reachable: 2, // has email or phone
} as const;

const TWELVE_MONTHS_MS = 365 * 24 * 60 * 60 * 1000;

/** Candidate row shape the scorer needs (subset of CrewMember). */
export interface CrewCandidate {
  id: string;
  personId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  headlinePosition: string | null;
  metroArea: string | null;
  canonicalDepartment: string | null;
  priorityTier: string | null;
  dayRateCents: number | null;
  dayRateLowCents: number | null;
  dayRateHighCents: number | null;
  rating: number | null;
  lastBooked: Date | null;
}

/** Per-candidate context assembled from the batch lookups. */
export interface CrewScoreContext {
  collaborations: number;
  workedWithTarget: boolean;
  availability: CrewAvailability;
  /** "now" passed in so scoring is deterministic and testable. */
  now: number;
  /** Budget ceiling in whole dollars, if the producer set one. */
  maxDayRate?: number;
}

function tierWeight(tier: string | null): number {
  switch ((tier || "").toUpperCase()) {
    case "A":
      return WEIGHTS.tierA;
    case "B":
      return WEIGHTS.tierB;
    case "C":
      return WEIGHTS.tierC;
    default:
      return WEIGHTS.tierD;
  }
}

/** Known rate in whole dollars: explicit dayRateCents, else the low band, else null. */
export function knownDayRate(
  c: Pick<CrewCandidate, "dayRateCents" | "dayRateLowCents">,
): number | null {
  if (c.dayRateCents != null) return c.dayRateCents;
  if (c.dayRateLowCents != null) return c.dayRateLowCents;
  return null;
}

/**
 * Pure scorer: given a candidate and its context, return a score and the
 * ordered list of human-readable reasons. No I/O, fully deterministic.
 */
export function scoreCrewCandidate(
  c: CrewCandidate,
  ctx: CrewScoreContext,
): { score: number; why: string[] } {
  const reasons: { label: string; weight: number }[] = [];

  if (ctx.workedWithTarget) {
    reasons.push({
      label: "Worked together before",
      weight: WEIGHTS.workedWithTarget,
    });
  }
  if (ctx.collaborations > 0) {
    const w = Math.min(
      ctx.collaborations * WEIGHTS.collaborationPerProject,
      WEIGHTS.collaborationCap,
    );
    const projectWord = ctx.collaborations === 1 ? "project" : "projects";
    reasons.push({
      label: `${ctx.collaborations} ${projectWord} with the team`,
      weight: w,
    });
  }

  if (ctx.availability === "available") {
    reasons.push({
      label: "Available in your window",
      weight: WEIGHTS.available,
    });
  } else if (ctx.availability === "conflict") {
    reasons.push({ label: "Booked in your window", weight: WEIGHTS.conflict });
  }

  if (c.rating != null && c.rating > 0) {
    reasons.push({
      label: `Rated ${c.rating}/5`,
      weight: c.rating * WEIGHTS.ratingPerPoint,
    });
  }

  const tw = tierWeight(c.priorityTier);
  if (tw > 0) {
    reasons.push({ label: `Tier ${c.priorityTier}`, weight: tw });
  }

  if (ctx.maxDayRate != null) {
    const rate = knownDayRate(c);
    if (rate != null && rate <= ctx.maxDayRate) {
      reasons.push({ label: "Within budget", weight: WEIGHTS.rateFit });
    }
  }

  if (c.lastBooked && ctx.now - c.lastBooked.getTime() <= TWELVE_MONTHS_MS) {
    reasons.push({ label: "Booked recently", weight: WEIGHTS.recentlyBooked });
  }

  if (c.email || c.phone) {
    reasons.push({
      label: "Direct contact on file",
      weight: WEIGHTS.reachable,
    });
  }

  const score = reasons.reduce((sum, r) => sum + r.weight, 0);
  const why = reasons
    .slice()
    .sort((a, b) => b.weight - a.weight)
    .filter((r) => r.weight > 0)
    .map((r) => r.label);

  return { score, why };
}

/** Exported for tests/platform/crew-roster-bookable.test.ts. */
export function buildWhere(params: SourceCrewParams): Prisma.CrewMemberWhereInput {
  const and: Prisma.CrewMemberWhereInput[] = [];

  // Tier is an optional narrowing, not a precondition. The pre-fix code always
  // applied the "C" whitelist, so every crew row with a NULL priorityTier was
  // unreachable even when the producer picked "Min tier: Any" - and NULL is
  // what the crew form writes, because tier is only ever set by the bulk
  // directory import. Filter only when a tier was actually requested.
  const minTier = params.minTier?.toUpperCase();
  if (minTier) {
    const tierWhitelist =
      minTier === "A"
        ? ["A"]
        : minTier === "B"
          ? ["A", "B"]
          : minTier === "D"
            ? ["A", "B", "C", "D"]
            : ["A", "B", "C"];
    and.push({ priorityTier: { in: tierWhitelist } });
  }

  const role = params.role?.trim();
  if (role) {
    and.push({
      OR: [
        { role: { equals: role, mode: "insensitive" } },
        { headlinePosition: { contains: role, mode: "insensitive" } },
      ],
    });
  }
  const department = params.department?.trim();
  if (department) {
    and.push({
      canonicalDepartment: { contains: department, mode: "insensitive" },
    });
  }
  const metro = params.metro?.trim();
  if (metro) and.push({ metroArea: { contains: metro, mode: "insensitive" } });

  const keyword = params.keyword?.trim();
  if (keyword) {
    and.push({
      OR: [
        { notes: { contains: keyword, mode: "insensitive" } },
        { tags: { contains: keyword, mode: "insensitive" } },
        { headlinePosition: { contains: keyword, mode: "insensitive" } },
        { role: { contains: keyword, mode: "insensitive" } },
      ],
    });
  }

  if (params.minRating != null) {
    and.push({ rating: { gte: params.minRating } });
  }

  // Budget: exclude crew whose KNOWN rate is over the ceiling, keep unknowns.
  if (params.maxDayRate != null) {
    const cap = params.maxDayRate;
    and.push({
      OR: [
        { dayRateCents: { lte: cap } },
        { AND: [{ dayRateCents: null }, { dayRateLowCents: { lte: cap } }] },
        { AND: [{ dayRateCents: null }, { dayRateLowCents: null }] },
      ],
    });
  }

  return {
    deletedAt: null,
    ...(and.length > 0 ? { AND: and } : {}),
  };
}

const CANDIDATE_SELECT = {
  id: true,
  personId: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  headlinePosition: true,
  metroArea: true,
  canonicalDepartment: true,
  priorityTier: true,
  dayRateCents: true,
  dayRateLowCents: true,
  dayRateHighCents: true,
  rating: true,
  lastBooked: true,
} as const;

/** Crew member ids that have a non-cancelled Booking or live Hold overlapping [from,to]. */
async function loadConflictedIds(
  ids: string[],
  from: Date,
  to: Date,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const [bookings, holds] = await Promise.all([
    prisma.booking.findMany({
      where: {
        resourceType: "PERSON",
        resourceId: { in: ids },
        status: { not: "CANCELLED" },
        startsAt: { lt: to },
        endsAt: { gt: from },
        AND: [LIVE_PROJECT_BOOKING],
      },
      select: { resourceId: true },
    }),
    prisma.hold.findMany({
      where: {
        resourceType: "PERSON",
        resourceId: { in: ids },
        status: { in: ["pending", "confirmed"] },
        startDate: { lt: to },
        endDate: { gt: from },
        AND: [LIVE_PROJECT_HOLD],
      },
      select: { resourceId: true },
    }),
  ]);
  const set = new Set<string>();
  for (const b of bookings) if (b.resourceId) set.add(b.resourceId);
  for (const h of holds) if (h.resourceId) set.add(h.resourceId);
  return set;
}

/** Crew member ids that posted an "available" Avail window overlapping [from,to]. */
async function loadAvailableIds(
  ids: string[],
  from: Date,
  to: Date,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await prisma.avail.findMany({
    where: {
      crewMemberId: { in: ids },
      startDate: { lte: to },
      endDate: { gte: from },
    },
    select: { crewMemberId: true, status: true },
  });
  const set = new Set<string>();
  for (const r of rows) {
    const s = (r.status || "").toLowerCase();
    // "available" but not "unavailable".
    if (r.crewMemberId && s.includes("avail") && !s.includes("unavail")) {
      set.add(r.crewMemberId);
    }
  }
  return set;
}

/** Map of crewMemberId -> count of distinct company projects they were crewed on. */
async function loadCollaborationCounts(
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.projectCrew.findMany({
    where: { crewMemberId: { in: ids } },
    select: { crewMemberId: true, projectId: true },
  });
  const map = new Map<string, number>();
  const projects = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.crewMemberId) continue;
    const values = projects.get(row.crewMemberId) ?? new Set<string>();
    values.add(row.projectId);
    projects.set(row.crewMemberId, values);
  }
  for (const [crewMemberId, projectIds] of projects)
    map.set(crewMemberId, projectIds.size);
  return map;
}

/** Crew member ids that shared a project with the target person's crew projections. */
async function loadWorkedWithIds(
  candidateIds: string[],
  targetPersonId: string,
): Promise<Set<string>> {
  if (candidateIds.length === 0) return new Set();
  const targetCrew = await prisma.crewMember.findMany({
    where: { personId: targetPersonId },
    select: { id: true },
  });
  if (!targetCrew.length) return new Set();
  const targetAssignments = await prisma.projectCrew.findMany({
    where: { crewMemberId: { in: targetCrew.map((row) => row.id) } },
    select: { projectId: true },
  });
  const projectIds = [
    ...new Set(targetAssignments.map((row) => row.projectId)),
  ];
  if (!projectIds.length) return new Set();
  const collaborators = await prisma.projectCrew.findMany({
    where: {
      projectId: { in: projectIds },
      crewMemberId: { in: candidateIds },
    },
    select: { crewMemberId: true },
  });
  return new Set(
    collaborators.flatMap((row) =>
      row.crewMemberId ? [row.crewMemberId] : [],
    ),
  );
}

/**
 * Rank crew for a sourcing query. Read-only. Returns at most `limit` results,
 * highest score first, each carrying the signals that ranked it.
 *
 * `now` is injectable for deterministic tests; defaults to the call time.
 */
export async function sourceCrew(
  params: SourceCrewParams,
  now: number = Date.now(),
): Promise<SourcedCrew[]> {
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));
  let where = buildWhere(params);
  if (params.keyword?.trim() && jevSearchEnabled()) {
    const eligibleWhere = buildWhere({ ...params, keyword: undefined });
    const candidates = await prisma.crewMember.findMany({
      where: eligibleWhere, select: { id: true, name: true, role: true, headlinePosition: true, canonicalDepartment: true, metroArea: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const semanticIds = await semanticSearchIds(params.keyword, candidates.map(row => ({ id: row.id, title: row.name, description: [row.role, row.headlinePosition, row.canonicalDepartment, row.metroArea].filter(Boolean).join(" ") })));
    where = { OR: [where, { AND: [eligibleWhere, { id: { in: semanticIds } }] }] };
  }

  // Pull a generous pool, then score + trim. Cap keeps the secondary lookups
  // bounded regardless of directory size.
  const pool = await prisma.crewMember.findMany({
    where,
    orderBy: [{ priorityTier: "asc" }, { lastBooked: "desc" }, { name: "asc" }],
    take: 200,
    select: CANDIDATE_SELECT,
  });

  const ids = pool.map((c) => c.id);
  const hasWindow = Boolean(params.availableFrom && params.availableTo);

  const [collab, conflicted, available, workedWith] = await Promise.all([
    loadCollaborationCounts(ids),
    hasWindow
      ? loadConflictedIds(ids, params.availableFrom!, params.availableTo!)
      : Promise.resolve(new Set<string>()),
    hasWindow
      ? loadAvailableIds(ids, params.availableFrom!, params.availableTo!)
      : Promise.resolve(new Set<string>()),
    params.workedWithPersonId
      ? loadWorkedWithIds(ids, params.workedWithPersonId)
      : Promise.resolve(new Set<string>()),
  ]);

  const scored: SourcedCrew[] = pool.map((c) => {
    const availability: CrewAvailability = !hasWindow
      ? "unknown"
      : conflicted.has(c.id)
        ? "conflict"
        : available.has(c.id)
          ? "available"
          : "unknown";

    const collaborations = collab.get(c.id) ?? 0;
    const workedWithTarget = workedWith.has(c.id);

    const { score, why } = scoreCrewCandidate(c, {
      collaborations,
      workedWithTarget,
      availability,
      now,
      maxDayRate: params.maxDayRate,
    });

    return {
      id: c.id,
      personId: c.personId,
      name: c.name,
      email: c.email,
      phone: c.phone,
      role: c.role,
      headlinePosition: c.headlinePosition,
      metroArea: c.metroArea,
      canonicalDepartment: c.canonicalDepartment,
      priorityTier: c.priorityTier,
      dayRateCents: c.dayRateCents,
      dayRateLowCents: c.dayRateLowCents,
      dayRateHighCents: c.dayRateHighCents,
      rating: c.rating,
      lastBooked: c.lastBooked,
      hasDirectContact: Boolean(c.email || c.phone),
      collaborations,
      workedWithTarget,
      availability,
      score,
      why,
    };
  });

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.collaborations !== a.collaborations)
        return b.collaborations - a.collaborations;
      if (a.hasDirectContact !== b.hasDirectContact)
        return a.hasDirectContact ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}
