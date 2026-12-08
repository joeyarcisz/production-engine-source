import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const createSchema = z.object({ projectId: z.string().min(1), crewMemberId: z.string().min(1) });

async function GETInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const projectId = new URL(request.url).searchParams.get("projectId");
  const packets = await prisma.startworkPacket.findMany({
    where: projectId ? { projectId } : undefined,
    include: { crewMember: { select: { id: true, name: true } } },
    orderBy: { crewMember: { name: "asc" } },
    take: 200,
  });
  return NextResponse.json(packets);
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const [project, crewMember] = await Promise.all([
    prisma.project.findFirst({ where: { id: parsed.data.projectId }, select: { id: true } }),
    prisma.crewMember.findFirst({ where: { id: parsed.data.crewMemberId }, select: { id: true } }),
  ]);
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (!crewMember) return NextResponse.json({ error: "Crew member not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(project.id, "open start paperwork");
  if (closedRefusal) return closedRefusal;
  const packet = await prisma.startworkPacket.upsert({
    where: {
      tenantId_projectId_crewMemberId: {
        tenantId: auth.tenantId,
        projectId: project.id,
        crewMemberId: crewMember.id,
      },
    },
    create: { tenantId: auth.tenantId, projectId: project.id, crewMemberId: crewMember.id },
    update: {},
    include: { crewMember: { select: { id: true, name: true } } },
  });
  return NextResponse.json(packet, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
