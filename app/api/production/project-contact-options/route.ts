import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Contact search for the New Project form's Linked Contact field.
 *
 * The form used to receive every Contact row as a server prop and filter it in
 * the browser. That shipped the whole contact table on each page load and, worse,
 * could only find people who already had a Contact projection: a producer's
 * client who lives in People with no client role was simply not there.
 *
 * This searches BOTH sides of that split and returns one flat option list:
 *
 *   - Person rows (the directory), each carrying its first Contact id when it
 *     has one and `contactId: null` when it does not. The project-create route
 *     mints the projection for the second case.
 *   - Contact rows with no Person, which exist from earlier imports.
 *
 * Read-only, admin-gated, and tenant-scoped through the Prisma extension; the
 * explicit tenantId filters are belt and braces.
 */
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 25;

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    // No blank-query listing: this is a search field, not an export.
    if (!query) return NextResponse.json({ results: [] });

    const contains = { contains: query, mode: "insensitive" as const };

    const personSearch: Prisma.PersonWhereInput = {
      tenantId: auth.tenantId,
      deletedAt: null,
      OR: [
        { displayName: contains },
        { primaryEmail: contains },
        { phoneMobile: contains },
        {
          contacts: {
            some: {
              tenantId: auth.tenantId,
              deletedAt: null,
              OR: [
                { name: contains },
                { company: contains },
                { email: contains },
                { phone: contains },
              ],
            },
          },
        },
      ],
    };

    const legacyContactSearch: Prisma.ContactWhereInput = {
      tenantId: auth.tenantId,
      deletedAt: null,
      personId: null,
      OR: [
        { name: contains },
        { company: contains },
        { email: contains },
        { phone: contains },
      ],
    };

    if (jevSearchEnabled()) {
      const [personMetadata, contactMetadata] = await Promise.all([
        prisma.person.findMany({ where: { ...personSearch, OR: undefined }, select: { id: true, displayName: true, contacts: { where: { tenantId: auth.tenantId, deletedAt: null }, select: { company: true }, take: 1 } }, orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES / 2 }),
        prisma.contact.findMany({ where: { ...legacyContactSearch, OR: undefined }, select: { id: true, name: true, company: true }, orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES / 2 }),
      ]);
      const ids = await semanticSearchIds(query, [
        ...personMetadata.map(row => ({ id: `person:${row.id}`, title: row.displayName, description: row.contacts[0]?.company ?? "" })),
        ...contactMetadata.map(row => ({ id: `contact:${row.id}`, title: row.name, description: row.company ?? "" })),
      ]);
      personSearch.OR = [...(personSearch.OR ?? []), { id: { in: ids.filter(id => id.startsWith("person:")).map(id => id.slice(7)) } }];
      legacyContactSearch.OR = [...(legacyContactSearch.OR ?? []), { id: { in: ids.filter(id => id.startsWith("contact:")).map(id => id.slice(8)) } }];
    }

    const [people, legacyContacts] = await Promise.all([
      prisma.person.findMany({
        where: personSearch,
        orderBy: [{ preferredTier: "desc" }, { displayName: "asc" }],
        take: PAGE_SIZE,
        select: {
          id: true,
          displayName: true,
          primaryEmail: true,
          phoneMobile: true,
          contacts: {
            where: { deletedAt: null },
            orderBy: { createdAt: "asc" },
            take: 1,
            select: { id: true, company: true, email: true, phone: true },
          },
        },
      }),
      prisma.contact.findMany({
        where: legacyContactSearch,
        orderBy: { name: "asc" },
        take: PAGE_SIZE,
        select: {
          id: true,
          name: true,
          company: true,
          email: true,
          phone: true,
        },
      }),
    ]);

    const normalizedQuery = query.toLocaleLowerCase();
    const results = [
      ...people.map((person) => {
        const contact = person.contacts[0] ?? null;
        return {
          key: `person:${person.id}`,
          personId: person.id,
          contactId: contact?.id ?? null,
          name: person.displayName,
          company: contact?.company ?? null,
          email: person.primaryEmail ?? contact?.email ?? null,
          phone: person.phoneMobile ?? contact?.phone ?? null,
        };
      }),
      ...legacyContacts.map((contact) => ({
        key: `contact:${contact.id}`,
        personId: null,
        contactId: contact.id,
        name: contact.name,
        company: contact.company,
        email: contact.email,
        phone: contact.phone,
      })),
    ]
      .sort((left, right) => {
        const leftStarts = left.name.toLocaleLowerCase().startsWith(normalizedQuery);
        const rightStarts = right.name.toLocaleLowerCase().startsWith(normalizedQuery);
        if (leftStarts !== rightStarts) return leftStarts ? -1 : 1;
        return left.name.localeCompare(right.name);
      })
      .slice(0, PAGE_SIZE);

    return NextResponse.json({ results });
  } catch (error) {
    logError({ route: "GET /api/production/project-contact-options" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
