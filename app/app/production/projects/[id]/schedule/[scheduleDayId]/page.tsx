import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import { EXAMPLE_ID_PREFIX, isExampleRecordId } from "@/lib/example-project";
import ScheduleDayDetailClient from "./ScheduleDayDetailClient";

export const metadata = { title: "Shoot day · Production Engine" };

async function ScheduleDayDetailPage({
  params,
}: {
  params: Promise<{ id: string; scheduleDayId: string }>;
}) {
  const { id: projectIdParam, scheduleDayId } = await params;

  // PE seam: scoped findFirst over bare findUnique for a caller-supplied id.
  const scheduleDay = await prisma.scheduleDay.findFirst({
    where: { id: scheduleDayId },
    include: {
      // PE seam: donor Project.title is Project.name here (module 3).
      project: { select: { id: true, name: true } },
      crewAssignments: {
        orderBy: { callTime: "asc" },
      },
      equipmentAssignments: {
        orderBy: { itemName: "asc" },
      },
      callSheet: { select: { id: true, status: true } },
      shotLists: { select: { id: true, title: true } },
    },
  });

  if (!scheduleDay) {
    notFound();
  }

  // Canonicalize: a shoot day reached under the wrong project segment bounces
  // to its real project so the shell header always matches the data.
  if (scheduleDay.projectId !== projectIdParam) {
    redirect(`/app/production/projects/${scheduleDay.projectId}/schedule/${scheduleDay.id}`);
  }

  const projectCrewRaw = await prisma.projectCrew.findMany({
    where: { projectId: scheduleDay.projectId },
    include: { crewMember: { select: { id: true, name: true, role: true, dayRateCents: true } } },
  });

  const inventoryRaw = await prisma.gearItem.findMany({ where: { active: true, ...(isExampleRecordId(projectIdParam) ? {} : { id: { not: { startsWith: EXAMPLE_ID_PREFIX } } }) }, orderBy: { name: "asc" }, select: { id: true, name: true, dailyRateCents: true, category: true } });
  const inventoryItems = inventoryRaw.map((item) => ({ id: item.id, name: item.name, category: item.category ?? "Uncategorized", dailyRate: item.dailyRateCents === null ? 0 : item.dailyRateCents / 100 }));
  const inventoryCategories = Array.from(new Set(inventoryItems.map((item) => item.category).filter((value): value is string => Boolean(value))));

  // PE seam (C2): DB money is integer cents; donor components render dollars.
  const projectCrew = projectCrewRaw.map((pc) => ({
    id: pc.id,
    crewMemberId: pc.crewMemberId,
    name: pc.name,
    role: pc.role,
    dayRate: pc.dayRateCents === null ? null : pc.dayRateCents / 100,
    crewMember: pc.crewMember
      ? {
          id: pc.crewMember.id,
          name: pc.crewMember.name,
          role: pc.crewMember.role,
          dayRate: pc.crewMember.dayRateCents === null ? null : pc.crewMember.dayRateCents / 100,
        }
      : null,
  }));

  // PE seam: donor wire shape re-exposed once at this boundary (title,
  // rate/dailyRate dollars) before the verbatim client renders it.
  const donorShaped = {
    ...scheduleDay,
    project: { id: scheduleDay.project.id, title: scheduleDay.project.name },
    crewAssignments: scheduleDay.crewAssignments.map(({ rateCents, ...rest }) => ({
      ...rest,
      rate: rateCents === null ? null : rateCents / 100,
    })),
    equipmentAssignments: scheduleDay.equipmentAssignments.map(
      ({ dailyRateCents, ...rest }) => ({
        ...rest,
        dailyRate: dailyRateCents === null ? null : dailyRateCents / 100,
      }),
    ),
  };
  const serialized = JSON.parse(JSON.stringify(donorShaped));

  // ProjectShell comes from the projects/[id] layout above this route; no
  // per-page mount needed.
  return (
    <ScheduleDayDetailClient
      scheduleDay={serialized}
      inventory={inventoryItems}
      categories={inventoryCategories}
      projectCrew={projectCrew}
      timeZone={await getTenantTimeZone()}
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ScheduleDayDetailPageScoped(
  ...args: Parameters<typeof ScheduleDayDetailPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ScheduleDayDetailPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
