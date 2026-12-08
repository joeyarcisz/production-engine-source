import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { baselineEnabledFor, resolveHybrid } from "@/lib/reference-data";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const p = new URL(request.url).searchParams;
  const q = p.get("q")?.trim().toLowerCase();
  const region = p.get("region")?.trim().toLowerCase();
  const rows = await resolveHybrid(() => prisma.locationListing.findMany({ where: { isEnabled: true }, orderBy: [{ region: "asc" }, { name: "asc" }], take: 2000 }), { baselineEnabled: await baselineEnabledFor("locations") });
  const eligible = rows.filter(row => !region || row.region?.toLowerCase() === region);
  const semanticIds = new Set(q && jevSearchEnabled() ? await semanticSearchIds(q, eligible.map(row => ({ id: row.id, title: row.name, description: [row.description, row.region].filter(Boolean).join(" ") }))) : []);
  return NextResponse.json(eligible.filter(row => !q || semanticIds.has(row.id) || [row.name, row.address, row.region, row.source].some(value => value?.toLowerCase().includes(q))));
}
export const GET = withTenantRoute(GET_inner);
