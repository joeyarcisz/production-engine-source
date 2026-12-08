import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
/**
 * Who the booking picker is allowed to offer.
 *
 * Two sources feed one list:
 *
 *   1. Person rows carrying a bookable projection (CrewMember or CastMember,
 *      neither soft-deleted). This is what the picker used to be, and all it
 *      used to be.
 *   2. CrewMember rows with no Person yet. `CrewMember.personId` is nullable
 *      and nothing on the write paths fills it, so a crew row could be found
 *      in the directory and was then missing from the booking picker. Those
 *      rows now come back with `personId: null` and a `crewMemberId`; the
 *      booking POST resolves or creates the Person at lock time
 *      (lib/people/crew-person-link.ts).
 *
 * Shared-catalog Person rows are excluded so the picker agrees with the
 * Contacts directory about who exists in this workspace.
 *
 * Extracted from the route so the invariant can be asserted against a real
 * database without standing up an authenticated request.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const PICKER_PAGE_SIZE = 25;

export type PickerRole = "crew" | "cast" | "any";
export type PickerScope = "bookable" | "all";

export interface PickerCandidate {
  /** Stable key for the UI. Person id when linked, else `crew:<crewMemberId>`. */
  key: string;
  /**
   * Legacy alias of `personId`, kept because the project-metadata search
   * (scope=all, Person rows only) still reads it.
   */
  id: string | null;
  /** Null for crew rows that have no Person yet; resolved at booking time. */
  personId: string | null;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  preferredTier: string;
  projectionCounts: {
    contacts: number;
    crewMembers: number;
    castMembers: number;
    talent: number;
    vendorContacts: number;
  };
  bookableAs: {
    crew: { id: string; role: string | null } | null;
    cast: { id: string; role: string | null } | null;
  };
  activeRateCard: {
    id: string;
    dayRateCents: number | null;
    halfDayRateCents: number | null;
    unit: string;
  } | null;
}

export interface BookingCandidateQuery {
  q?: string;
  role?: PickerRole;
  scope?: PickerScope;
  tenantId: string;
  pageSize?: number;
}

