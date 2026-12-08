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

const updateSchema = z.object({
  rate: z.number().finite().nonnegative().nullable().optional(),
  currency: z.string().trim().length(3).optional(),
  // Null clears the terms; anything present must be a whole, valid set. A
  // partial update would leave a memo half-licensed with no record of which
  // half is authoritative.
  rightsTerms: RightsTermsSchema.nullable().optional(),
  documentId: z.string().min(1).nullable().optional(),
  notes: z.string().nullable().optional(),
});
type Context = { params: Promise<{ id: string }> };
const serialize = <T extends { rateCents: number | null }>(memo: T) => ({ ...memo, rate: memo.rateCents === null ? null : memo.rateCents / 100 });

async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const memo = await prisma.dealMemo.findFirst({ where: { id }, include: { booking: true, document: true } });
  return memo ? NextResponse.json(serialize(memo)) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const existing = await prisma.dealMemo.findFirst({
    where: { id },
    select: {
      id: true,
      bookingId: true,
      standingRateCardIdAtLock: true,
      booking: { select: { projectId: true } },
    },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(existing.booking.projectId, "change a deal memo");
  if (closedRefusal) return closedRefusal;
  if (parsed.data.documentId) {
    const document = await prisma.document.findFirst({ where: { id: parsed.data.documentId }, select: { id: true } });
    if (!document) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }
  const nextRateCents =
    parsed.data.rate === undefined || parsed.data.rate === null
      ? null
      : dollarsToCents(parsed.data.rate);
  // Memos are routinely created before the number is agreed, so the rate
  // usually arrives here. Snapshot once, on the first rate, for the same
  // reason the booking PATCH does: a later edit must not restate the variance
  // against a standing card that has moved since.
  let lockFields: Record<string, unknown> = {};
  if (nextRateCents != null && existing.standingRateCardIdAtLock == null) {
    const subject = await resolveBookingSubject(existing.bookingId);
    if (subject) {
      lockFields = lockSnapshotFields(
        await computeLockEventSnapshot({
          personId: subject.personId,
          lockedDayRateCents: nextRateCents,
          serviceLabel: subject.serviceLabel,
        }),
      );
    }
  }
  const memo = await prisma.dealMemo.update({
    where: { id },
    data: {
      ...lockFields,
      ...(parsed.data.rate !== undefined ? { rateCents: parsed.data.rate === null ? null : dollarsToCents(parsed.data.rate) } : {}),
      ...(parsed.data.currency !== undefined ? { currency: parsed.data.currency.toUpperCase() } : {}),
      ...(parsed.data.rightsTerms !== undefined ? { rightsTerms: parsed.data.rightsTerms === null ? Prisma.JsonNull : parsed.data.rightsTerms as Prisma.InputJsonValue } : {}),
      ...(parsed.data.documentId !== undefined ? { documentId: parsed.data.documentId } : {}),
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
    },
  });
  return NextResponse.json(serialize(memo));
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.dealMemo.findFirst({
    where: { id },
    select: { id: true, booking: { select: { projectId: true } } },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(existing.booking.projectId, "remove a deal memo");
  if (closedRefusal) return closedRefusal;
  await prisma.dealMemo.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
