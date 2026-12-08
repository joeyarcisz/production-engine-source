import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { bookingConflictWhere } from "@/lib/booking-resource";
import { recordBookingCommitment } from "@/lib/crew-pay-supersession";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POSTInner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeRequest({ adminOnly: true }); if (auth) return auth; const { id } = await params;
  const holdRow = await prisma.hold.findFirst({ where: { id }, select: { projectId: true } });
  if (!holdRow) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (holdRow.projectId) {
    const closedRefusal = await refuseIfProjectClosed(holdRow.projectId, "confirm a hold");
    if (closedRefusal) return closedRefusal;
  }
  try {
    const result = await prisma.$transaction(async tx => {
      const hold = await tx.hold.findFirst({ where: { id } }); if (!hold) throw new Error("NOT_FOUND");
      if (!hold.projectId) throw new Error("PROJECT_REQUIRED");
      if (hold.status === "confirmed") {
        const existing = hold.convertedBookingId
          ? await tx.booking.findFirst({ where: { id: hold.convertedBookingId } })
          : null;
        if (!existing) throw new Error("CONVERSION_CORRUPT"); return { booking: existing, created: false };
      }
      if (hold.status !== "pending") throw new Error("INVALID_TRANSITION");
      const conflict = hold.startDate && hold.endDate
        ? await tx.booking.findFirst({ where: bookingConflictWhere({ tenantId: hold.tenantId, resourceType: hold.resourceType, resourceId: hold.resourceId, startsAt: hold.startDate, endsAt: hold.endDate }) })
        : null;
      if (conflict) throw new Error("CONFLICT");
      const booking = await tx.booking.create({ data: { tenantId: hold.tenantId, projectId: hold.projectId, gearItemId: hold.gearItemId, resourceType: hold.resourceType, resourceId: hold.resourceId, startsAt: hold.startDate, endsAt: hold.endDate, notes: hold.reason } });
      const changed = await tx.hold.updateMany({ where: { id, status: "pending" }, data: { status: "confirmed", convertedBookingId: booking.id } }); if (!changed.count) throw new Error("RETRY");
      await recordBookingCommitment(booking, `Booking ${booking.resourceType}`, tx);
      return { booking, created: true };
    });
    return NextResponse.json(result.booking, { status: result.created ? 201 : 200 });
  } catch (e) { const code = e instanceof Error ? e.message : ""; const status = code === "NOT_FOUND" ? 404 : code === "PROJECT_REQUIRED" ? 400 : code === "CONFLICT" || code === "INVALID_TRANSITION" || code === "CONVERSION_CORRUPT" || code === "RETRY" ? 409 : 500; return NextResponse.json({ error: code || "Server error" }, { status }); }
}
export const POST = withTenantRoute(POSTInner);
