import type { Prisma } from "@prisma/client";

/**
 * "Local crew" on the People list.
 *
 * The donor answers this with a hand-written list of forty-odd suburbs around
 * one metro, because it serves one production company in one market. A tenant
 * here can be anywhere, and `TenantConfig.homeMarket` is free text the owner
 * typed at signup ("Dallas-Fort Worth, TX", "Chicago", "PNW"). There is no
 * satellite-city table to expand it with, and inventing one for the markets we
 * happen to think of would silently under-report crew for every market we did
 * not.
 *
 * So the clause matches the market's own words against every locality column
 * the schema has: `Person.city` / `Person.state`, and `CrewMember.city` /
 * `CrewMember.metroArea` through the crew projection. A crew member in a suburb
 * whose name shares no token with the market string will not match, and that is
 * the honest answer rather than a wrong one: the search box still finds them
 * by city name, and `metroArea` is the field to fill in when a workspace wants
 * the whole metro to count.
 */

export type PeopleLocalFilter = "local" | null;

/** URL value for the local-crew filter. */
export const PEOPLE_LOCAL_FILTER_VALUE = "local";

export function parsePeopleLocalFilter(
  raw: string | undefined,
): PeopleLocalFilter {
  return raw?.trim().toLowerCase() === PEOPLE_LOCAL_FILTER_VALUE
    ? "local"
    : null;
}

function containsInsensitive(value: string) {
  return { contains: value, mode: "insensitive" as const };
}

/**
 * The market string plus the place names inside it.
 *
 * "Dallas-Fort Worth, TX" yields the whole string, "Dallas", "Fort Worth" and
 * "TX", so a crew member whose city is only "Fort Worth" still matches. Split
 * on the separators a person actually types; two-letter fragments are dropped
 * except as a trailing state code, since a bare "of" or "St" would match half
 * the roster.
 */
export function homeMarketTerms(homeMarket: string | null | undefined): string[] {
  const market = homeMarket?.trim();
  if (!market) return [];

  const terms = new Set<string>([market]);
  // A market reaches us written with an en or em dash between its cities
  // (U+2013, U+2014) as often as with a hyphen, so all three split it.
  for (const part of market.split(/[,/\u2013\u2014-]|\band\b|\bmetro\b/i)) {
    const term = part.trim();
    if (term.length >= 3) terms.add(term);
  }

  // A trailing state code carries real signal ("Dallas-Fort Worth, TX") and is
  // the one short token worth keeping.
  const stateCode = market.match(/[,\s]([A-Z]{2})$/);
  if (stateCode) terms.add(stateCode[1]);

  return [...terms];
}

/**
 * Whether a Person has a local signal for this workspace's home market.
 *
 * The caller still applies the Crew role filter separately; this clause only
 * answers the locality question.
 */
export function buildLocalCrewClause(
  homeMarket: string | null | undefined,
): Prisma.PersonWhereInput | null {
  const terms = homeMarketTerms(homeMarket);
  if (terms.length === 0) return null;

  const or: Prisma.PersonWhereInput[] = [];
  for (const term of terms) {
    const ci = containsInsensitive(term);
    or.push({ city: ci });
    or.push({ state: ci });
    or.push({ crewMembers: { some: { deletedAt: null, city: ci } } });
    or.push({ crewMembers: { some: { deletedAt: null, state: ci } } });
    or.push({ crewMembers: { some: { deletedAt: null, metroArea: ci } } });
  }

  return { OR: or };
}
