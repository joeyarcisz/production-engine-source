import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { LocationStatus, ReferenceOrigin, type Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { listLocations } from "@/lib/reference-data";
import { withTenantRoute } from "@/lib/route-tenant";

function shape<T extends { dayRateCents: number | null }>(row: T) {
  return { ...row, dailyRate: row.dayRateCents == null ? null : row.dayRateCents / 100 };
}

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const query = new URL(request.url).searchParams.get("search")?.trim().toLowerCase();
    const rows = await listLocations();
    const semanticIds = new Set(query && jevSearchEnabled() ? await semanticSearchIds(query, rows.map(row => ({ id: row.id, title: row.name, description: [row.description, row.city, row.region].filter(Boolean).join(" ") }))) : []);
    return NextResponse.json(rows.filter((row) => !query || semanticIds.has(row.id) || [row.name, row.city, row.region, row.address].some((value) => value?.toLowerCase().includes(query))).map(shape));
  } catch (error) {
    logError({ route: "GET /api/production/locations" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    const dollars = body.dailyRate == null ? null : Number(body.dailyRate);
    if (dollars != null && (!Number.isFinite(dollars) || dollars < 0)) return NextResponse.json({ error: "Daily rate must be a non-negative number" }, { status: 400 });
    const status = typeof body.status === "string" && Object.values(LocationStatus).includes(body.status as LocationStatus) ? body.status as LocationStatus : LocationStatus.ACTIVE;
    // Unchecked, because the tenancy extension stamps the SCALAR tenantId
    // (lib/tenant-scope.ts stamp()). The checked variant wants
    // `tenant: { connect }` instead, which the stamp would then collide with.
    const data: Prisma.LocationUncheckedCreateInput = {
      tenantId: auth.tenantId, name, status, origin: ReferenceOrigin.TENANT,
      address: text(body.address), city: text(body.city), state: text(body.state), zip: text(body.zip), gps: text(body.gps), region: text(body.region),
      description: text(body.description), contactName: text(body.contactName), contactPhone: text(body.contactPhone), contactEmail: text(body.contactEmail),
      amenities: body.amenities == null ? undefined : body.amenities as Prisma.InputJsonValue, notes: text(body.notes),
      source: text(body.source), sourceUrl: text(body.sourceUrl), dayRateCents: dollars == null ? null : Math.round(dollars * 100),
    };
    return NextResponse.json(shape(await prisma.location.create({ data })), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/locations" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

function text(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : null; }
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
