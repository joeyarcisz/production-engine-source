import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  buildCrewStartPacketUrl,
  getCrewStartPacketStatus,
  getOrCreateCrewStartPacketLink,
  revokeCrewStartPacketLink,
} from "@/lib/crew-start-packet";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z.object({ projectCrewId: z.string().min(1) });

/** Per-crew-line start packet status for the job, for the Crew tab. */
async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const lines = await prisma.projectCrew.findMany({
    where: { projectId: id },
    select: { id: true },
  });
  const linked = new Set(
    (
      await prisma.crewStartPacketLink.findMany({
        where: { projectId: id },
        select: { projectCrewId: true },
      })
    ).map((link) => link.projectCrewId),
  );
  const statuses = await Promise.all(
    lines.map(async (line) => ({
      projectCrewId: line.id,
      hasLink: linked.has(line.id),
      status: await getCrewStartPacketStatus(line.id),
    })),
  );
  return NextResponse.json(
    { statuses },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/**
 * The crew line's private start packet link, created on first ask. Same
 * shape as timecards/signoff-link: the producer copies it and sends it
 * however they reach that person; PE sends nothing.
 */
async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  // Client-supplied FK, validated in the caller's tenant before the write.
  const deniedRelation = await assertRelationTenant(prisma.projectCrew, parsed.data.projectCrewId);
  if (deniedRelation) return deniedRelation;
  const line = await prisma.projectCrew.findFirst({
    where: { id: parsed.data.projectCrewId, projectId: id },
    select: { id: true },
  });
  if (!line) return NextResponse.json({ error: "That crew line is not on this job." }, { status: 404 });
  const link = await getOrCreateCrewStartPacketLink(id, line.id);
  return NextResponse.json(
    { url: buildCrewStartPacketUrl(new URL(request.url).origin, link.token) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/**
 * Revokes the crew line's start packet link. The old URL stops working at
 * once; copying the link again makes a new one.
 */
async function DELETEInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const deniedRelation = await assertRelationTenant(prisma.projectCrew, parsed.data.projectCrewId);
  if (deniedRelation) return deniedRelation;
  const line = await prisma.projectCrew.findFirst({
    where: { id: parsed.data.projectCrewId, projectId: id },
    select: { id: true },
  });
  if (!line) return NextResponse.json({ error: "That crew line is not on this job." }, { status: 404 });
  const revoked = await revokeCrewStartPacketLink(line.id);
  if (!revoked) return NextResponse.json({ error: "This crew line has no packet link to revoke." }, { status: 404 });
  return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
