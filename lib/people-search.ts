import type { Prisma } from "@prisma/client";

/**
 * Search-clause builder for the /admin/people (Contacts) list.
 *
 * Goal (Crew): producers can find crew by position / department / title and by
 * location (city, state, market) in addition to name / email / phone, with
 * flexible word order and simple plural handling. "dallas gaffer",
 * "gaffer dallas", "gaffers dallas", and "gaffer texas" all resolve to the
 * Dallas / Texas gaffers once the Crew tab (roles=crew) is active.
 *
 * Design notes:
 * - Multi-term: the query is split on whitespace into terms. A Person must
 *   match EVERY term (AND), and a single term matches when ANY searchable
 *   field contains it (OR). AND-of-ORs makes word order irrelevant, so
 *   "dallas gaffer" === "gaffer dallas", and it is a strict superset of the
 *   old single-substring behavior (name / email / phone still match).
 * - Crew position + location ride entirely on the `crewMembers` relation
 *   (`some`), so they only ever ADD crew matches. A Client / Cast Person has
 *   no crew projection and is still matched only by name / email / phone, so
 *   the Clients and Cast & Talent tabs behave exactly as before. The Crew
 *   tab's role filter (applied separately in page.tsx) keeps results
 *   crew-only.
 * - Plural / singular: each term also matches its trailing-"s" stem, so a
 *   plural query ("gaffers") finds singular-stored values ("Gaffer"). The
 *   stem is a substring superset of the term, so it never drops a match.
 * - State names normalize to / from their USPS abbreviation so "texas" matches
 *   whether the row stores "TX" or "Texas" (the public crew dataset uses
 *   codes). "region" has no dedicated CrewMember column, so it is covered by
 *   state + market (metroArea).
 *
 * Multiple crew rows: each term's crew match is an independent `some`, so a
 * Person with two crew projections could match "dallas" on one row and
 * "gaffer" on another. In practice a Person has a single crew projection and
 * the role filter already scopes the tab to crew, so this is acceptable.
 */

// USPS state name -> abbreviation. Single-word names are the ones a
// whitespace-split term can actually hit; multi-word names ("new york") are
// kept so the reverse abbrev -> name map can expand "ny" against rows that
// happen to store the full name.
const STATE_NAME_TO_ABBREV: Record<string, string> = {
  alabama: "al",
  alaska: "ak",
  arizona: "az",
  arkansas: "ar",
  california: "ca",
  colorado: "co",
  connecticut: "ct",
  delaware: "de",
  "district of columbia": "dc",
  florida: "fl",
  georgia: "ga",
  hawaii: "hi",
  idaho: "id",
  illinois: "il",
  indiana: "in",
  iowa: "ia",
  kansas: "ks",
  kentucky: "ky",
  louisiana: "la",
  maine: "me",
  maryland: "md",
  massachusetts: "ma",
  michigan: "mi",
  minnesota: "mn",
  mississippi: "ms",
  missouri: "mo",
  montana: "mt",
  nebraska: "ne",
  nevada: "nv",
  "new hampshire": "nh",
  "new jersey": "nj",
  "new mexico": "nm",
  "new york": "ny",
  "north carolina": "nc",
  "north dakota": "nd",
  ohio: "oh",
  oklahoma: "ok",
  oregon: "or",
  pennsylvania: "pa",
  "rhode island": "ri",
  "south carolina": "sc",
  "south dakota": "sd",
  tennessee: "tn",
  texas: "tx",
  utah: "ut",
  vermont: "vt",
  virginia: "va",
  washington: "wa",
  "west virginia": "wv",
  wisconsin: "wi",
  wyoming: "wy",
};

const ABBREV_TO_STATE_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_NAME_TO_ABBREV).map(([name, abbrev]) => [abbrev, name]),
);

/**
 * Lowercase, trim, split on whitespace, drop empties, and de-dupe. The result
 * is the ordered, unique set of search terms the query asks for.
 */
export function normalizeSearchTerms(rawQuery: string): string[] {
  const lowered = rawQuery.toLowerCase().trim();
  if (!lowered) return [];
  return Array.from(new Set(lowered.split(/\s+/).filter(Boolean)));
}

/**
 * Expand a single normalized term into the set of substrings to match against,
 * including a simple singular stem and any state-name / abbreviation synonym.
 * The original term is always included.
 */
export function expandTermVariants(term: string): string[] {
  const variants = new Set<string>([term]);

  // Simple plural/singular: a plural query should find a singular-stored value
  // ("gaffers" -> "gaffer"). Guard against very short terms and the "ss"
  // ending ("address") to avoid noisy stems.
  if (term.length >= 4 && term.endsWith("s") && !term.endsWith("ss")) {
    variants.add(term.slice(0, -1));
  }

  // State name <-> USPS abbreviation, so location search works regardless of
  // which form the row stores.
  const abbrev = STATE_NAME_TO_ABBREV[term];
  if (abbrev) variants.add(abbrev);
  const name = ABBREV_TO_STATE_NAME[term];
  if (name) variants.add(name);

  return Array.from(variants);
}

/**
 * Build the Prisma `where` fragment for the People list search box. Returns
 * null for an empty query so the caller can omit the search filter entirely.
 *
 * Single term -> a flat `{ OR: [...] }`. Multiple terms -> `{ AND: [ {OR},
 * {OR}, ... ] }`, one OR group per term.
 */
export function buildPeopleSearchClause(
  rawQuery: string,
): Prisma.PersonWhereInput | null {
  const terms = normalizeSearchTerms(rawQuery);
  if (terms.length === 0) return null;

  const perTermClauses: Prisma.PersonWhereInput[] = terms.map((term) => {
    const or: Prisma.PersonWhereInput[] = [];

    for (const variant of expandTermVariants(term)) {
      const ci = { contains: variant, mode: "insensitive" as const };

      // Person identity: matches every role and preserves prior behavior.
      or.push({ displayName: ci });
      or.push({ primaryEmail: ci });

      // Crew position / department / title (crew projection only).
      or.push({ crewMembers: { some: { deletedAt: null, role: ci } } });
      or.push({ crewMembers: { some: { deletedAt: null, headlinePosition: ci } } });
      or.push({
        crewMembers: { some: { deletedAt: null, canonicalDepartment: ci } },
      });

      // Crew location: city, state, market (metroArea).
      or.push({ crewMembers: { some: { deletedAt: null, city: ci } } });
      or.push({ crewMembers: { some: { deletedAt: null, state: ci } } });
      or.push({ crewMembers: { some: { deletedAt: null, metroArea: ci } } });
    }

    // Phone matches the raw term only; digits do not pluralize or abbreviate.
    or.push({ phoneMobile: { contains: term } });

    return { OR: or };
  });

  return perTermClauses.length === 1 ? perTermClauses[0] : { AND: perTermClauses };
}
