/**
 * Role matching for the crew directory.
 *
 * `CrewMember.role` is a free-text column fed by imports, by CrewBot, and by
 * hand, while the Role dropdown offers the curated `CREW_ROLES` list. The old
 * filter did exact string equality between the two, so it hid every row whose
 * role spelled the same job differently: "Director of Photography /
 * Cinematographer", "DP", "Director of Photography - Independent Film".
 *
 * The rule here is deliberately simple:
 *
 *   1. Case-insensitive match on `role` and `headlinePosition`, on whole WORDS
 *      rather than exact strings. Almost every variant spells the canonical
 *      title out and then qualifies it, so this recovers the bulk of it.
 *   2. A small curated alias list for the titles whose real-world spelling
 *      does not contain the canonical string at all: abbreviations, and the
 *      long forms of the AD titles.
 *
 * Matching is word-boundary aware in both directions. The in-memory
 * `crewRoleMatches` and the Postgres regex from `crewRoleRegex` implement the
 * same contract, so a two-letter alias like "PA" can never match the middle of
 * an unrelated word: a Scenic Painter is not a Production Assistant.
 */
import { prisma } from "@/lib/prisma";

/** Lowercase, collapse every run of non-alphanumerics to a single space. */
export function normalizeRoleText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Extra search terms per canonical role, keyed by the exact `CREW_ROLES`
 * value. Only roles whose real data does not contain the canonical string
 * appear here; everything else is covered by the whole-word rule.
 */
export const CREW_ROLE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "Director of Photography": ["dp", "cinematographer", "cinematography"],
  "1st AD": ["first assistant director", "1st assistant director"],
  "2nd AD": ["second assistant director", "2nd assistant director"],
  "AC / 1st AC": ["1st ac", "first assistant camera"],
  "AC / 2nd AC": ["2nd ac", "second assistant camera", "clapper loader"],
  DIT: ["digital imaging technician"],
  "Production Assistant": ["pa"],
  "Camera PA": ["camera production assistant"],
  "Key Makeup Artist": ["makeup artist", "mua"],
  "Key Hair Stylist": ["hair stylist"],
  "MUA / Hair": ["mua", "makeup artist", "hair stylist"],
  "Sound Mixer": ["audio mixer"],
  "Production Sound Mixer": ["sound mixer", "location sound"],
  "Motion Graphics Designer": ["motion designer", "motion graphics"],
  "VFX Artist / Compositor": ["compositor", "vfx artist"],
  "Unit Stills Photographer": ["unit stills", "stills photographer"],
  "BTS Videographer": ["bts videographer", "behind the scenes videographer"],
  "BTS Photographer": ["bts photographer", "behind the scenes photographer"],
  "Conform / Online Editor": ["online editor", "conform editor"],
  "Jib / Technocrane Op": ["jib", "technocrane", "crane operator"],
  "Steadicam Op": ["steadicam operator", "steadicam"],
  "Drone Operator": ["drone pilot", "uav operator"],
};

/**
 * Every term a role filter looks for: the canonical title itself plus its
 * curated aliases, all normalized.
 */
export function crewRoleSearchTerms(canonicalRole: string): string[] {
  const canonical = normalizeRoleText(canonicalRole);
  const aliases = (CREW_ROLE_ALIASES[canonicalRole] ?? []).map(normalizeRoleText);
  return Array.from(new Set([canonical, ...aliases].filter((term) => term.length > 0)));
}

/** True when `haystack` (already normalized) contains `term` as whole words. */
function containsWords(haystack: string, term: string): boolean {
  if (!haystack || !term) return false;
  let from = 0;
  for (;;) {
    const idx = haystack.indexOf(term, from);
    if (idx === -1) return false;
    const before = idx === 0 ? " " : haystack[idx - 1];
    const afterIdx = idx + term.length;
    const after = afterIdx >= haystack.length ? " " : haystack[afterIdx];
    if (before === " " && after === " ") return true;
    from = idx + 1;
  }
}

/**
 * Does this crew row satisfy a role filter? This is the contract the
 * regression tests assert and the authority the Postgres regex mirrors.
 */
export function crewRoleMatches(
  role: string | null | undefined,
  headlinePosition: string | null | undefined,
  canonicalRole: string,
): boolean {
  const terms = crewRoleSearchTerms(canonicalRole);
  if (terms.length === 0) return true;
  const haystacks = [
    normalizeRoleText(role ?? ""),
    normalizeRoleText(headlinePosition ?? ""),
  ];
  return terms.some((term) => haystacks.some((hay) => containsWords(hay, term)));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * POSIX regex (for Postgres `~*`) matching the same rows as
 * `crewRoleMatches`. Word boundaries are expressed as "start-of-string or a
 * non-alphanumeric" on each side, which is the Postgres equivalent of the
 * normalize-then-space-boundary test above. Returns null when the role
 * produces no usable terms.
 */
export function crewRoleRegex(canonicalRole: string): string | null {
  const terms = crewRoleSearchTerms(canonicalRole);
  if (terms.length === 0) return null;
  // A normalized term is "word word"; in raw text the separator may be any run
  // of non-alphanumerics, so join the words with [^[:alnum:]]+.
  const alternatives = terms
    .map((term) => term.split(" ").map(escapeRegex).join("[^[:alnum:]]+"))
    .join("|");
  return `(^|[^[:alnum:]])(${alternatives})([^[:alnum:]]|$)`;
}

/**
 * The most rows a role pre-filter will resolve before the page query runs.
 * The id set exists only to fold a regex Prisma cannot express back into a
 * normal `where`; a directory large enough to exceed this needs an indexed
 * role token column, not a bigger array.
 */
export const ROLE_MATCH_ID_CAP = 20_000;

/**
 * Resolve the CrewMember ids matching a canonical role inside one tenant.
 *
 * Prisma has no `~*` operator, so this runs as raw SQL and therefore carries
 * its own tenant predicate: the scoping extension rewrites model operations,
 * never raw queries. Same rule as lib/contacts-dedup.ts.
 *
 * Returns null when the role produces no pattern, meaning "do not filter".
 */
export async function crewIdsMatchingRole(
  tenantId: string,
  canonicalRole: string,
): Promise<string[] | null> {
  const pattern = crewRoleRegex(canonicalRole);
  if (!pattern) return null;
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "CrewMember"
    WHERE "tenantId" = ${tenantId}
      AND "deletedAt" IS NULL
      AND (role ~* ${pattern} OR COALESCE("headlinePosition", '') ~* ${pattern})
    LIMIT ${ROLE_MATCH_ID_CAP}
  `;
  return rows.map((row) => row.id);
}
