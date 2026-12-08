import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { buildTimecardSignoffUrl, getOrCreateTimecardSignoffLink } from "@/lib/timecard-signoff";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z.object({ projectCrewId: z.string().min(1) });

/**
 * The crew line's private sign-off link, created on first ask. The producer
 * copies it and sends it however they reach that person; PE sends nothing.
 */
async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const closedRefusal = await refuseIfProjectClosed(id, "share a timecard link");
  if (closedRefusal) return closedRefusal;
  // Client-supplied FK, validated in the caller's tenant before the write.
  const deniedRelation = await assertRelationTenant(prisma.projectCrew, parsed.data.projectCrewId);
  if (deniedRelation) return deniedRelation;
  const line = await prisma.projectCrew.findFirst({
    where: { id: parsed.data.projectCrewId, projectId: id },
    select: { id: true },
  });
  if (!line) return NextResponse.json({ error: "That crew line is not on this job." }, { status: 404 });
  const link = await getOrCreateTimecardSignoffLink(id, line.id);
  return NextResponse.json(
    { url: buildTimecardSignoffUrl(new URL(request.url).origin, link.token) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export const POST = withTenantRoute(POSTInner);
