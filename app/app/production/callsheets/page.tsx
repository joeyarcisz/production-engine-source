import { prisma } from "@/lib/prisma";
import CallSheetsPageClient from "./CallSheetsPageClient";
import type { CallSheetStatus } from "@/lib/production-types";

export const metadata = { title: "Call sheets · Production Engine" };

async function CallSheetsPage() {
  // Select only the columns the list renders. The CallSheet model carries ~45
  // columns (including the intentionally-duplicated shoot-day anchor fields and
  // seven @db.Text equipment fields); a bare `include` shipped all of them per
  // row to keep 8. This is a read-only projection and does not touch the
  // CallSheet/ScheduleDay duplicated-column design.
  const callSheets = await prisma.callSheet.findMany({
    select: {
      id: true,
      projectId: true,
      shootDate: true,
      callTime: true,
      wrapTime: true,
      locationName: true,
      status: true,
      project: { select: { id: true, name: true } },
      _count: { select: { crewCalls: true } },
    },
    orderBy: { shootDate: "desc" },
  });

  const serialized = callSheets.map((cs) => ({
    id: cs.id,
    projectId: cs.projectId,
    // PE seam: donor Project.title is Project.name here (module 3).
    project: { id: cs.project.id, title: cs.project.name },
    shootDate: cs.shootDate.toISOString(),
    callTime: cs.callTime,
    wrapTime: cs.wrapTime,
    locationName: cs.locationName,
    status: cs.status as CallSheetStatus,
    _count: cs._count,
  }));

  return <CallSheetsPageClient callSheets={serialized} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CallSheetsPageScoped(...args: Parameters<typeof CallSheetsPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => CallSheetsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
