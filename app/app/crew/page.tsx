import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import { redirect } from "next/navigation";
import CrewPageClient from "./CrewPageClient";
import type { CRMCrewMember } from "@/lib/crm-types";
import { crewIdsMatchingRole } from "@/lib/crew-role-match";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Crew roster · Production Engine" };

/**
 * Server-side filtering, search, sort, and pagination for the crew directory,
 * mirroring app/app/people/page.tsx.
 *
 * This page used to read every crew row with no `take:` and hand the whole
 * table to the browser, which then filtered it. That produced two separate
 * lies at once:
 *
 *   - The Role dropdown did exact string equality against a free-text column,
 *     so a directory full of "Director of Photography / Cinematographer" and
 *     "DP" reported a fraction of the DPs it held. lib/crew-role-match.ts
 *     replaces that with whole-word matching plus a curated alias list.
 *   - The document carried the entire roster to render fifty lines of it, and
 *     it grew with the business.
 *
 * Both come from the same shape, so both are fixed by the same move: the URL
 * carries the filters and the page index, the server applies them across the
 * whole roster, and one page of 50 comes back. Filters have to run here, not
 * in the client: a client-side filter over a paginated list silently searches
 * only the page in front of you.
 *
 * The "My crew / Network" scope tabs are gone with it. The network branch read
 * `tenantId: { not: <current> }`, and the Prisma scoping extension AND-s
 * `{ tenantId: <current> }` into every findMany where, so the two predicates
 * contradicted and the tab could never return a row. A cross-tenant crew
 * catalogue needs a deliberate unscoped read and its own sharing rules; a tab
 * that always says "no crew members found" is not that.
 */
const PAGE_SIZE = 50;

type ContactFilter = "any" | "direct" | "none";
type SortKey = "name" | "dayRate" | "lastBooked" | "rating";
type SortDir = "asc" | "desc";

const SORT_COLUMNS: Record<
  Exclude<SortKey, "name">,
  "dayRateCents" | "lastBooked" | "rating"
> = {
  dayRate: "dayRateCents",
  lastBooked: "lastBooked",
  rating: "rating",
};

function parseContactFilter(raw: string | undefined): ContactFilter {
  return raw === "direct" || raw === "none" ? raw : "any";
}

function parseSort(raw: string | undefined): SortKey {
  return raw === "dayRate" || raw === "lastBooked" || raw === "rating" ? raw : "name";
}

function parseDir(raw: string | undefined): SortDir {
  return raw === "desc" ? "desc" : "asc";
}

function orderBy(
  sort: SortKey,
  dir: SortDir,
): Prisma.CrewMemberOrderByWithRelationInput[] {
  if (sort === "name") {
    // Priority tier first (A before B before C before D before null), then name.
    return [{ priorityTier: "asc" }, { name: dir }, { id: "asc" }];
  }
  // Nulls last on every explicit sort, so "no rate on file" never leads.
  return [
    { [SORT_COLUMNS[sort]]: { sort: dir, nulls: "last" } },
    { name: "asc" },
    { id: "asc" },
  ];
}

function clampPage(raw: string | undefined, totalPages: number): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  return parsed > totalPages ? totalPages : parsed;
}

export default async function CrewPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    role?: string;
    metro?: string;
    dept?: string;
    tier?: string;
    contact?: string;
    sort?: string;
    dir?: string;
    page?: string;
  }>;
}) {
  const session = await getPageTenant();
  if (!session) redirect("/sign-in");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const role = (sp.role ?? "").trim();
  const metro = (sp.metro ?? "").trim();
  const dept = (sp.dept ?? "").trim();
  const tier = (sp.tier ?? "").trim();
  const contact = parseContactFilter(sp.contact);
  const sort = parseSort(sp.sort);
  const dir = parseDir(sp.dir);

  return withTenant(session.ctx, async () => {
    const and: Prisma.CrewMemberWhereInput[] = [];

    if (metro) and.push({ metroArea: { contains: metro, mode: "insensitive" } });
    if (dept) and.push({ canonicalDepartment: { contains: dept, mode: "insensitive" } });
    if (tier) and.push({ priorityTier: tier });
    if (contact === "direct") {
      and.push({ OR: [{ email: { not: null } }, { phone: { not: null } }] });
    } else if (contact === "none") {
      and.push({ email: null, phone: null });
    }
    if (role) {
      // Word-boundary role matching runs as a Postgres regex, which Prisma
      // cannot express, so the matching ids are resolved first and folded into
      // the main query. The helper carries its own tenant predicate.
      const matches = await crewIdsMatchingRole(session.ctx.tenantId, role);
      if (matches) and.push({ id: { in: matches } });
    }

    let semanticIds: string[] = [];
    if (q && jevSearchEnabled()) {
      const candidates = await prisma.crewMember.findMany({
        where: { deletedAt: null, tenantId: session.ctx.tenantId, AND: and },
        select: { id: true, name: true, role: true, headlinePosition: true, canonicalDepartment: true, city: true, metroArea: true },
        orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
      });
      semanticIds = await semanticSearchIds(q, candidates.map(row => ({ id: row.id, title: row.name, description: [row.role, row.headlinePosition, row.canonicalDepartment, row.city, row.metroArea].filter(Boolean).join(" ") })));
    }
    if (q) {
      and.push({
        OR: [
          { id: { in: semanticIds } },
          { name: { contains: q, mode: "insensitive" } },
          { role: { contains: q, mode: "insensitive" } },
          { headlinePosition: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { phone: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
          { metroArea: { contains: q, mode: "insensitive" } },
          { canonicalDepartment: { contains: q, mode: "insensitive" } },
        ],
      });
    }
    const where: Prisma.CrewMemberWhereInput = {
      deletedAt: null,
      tenantId: session.ctx.tenantId,
      ...(and.length > 0 ? { AND: and } : {}),
    };

    const tenant = await prisma.tenant.findUnique({
      where: { id: session.ctx.tenantId },
      select: { slug: true },
    });
    const total = await prisma.crewMember.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = clampPage(sp.page, totalPages);

    const crew = await prisma.crewMember.findMany({
      where,
      orderBy: orderBy(sort, dir),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });

    const serialized: CRMCrewMember[] = crew.map(
      ({ dayRateCents, kitFeeCents, dayRateLowCents, dayRateHighCents, ...c }) => ({
        ...c,
        dayRate: dayRateCents == null ? null : dayRateCents / 100,
        kitFee: kitFeeCents == null ? null : kitFeeCents / 100,
        dayRateLow: dayRateLowCents == null ? null : dayRateLowCents / 100,
        dayRateHigh: dayRateHighCents == null ? null : dayRateHighCents / 100,
        lastBooked: c.lastBooked?.toISOString() ?? null,
        lastVerifiedAt: c.lastVerifiedAt?.toISOString() ?? null,
        deletedAt: c.deletedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }),
    );

    return (
      <>
      <ConnectPrompt provider="google_people" className="mb-4" />
      <CrewPageClient
        // Re-key on the committed filters so the search box re-initializes
        // from the URL after a navigation, the same way the Contacts list
        // does (app/app/people/page.tsx).
        key={`${q}|${role}|${metro}|${dept}|${tier}|${contact}|${sort}|${dir}`}
        crew={serialized}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        totalPages={totalPages}
        filters={{ q, role, metro, dept, tier, contact, sort, dir }}
        crewFormSlug={tenant?.slug ?? ""}
      />
      </>
    );
  });
}
