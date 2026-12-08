import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { CLEAR_CREW_SIGNOFF } from "@/lib/timecard-signoff";
import { TIMECARD_LINE_SELECT, TimecardTimesSchema, priceTimecard } from "@/lib/timecards";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string; timecardId: string }> };

const actionSchema = z.object({ action: z.enum(["approve", "reopen"]) });

async function load(projectId: string, timecardId: string) {
  return prisma.timecard.findFirst({
    where: { id: timecardId, projectId },
    include: { projectCrew: { select: TIMECARD_LINE_SELECT } },
  });
}

/**
 * Edits re-price the card from the line's current terms. An approved card is
 * locked: the only change it takes is "reopen", so the numbers a producer
 * approved cannot move under them.
 */
async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, timecardId } = await params;
  const card = await load(id, timecardId);
  if (!card) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(id, "change a timecard");
  if (closedRefusal) return closedRefusal;
  const body = await request.json().catch(() => null);
  const include = { projectCrew: { select: { id: true, name: true, role: true } } };

  const action = actionSchema.safeParse(body);
  if (action.success) {
    if (action.data.action === "approve") {
      if (card.approvedAt) return NextResponse.json({ error: "This timecard is already approved." }, { status: 409 });
      // Conditional on still being unapproved, so two approvals cannot race.
      const done = await prisma.timecard.updateMany({
        where: { id: card.id, approvedAt: null },
        data: { approvedAt: new Date(), approvedByUserId: auth.id },
      });
      if (done.count === 0) return NextResponse.json({ error: "This timecard is already approved." }, { status: 409 });
    } else {
      await prisma.timecard.updateMany({
        where: { id: card.id },
        data: { approvedAt: null, approvedByUserId: null },
      });
    }
    return NextResponse.json(await prisma.timecard.findFirst({ where: { id: card.id }, include }));
  }

  if (card.approvedAt) {
    return NextResponse.json({ error: "This timecard is approved and locked. Reopen it to change the hours." }, { status: 409 });
  }
  const parsed = TimecardTimesSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const priced = priceTimecard(card.projectCrew, parsed.data);
  if (!priced.ok) return NextResponse.json({ error: priced.error }, { status: 400 });
  const updated = await prisma.timecard.updateMany({
    where: { id: card.id, approvedAt: null },
    // New hours void the crew member's sign-off: it covered the old ones.
    data: { ...priced.data, ...CLEAR_CREW_SIGNOFF },
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: "This timecard was approved while you were editing. Reopen it to change the hours." }, { status: 409 });
  }
  return NextResponse.json(await prisma.timecard.findFirst({ where: { id: card.id }, include }));
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, timecardId } = await params;
  const card = await prisma.timecard.findFirst({ where: { id: timecardId, projectId: id }, select: { id: true, approvedAt: true } });
  if (!card) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(id, "remove a timecard");
  if (closedRefusal) return closedRefusal;
  if (card.approvedAt) {
    return NextResponse.json({ error: "Reopen this timecard before removing it." }, { status: 409 });
  }
  await prisma.timecard.deleteMany({ where: { id: card.id, approvedAt: null } });
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
