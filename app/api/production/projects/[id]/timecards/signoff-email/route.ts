import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import {
  listSignoffEmailRows,
  sendTimecardSignoffEmail,
  type SignoffEmailOutcome,
} from "@/lib/timecard-signoff-email";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

type Context = { params: Promise<{ id: string }> };

/** Who can be emailed a sign-off link, for the panel and the bulk confirm. */
async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ rows: await listSignoffEmailRows(id) });
}

const bodySchema = z.union([
  z.object({ projectCrewId: z.string().min(1) }),
  z.object({ all: z.literal(true) }),
]);

/**
 * Emails one crew member their sign-off link, or everyone on the job with an
 * unsigned day. The bulk list is worked out here from the job, never taken
 * from the page, so a tampered request can only reach this job's crew.
 */
async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const closedRefusal = await refuseIfProjectClosed(id, "email a timecard link");
  if (closedRefusal) return closedRefusal;
  const project = await prisma.project.findFirst({ where: { id }, select: { name: true } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let crewIds: string[];
  if ("projectCrewId" in parsed.data) {
    // Client-supplied FK, validated in the caller's tenant before any write.
    const deniedRelation = await assertRelationTenant(prisma.projectCrew, parsed.data.projectCrewId);
    if (deniedRelation) return deniedRelation;
    crewIds = [parsed.data.projectCrewId];
  } else {
    const rows = await listSignoffEmailRows(id);
    crewIds = rows.filter((row) => row.email && row.unsignedDays > 0).map((row) => row.projectCrewId);
  }

  const { companyName } = await getWorkspaceBrand();
  const origin = new URL(request.url).origin;
  const results: { projectCrewId: string; outcome: SignoffEmailOutcome }[] = [];
  // One at a time: a handful of crew per job, and each send stamps its own link.
  for (const projectCrewId of crewIds) {
    const outcome = await sendTimecardSignoffEmail({
      projectId: id,
      projectCrewId,
      origin,
      companyName,
      projectName: project.name,
    });
    results.push({ projectCrewId, outcome });
  }
  if ("projectCrewId" in parsed.data && results[0]?.outcome === "not_found") {
    return NextResponse.json({ error: "That crew line has no timecards on this job." }, { status: 404 });
  }
  return NextResponse.json({ results });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