export async function findBookingCandidates({
  q = "",
  role = "any",
  scope = "bookable",
  tenantId,
  pageSize = PICKER_PAGE_SIZE,
}: BookingCandidateQuery): Promise<PickerCandidate[]> {
  const qRaw = q.trim();

  const projectionFilter: Prisma.PersonWhereInput =
    role === "crew"
      ? { crewMembers: { some: { deletedAt: null } } }
      : role === "cast"
        ? { castMembers: { some: { deletedAt: null } } }
        : scope === "all"
          ? {}
          : {
              OR: [
                { crewMembers: { some: { deletedAt: null } } },
                { castMembers: { some: { deletedAt: null } } },
              ],
            };

  let semanticIds: string[] = [];
  if (qRaw && jevSearchEnabled()) {
    const peopleMetadata = await prisma.person.findMany({
      where: { tenantId, deletedAt: null, isShared: false, AND: [projectionFilter] },
      select: { id: true, displayName: true, crewMembers: { where: { deletedAt: null }, select: { role: true, city: true }, take: 3 }, contacts: { where: { deletedAt: null }, select: { company: true }, take: 1 } },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES / 2,
    });
    const crewMetadata = role !== "cast" && scope !== "all" ? await prisma.crewMember.findMany({
      where: { tenantId, deletedAt: null, personId: null },
      select: { id: true, name: true, role: true, headlinePosition: true, city: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES / 2,
    }) : [];
    semanticIds = await semanticSearchIds(qRaw, [
      ...peopleMetadata.map(row => ({ id: `person:${row.id}`, title: row.displayName, description: [...row.crewMembers.map(crew => `${crew.role ?? ""} ${crew.city ?? ""}`), ...row.contacts.map(contact => contact.company)].filter(Boolean).join(" ") })),
      ...crewMetadata.map(row => ({ id: `crew:${row.id}`, title: row.name, description: [row.role, row.headlinePosition, row.city].filter(Boolean).join(" ") })),
    ]);
  }
  const semanticPersonIds = semanticIds.filter(id => id.startsWith("person:")).map(id => id.slice(7));
  const semanticCrewIds = semanticIds.filter(id => id.startsWith("crew:")).map(id => id.slice(5));

  const searchFilter: Prisma.PersonWhereInput = qRaw
    ? {
        OR: [
          { id: { in: semanticPersonIds } },
          { displayName: { contains: qRaw, mode: "insensitive" as const } },
          { primaryEmail: { contains: qRaw, mode: "insensitive" as const } },
          { phoneMobile: { contains: qRaw, mode: "insensitive" as const } },
          {
            contacts: {
              some: {
                deletedAt: null,
                OR: [
                  { name: { contains: qRaw, mode: "insensitive" as const } },
                  { company: { contains: qRaw, mode: "insensitive" as const } },
                  { email: { contains: qRaw, mode: "insensitive" as const } },
                  { phone: { contains: qRaw, mode: "insensitive" as const } },
                ],
              },
            },
          },
        ],
      }
    : {};

  const filters = [projectionFilter, searchFilter].filter(
    (filter) => Object.keys(filter).length > 0,
  );

  const people = await prisma.person.findMany({
    where: {
      tenantId,
      deletedAt: null,
      isShared: false,
      ...(filters.length > 0 ? { AND: filters } : {}),
    },
    // Producer's preferred-tier flag floats to the top first, then
    // alphabetical inside each tier. Mirrors the contacts list sort.
    orderBy: [{ preferredTier: "desc" }, { displayName: "asc" }],
    take: pageSize,
    select: {
      id: true,
      displayName: true,
      primaryEmail: true,
      phoneMobile: true,
      preferredTier: true,
      crewMembers: {
        where: { deletedAt: null },
        select: { id: true, role: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
      castMembers: {
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
      rateCards: {
        where: { deletedAt: null, supersededByCardId: null },
        select: { id: true, dayRateCents: true, halfDayRateCents: true, unit: true },
        orderBy: { updatedAt: "desc" },
        take: 1,
      },
      _count: {
        select: {
          contacts: { where: { deletedAt: null } },
          crewMembers: { where: { deletedAt: null } },
          castMembers: { where: { deletedAt: null } },
          talent: { where: { deletedAt: null } },
          vendorContacts: { where: { deletedAt: null } },
        },
      },
    },
  });

  const results: PickerCandidate[] = people.map((p) => ({
    key: p.id,
    id: p.id,
    personId: p.id,
    displayName: p.displayName,
    primaryEmail: p.primaryEmail,
    phoneMobile: p.phoneMobile,
    preferredTier: p.preferredTier,
    projectionCounts: {
      contacts: p._count.contacts,
      crewMembers: p._count.crewMembers,
      castMembers: p._count.castMembers,
      talent: p._count.talent,
      vendorContacts: p._count.vendorContacts,
    },
    bookableAs: {
      crew: p.crewMembers[0]
        ? { id: p.crewMembers[0].id, role: p.crewMembers[0].role }
        : null,
      cast: p.castMembers[0] ? { id: p.castMembers[0].id, role: null } : null,
    },
    activeRateCard: p.rateCards[0]
      ? {
          id: p.rateCards[0].id,
          dayRateCents: p.rateCards[0].dayRateCents,
          halfDayRateCents: p.rateCards[0].halfDayRateCents,
          unit: p.rateCards[0].unit,
        }
      : null,
  }));

  // Second source: crew rows with no Person. Skipped for role=cast, where they
  // are not candidates by definition, and for scope=all, which is the
  // project-metadata search (Director and the like) that needs a real Person
  // id to link.
  if (role === "cast" || scope === "all" || results.length >= pageSize) {
    return results;
  }

  const unlinked = await prisma.crewMember.findMany({
    where: {
      tenantId,
      deletedAt: null,
      personId: null,
      ...(qRaw
        ? {
            OR: [
              { id: { in: semanticCrewIds } },
              { name: { contains: qRaw, mode: "insensitive" as const } },
              { email: { contains: qRaw, mode: "insensitive" as const } },
              { phone: { contains: qRaw, mode: "insensitive" as const } },
              { role: { contains: qRaw, mode: "insensitive" as const } },
              { headlinePosition: { contains: qRaw, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    // Priority tier first (A before B before C before D before null), matching
    // the crew directory's own ordering, then name.
    orderBy: [{ priorityTier: "asc" }, { name: "asc" }],
    take: pageSize - results.length,
    select: { id: true, name: true, email: true, phone: true, role: true },
  });

  for (const crew of unlinked) {
    results.push({
      key: `crew:${crew.id}`,
      id: null,
      personId: null,
      displayName: crew.name,
      primaryEmail: crew.email,
      phoneMobile: crew.phone,
      preferredTier: "standard",
      projectionCounts: {
        contacts: 0,
        crewMembers: 1,
        castMembers: 0,
        talent: 0,
        vendorContacts: 0,
      },
      bookableAs: { crew: { id: crew.id, role: crew.role }, cast: null },
      activeRateCard: null,
    });
  }

  return results;
}
