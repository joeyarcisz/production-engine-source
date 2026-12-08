import { NextResponse } from "next/server";
import { assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  TIMECARD_LINE_SELECT,
  TimecardCreateSchema,
  listTimecardSuggestions,
  priceTimecard,
} from "@/lib/timecards";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [timecards, suggestions] = await Promise.all([
    prisma.timecard.findMany({
      where: { projectId: id },
      include: { projectCrew: { select: { id: true, name: true, role: true } } },
      orderBy: [{ workDate: "asc" }, { createdAt: "asc" }],
    }),
    listTimecardSuggestions(id),
  ]);
  return NextResponse.json({ timecards, suggestions });
}

async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = TimecardCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const body = parsed.data;
  const closedRefusal = await refuseIfProjectClosed(id, "log a timecard");
  if (closedRefusal) return closedRefusal;
  // Client-supplied FK, validated in the caller's tenant before the write.
  const deniedRelation = await assertRelationTenant(prisma.projectCrew, body.projectCrewId);
  if (deniedRelation) return deniedRelation;
  const line = await prisma.projectCrew.findFirst({
    where: { id: body.projectCrewId, projectId: id },
    select: TIMECARD_LINE_SELECT,
  });
  if (!line) return NextResponse.json({ error: "That crew line is not on this job." }, { status: 404 });
  const workDate = new Date(`${body.workDate}T00:00:00.000Z`);
  const existing = await prisma.timecard.findFirst({
    where: { projectCrewId: line.id, workDate },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ error: `${line.name} already has a timecard for ${body.workDate}.` }, { status: 409 });
  }
  const priced = priceTimecard(line, body);
  if (!priced.ok) return NextResponse.json({ error: priced.error }, { status: 400 });
  const timecard = await prisma.timecard.create({
    data: { tenantId: auth.tenantId, projectId: id, projectCrewId: line.id, workDate, ...priced.data },
    include: { projectCrew: { select: { id: true, name: true, role: true } } },
  });
  return NextResponse.json(timecard, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
