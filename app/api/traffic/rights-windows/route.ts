import { NextResponse } from "next/server";
import { z } from "zod";
import {
  adminDateInputSchema,
  normalizeAdminDateInputInZone,
} from "@/lib/admin-date-input";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { zodMessage } from "@/lib/zod-message";
import { listRightsWindows } from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
// startsAt and endsAt are instants. RightsWindowForm sends one from its
// datetime-local fields; the Budget tab's quick-add sends a bare YYYY-MM-DD,
// read here as that day in the workspace's zone, the same rule as the PATCH in
// ./[id]/route.ts. The order check waits until both are instants.
const schema = z.object({
  deliverableId: z.string().min(1),
  projectId: z.string().min(1),
  mediaScope: z.string().trim().min(1),
  territory: z.string().trim().min(1),
  startsAt: adminDateInputSchema,
  endsAt: adminDateInputSchema,
  renewalTerms: z.string().optional(),
  notes: z.string().optional(),
});
async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const d = parsed.data;
  const timeZone = await getTenantTimeZone();
  const startsAt = normalizeAdminDateInputInZone(d.startsAt, "start", timeZone);
  const endsAt = normalizeAdminDateInputInZone(d.endsAt, "end", timeZone);
  if (!startsAt || !endsAt || endsAt <= startsAt)
    return NextResponse.json(
      { error: "End date must be after start date" },
      { status: 400 },
    );
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: d.deliverableId, projectId: d.projectId },
    select: { id: true, projectId: true },
  });
  if (!deliverable)
    return NextResponse.json(
      { error: "Deliverable not found" },
      { status: 404 },
    );
  const closedRefusal = await refuseIfProjectClosed(
    deliverable.projectId,
    "open a rights window",
  );
  if (closedRefusal) return closedRefusal;
  const row = await prisma.$transaction(async (tx) => {
    const window = await tx.rightsWindow.create({
      data: {
        tenantId: auth.tenantId,
        deliverableId: d.deliverableId,
        projectId: d.projectId,
        mediaScope: d.mediaScope,
        territory: d.territory,
        startsAt,
        endsAt,
        renewalTerms: d.renewalTerms || null,
        notes: d.notes || null,
      },
    });
    await tx.expirationEvent.createMany({
      data: [60, 30, 7].map((daysBefore) => ({
        tenantId: auth.tenantId,
        rightsWindowId: window.id,
        daysBefore,
      })),
    });
    return window;
  });
  return NextResponse.json(row, { status: 201 });
}
export const POST = withTenantRoute(POSTInner);

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  try {
    return NextResponse.json(
      await listRightsWindows({
        projectId: url.searchParams.get("projectId") ?? undefined,
        deliverableId: url.searchParams.get("deliverableId") ?? undefined,
        expiresBefore: url.searchParams.get("expiresBefore") ?? undefined,
        active: url.searchParams.get("active") === "true",
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/rights-windows", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
