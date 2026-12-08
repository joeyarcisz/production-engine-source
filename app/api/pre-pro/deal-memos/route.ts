import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { RightsTermsSchema } from "@/lib/deal-memo-rights";
import { dollarsToCents } from "@/lib/money";
import {
  computeLockEventSnapshot,
  lockSnapshotFields,
  resolveBookingSubject,
} from "@/lib/people/lock-event";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const createSchema = z.object({
  bookingId: z.string().min(1),
  documentId: z.string().min(1).nullable().optional(),
  rate: z.number().finite().nonnegative().nullable().optional(),
  currency: z.string().trim().length(3).optional(),
  // Validated, not passed through. This field records what the client may do
  // with footage of a person; an unparsed blob here is how a memo ends up
  // licensing nothing, or a territory nobody can resolve.
  rightsTerms: RightsTermsSchema.optional(),
  notes: z.string().nullable().optional(),
});

function serialize<T extends { rateCents: number | null }>(memo: T) {
  return { ...memo, rate: memo.rateCents === null ? null : memo.rateCents / 100 };
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const query = new URL(request.url).searchParams;
  const bookingId = query.get("bookingId");
  const projectId = query.get("projectId");
  const memos = await prisma.dealMemo.findMany({
    where: { ...(bookingId ? { bookingId } : {}), ...(projectId ? { booking: { projectId } } : {}) },
    include: { booking: { select: { id: true, projectId: true, resourceType: true, resourceId: true } }, document: { select: { id: true, status: true } } },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  return NextResponse.json(memos.map(serialize));
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const body = parsed.data;
  const booking = await prisma.booking.findFirst({ where: { id: body.bookingId }, select: { id: true, projectId: true } });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(booking.projectId, "create a deal memo");
  if (closedRefusal) return closedRefusal;
  if (body.documentId) {
    const document = await prisma.document.findFirst({ where: { id: body.documentId }, select: { id: true } });
    if (!document) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  const existing = await prisma.dealMemo.findFirst({ where: { bookingId: body.bookingId }, select: { id: true } });
  if (existing) return NextResponse.json({ error: "Booking already has a deal memo" }, { status: 409 });
  // The memo is where a rate becomes a commitment, so it carries its own lock
  // snapshot rather than inheriting the booking's. It has had the columns and
  // no writer; a producer who papered a rate above standing had nothing on the
  // memo saying so.
  const memoRateCents =
    body.rate === null || body.rate === undefined ? null : dollarsToCents(body.rate);
  const subject = memoRateCents == null ? null : await resolveBookingSubject(body.bookingId);
  const lockSnapshot = subject
    ? await computeLockEventSnapshot({
        personId: subject.personId,
        lockedDayRateCents: memoRateCents,
        serviceLabel: subject.serviceLabel,
      })
    : null;
  const memo = await prisma.dealMemo.create({
    data: {
      tenantId: auth.tenantId,
      bookingId: body.bookingId,
      documentId: body.documentId ?? null,
      ...(lockSnapshot ? lockSnapshotFields(lockSnapshot) : {}),
      // PE seam (C2): donor API rate is dollars; persistence is integer cents.
      // Through lib/money, not `* 100`: the float round trips wrong at the
      // half cent (10.005 * 100 is 1000.4999..., which truncates to $10.00).
      rateCents: memoRateCents,
      currency: body.currency?.toUpperCase() ?? "USD",
      rightsTerms: body.rightsTerms === undefined ? undefined : body.rightsTerms === null ? Prisma.JsonNull : (body.rightsTerms as Prisma.InputJsonValue),
      notes: body.notes ?? null,
    },
    include: { booking: true },
  });
  return NextResponse.json(serialize(memo), { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
