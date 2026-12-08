import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
/**
 * Cast roster: server-side filtering and pagination.
 *
 * The roster used to render <CastRosterClient> with no data and let the
 * browser fetch GET /api/production/cast, which is uncapped. Every row landed
 * in the browser, one <img> per row, and the tier / platform / union / search
 * filters then ran client-side over that array. A filter therefore narrowed
 * what had already loaded rather than the roster, which is a correctness bug
 * on top of the payload.
 *
 * The URL now carries search, tier, platform, union status, archived and
 * scope; the server applies them across the whole roster and returns one page
 * of PAGE_SIZE rows through a select projection. A filtered roster is a link a
 * producer can send.
 *
 * GET /api/production/cast is deliberately untouched: CastSelector still reads
 * the full list for its picker.
 */
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
  getCurrentAccessibleProjectIds,
  getCurrentTenantId,
} from "@/lib/tenant-context";
import { runPageInTenantScope } from "@/lib/page-tenant";
import type { Prisma } from "@prisma/client";
import CastRosterClient, { type CastMemberRow } from "./CastRosterClient";

export const metadata = { title: "Cast roster · Production Engine" };

const PAGE_SIZE = 50;

const CAST_SELECT = {
  id: true,
  name: true,
  photoUrl: true,
  instagramHandle: true,
  tiktokHandle: true,
  youtubeHandle: true,
  xHandle: true,
  primaryPlatform: true,
  followerCount: true,
  influencerTier: true,
  unionStatus: true,
  deletedAt: true,
  _count: { select: { projectCasts: true } },
} satisfies Prisma.CastMemberSelect;

function clampPage(raw: string | undefined, totalPages: number): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  if (totalPages > 0 && parsed > totalPages) return totalPages;
  return parsed;
}

type CastSearchParams = {
  page?: string;
  q?: string;
  tier?: string;
  platform?: string;
  union?: string;
  archived?: string;
  scope?: string;
};

async function CastRosterPageInner(sp: CastSearchParams) {
  // A handle reads as "@name" on the card, so accept it typed either way.
  const q = (sp.q ?? "").trim().replace(/^@/, "");
  const tier = (sp.tier ?? "").trim();
  const platform = (sp.platform ?? "").trim();
  const unionStatus = (sp.union ?? "").trim();
  const showArchived = sp.archived === "1";

  // Field producers don't get the network view: admin-tier capability.
  // The API enforces this server-side too, so a manual ?scope=network URL
  // still resolves to "mine".
  const accessibleProjectIds = getCurrentAccessibleProjectIds();
  const isFieldProducer = accessibleProjectIds !== null;
  const scope: "mine" | "network" = isFieldProducer
    ? "mine"
    : sp.scope === "network"
      ? "network"
      : "mine";

  const tenantId = getCurrentTenantId();

  // Tenant/network rules copied unchanged from GET /api/production/cast.
  // Network: only OTHER tenants' published cast. Mine: only this tenant's
  // cast, since the Prisma scoping extension would otherwise fold in other
  // tenants' isShared rows.
  const where: Prisma.CastMemberWhereInput = {
    deletedAt: showArchived ? { not: null } : null,
    ...(tier
      ? { influencerTier: tier as Prisma.CastMemberWhereInput["influencerTier"] }
      : {}),
    ...(platform
      ? {
          primaryPlatform:
            platform as Prisma.CastMemberWhereInput["primaryPlatform"],
        }
      : {}),
    ...(unionStatus
      ? { unionStatus: unionStatus as Prisma.CastMemberWhereInput["unionStatus"] }
      : {}),
    ...(scope === "network" && tenantId
      ? { isShared: true, tenantId: { not: tenantId } }
      : tenantId
        ? { tenantId }
        : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { instagramHandle: { contains: q, mode: "insensitive" } },
            { tiktokHandle: { contains: q, mode: "insensitive" } },
            { youtubeHandle: { contains: q, mode: "insensitive" } },
            { xHandle: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  if (q && jevSearchEnabled()) {
    const candidates = await prisma.castMember.findMany({
      where: { ...where, OR: undefined },
      select: { id: true, name: true, primaryPlatform: true, unionStatus: true }, orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(q, candidates.map(row => ({ id: row.id, title: row.name, description: [row.primaryPlatform, row.unionStatus].filter(Boolean).join(" ") })));
    where.OR = [...(where.OR ?? []), { id: { in: ids } }];
  }

  const total = await prisma.castMember.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = clampPage(sp.page, totalPages);

  const members = await prisma.castMember.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: CAST_SELECT,
  });

  const rows: CastMemberRow[] = members.map((member) => ({
    ...member,
    deletedAt: member.deletedAt?.toISOString() ?? null,
  }));

  return (
    <CastRosterClient
      // Remount when the applied filters change so the search box tracks the
      // URL (same idiom as app/app/people/page.tsx).
      key={`${q}|${tier}|${platform}|${unionStatus}|${showArchived}|${scope}`}
      hideNetworkTab={isFieldProducer}
      cast={rows}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      totalPages={totalPages}
      initialQuery={sp.q?.trim() ?? ""}
      initialTier={tier}
      initialPlatform={platform}
      initialUnion={unionStatus}
      initialArchived={showArchived}
      scope={scope}
    />
  );
}

/**
 * PE page seam: the donor RSC reads Prisma bare (its extension resolves the
 * tenant from the cookie). PE enters the tenant scope explicitly, stamps the
 * workspace timezone, then runs the page body inside the scope.
 */
export default async function CastRosterPage({
  searchParams,
}: {
  searchParams: Promise<CastSearchParams>;
}) {
  const sp = await searchParams;
  const rendered = await runPageInTenantScope(() => CastRosterPageInner(sp));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
