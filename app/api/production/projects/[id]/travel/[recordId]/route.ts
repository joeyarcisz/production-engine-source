import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  normalizeMode,
  parseDateTimeUTC,
  parseDateOnlyUTC,
  parseCostCents,
  combineDayTimeUTC,
} from "@/lib/travel";

function recordTypeFrom(request: Request): "transport" | "lodging" {
  return new URL(request.url).searchParams.get("type") === "lodging"
    ? "lodging"
    : "transport";
}

function stringField(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function setIf(
  data: Record<string, unknown>,
  body: Record<string, unknown>,
  key: string,
  value: unknown,
) {
  if (key in body) data[key] = value;
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string; recordId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, recordId } = await params;
  const ownershipError = await assertProjectTenant(id, auth.tenantId);
  if (ownershipError) return ownershipError;
  const body = (await request.json()) as Record<string, unknown>;

  // Parsed before either branch so a mistyped amount is a 400 rather than a
  // silent null, which downstream reads as "not recorded" and never as zero.
  const cost: Record<string, number | null> = {};
  try {
    for (const key of ["cost", "nightlyRate", "totalCost"]) {
      if (key in body) cost[key] = parseCostCents(body[key]);
    }
  } catch {
    return NextResponse.json(
      { error: "Cost must be an amount like 1240 or $1,240.50" },
      { status: 400 },
    );
  }

  if (recordTypeFrom(request) === "lodging") {
    const existing = await prisma.lodgingBooking.findFirst({
      where: { id: recordId, projectId: id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Lodging record not found" }, { status: 404 });
    }
    const data: Record<string, unknown> = {};
    if ("propertyName" in body) {
      const hotelName = stringField(body.propertyName);
      if (!hotelName) {
        return NextResponse.json(
          { error: "propertyName cannot be empty" },
          { status: 400 },
        );
      }
      data.hotelName = hotelName;
    }
    setIf(data, body, "address", stringField(body.address));
    setIf(
      data,
      body,
      "confirmationNumber",
      stringField(body.confirmationNumber),
    );
    if ("checkIn" in body) data.checkInAt = parseDateOnlyUTC(body.checkIn);
    if ("checkOut" in body) data.checkOutAt = parseDateOnlyUTC(body.checkOut);
    if ("nightlyRate" in body) data.nightlyRateCents = cost.nightlyRate;
    if ("totalCost" in body) data.totalCostCents = cost.totalCost;
    setIf(data, body, "notes", stringField(body.notes));
    return NextResponse.json(
      await prisma.lodgingBooking.update({ where: { id: recordId }, data }),
    );
  }

  const existing = await prisma.travelBooking.findFirst({
    where: { id: recordId, projectId: id },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Transport record not found" }, { status: 404 });
  }
  const data: Record<string, unknown> = {};
  if ("mode" in body) data.mode = normalizeMode(body.mode);
  setIf(data, body, "carrier", stringField(body.carrier));
  setIf(data, body, "fromLocation", stringField(body.fromLocation));
  setIf(data, body, "toLocation", stringField(body.toLocation));
  setIf(data, body, "arriveAt", parseDateTimeUTC(body.arriveAt));
  setIf(
    data,
    body,
    "confirmationNumber",
    stringField(body.confirmationNumber),
  );
  if ("cost" in body) data.costCents = cost.cost;
  setIf(data, body, "notes", stringField(body.notes));
  if ("scheduleDayId" in body) {
    const scheduleDayId = stringField(body.scheduleDayId);
    if (scheduleDayId) {
      const day = await prisma.scheduleDay.findFirst({
        where: { id: scheduleDayId, projectId: id },
        select: { date: true },
      });
      if (!day) {
        return NextResponse.json(
          { error: "scheduleDayId does not belong to this project" },
          { status: 400 },
        );
      }
      data.scheduleDayId = scheduleDayId;
      if ("departTime" in body || "departAt" in body) {
        data.departAt =
          combineDayTimeUTC(day.date, body.departTime) ??
          parseDateTimeUTC(body.departAt);
      }
    } else {
      data.scheduleDayId = null;
      if ("departAt" in body) data.departAt = parseDateTimeUTC(body.departAt);
    }
  } else if ("departAt" in body) {
    data.departAt = parseDateTimeUTC(body.departAt);
  }
  return NextResponse.json(
    await prisma.travelBooking.update({ where: { id: recordId }, data }),
  );
}

async function DELETEInner(
  request: Request,
  { params }: { params: Promise<{ id: string; recordId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, recordId } = await params;
  const ownershipError = await assertProjectTenant(id, auth.tenantId);
  if (ownershipError) return ownershipError;
  if (recordTypeFrom(request) === "lodging") {
    const row = await prisma.lodgingBooking.findFirst({
      where: { id: recordId, projectId: id },
      select: { id: true },
    });
    if (!row) {
      return NextResponse.json({ error: "Lodging record not found" }, { status: 404 });
    }
    await prisma.lodgingBooking.delete({ where: { id: recordId } });
  } else {
    const row = await prisma.travelBooking.findFirst({
      where: { id: recordId, projectId: id },
      select: { id: true },
    });
    if (!row) {
      return NextResponse.json({ error: "Transport record not found" }, { status: 404 });
    }
    await prisma.travelBooking.delete({ where: { id: recordId } });
  }
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
