import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { timecardsCsv } from "@/lib/timecards";

type Context = { params: Promise<{ id: string }> };

/** Every timecard on the job as CSV, for whichever payroll company runs it. */
async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id }, select: { id: true, name: true } });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = await prisma.timecard.findMany({
    where: { projectId: id },
    include: { projectCrew: { select: { name: true, role: true } } },
    orderBy: [{ workDate: "asc" }, { createdAt: "asc" }],
  });
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "job";
  return new NextResponse(timecardsCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="timecards-${slug}.csv"`,
    },
  });
}

export const GET = withTenantRoute(GETInner);
