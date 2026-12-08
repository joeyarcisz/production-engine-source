import { inheritedCallSheetCrew, INHERITED_CALL_SHEET_CREW_SELECT } from "@/lib/call-sheet-editor-roster";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import {
  getProjectShootDays,
  findShootDayForCallSheet,
} from "@/lib/call-sheet-days";
import CallSheetDetailClient from "./CallSheetDetailClient";
import type {
  CallSheetDetail,
  CallSheetStatus,
  CallSheetSummary,
  LocationOption,
  PrintableScheduleBlock,
  ScheduleBlockType,
  ShootDaySummary,
} from "@/lib/production-types";

export const metadata = { title: "Call sheet · Production Engine" };

async function CallSheetDetailPage({
  params,
}: {
  params: Promise<{ id: string; callSheetId: string }>;
}) {
  const { id: projectIdParam, callSheetId } = await params;

  // PE seam: findFirst so the tenant-scope Prisma extension applies.
  const callSheet = await prisma.callSheet.findFirst({
    where: { id: callSheetId },
    include: {
      project: {
        select: {
          id: true,
          name: true,
          clientName: true,
          clientLogoUrl: true,
          director: true,
          producer: true,
          agency: true,
          poNumber: true,
          projectCrew: { select: INHERITED_CALL_SHEET_CREW_SELECT },
        },
      },
      crewCalls: {
        orderBy: { callTime: "asc" },
        include: {
          crewMember: { select: { phone: true, email: true } },
        },
      },
      scheduleDay: {
        include: {
          equipmentAssignments: true,
          crewAssignments: { select: { ...INHERITED_CALL_SHEET_CREW_SELECT, callTime: true } },
        },
      },
      shootDaySchedule: {
        include: {
          blocks: {
            orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
            include: { location: true },
          },
        },
      },
    },
  });

  if (!callSheet) notFound();

  // Canonicalize: a call sheet reached under the wrong project segment
  // bounces to its real project so the shell header always matches the data.
  if (callSheet.projectId !== projectIdParam) {
    redirect(
      `/app/production/projects/${callSheet.projectId}/callsheets/${callSheet.id}`,
    );
  }

  // "Day X of Y" counts SHOOT DAYS (ScheduleDay), not call sheets. Counting the
  // documents told a producer with three shoot days and one sheet "1 of 1".
  // Shared with the printed sheet and the crew-facing /cs/[token] view so the
  // editor and the document a crew member holds cannot disagree.
  const shootDays = await getProjectShootDays(callSheet.projectId);
  const currentShootDay = findShootDayForCallSheet(shootDays, callSheet.id);
  const dayIndicator = currentShootDay
    ? { day: currentShootDay.dayNumber, total: shootDays.length }
    : null;

  const scheduleBlocks: PrintableScheduleBlock[] | null =
    callSheet.shootDaySchedule
      ? callSheet.shootDaySchedule.blocks
          .filter((b) => b.track === "PRODUCTION")
          .map((b) => ({
            id: b.id,
            blockType: b.blockType as ScheduleBlockType,
            startTime: b.startTime,
            endTime: b.endTime,
            title: b.title,
            description: b.description,
            locationName: b.location?.name ?? null,
          }))
      : null;

  const { projectCrew, ...projectDetails } = callSheet.project;
  const serialized: CallSheetDetail = {
    id: callSheet.id,
    projectId: callSheet.projectId,
    // PE seam: donor Project.title is Project.name here (module 3).
    project: { ...projectDetails, title: callSheet.project.name },
    inheritedCrew: inheritedCallSheetCrew({ project: { projectCrew }, scheduleDay: callSheet.scheduleDay }),
    shootDate: callSheet.shootDate.toISOString(),
    callTime: callSheet.callTime,
    wrapTime: callSheet.wrapTime,
    locationId: callSheet.locationId,
    locationName: callSheet.locationName,
    locationAddress: callSheet.locationAddress,
    parkingNotes: callSheet.parkingNotes,
    scheduleDayId: callSheet.scheduleDayId,
    hospitalName: callSheet.hospitalName,
    hospitalAddress: callSheet.hospitalAddress,
    hospitalPhone: callSheet.hospitalPhone,
    hospitalDistance: callSheet.hospitalDistance,
    weatherSummary: callSheet.weatherSummary,
    weatherTemp: callSheet.weatherTemp,
    sunrise: callSheet.sunrise,
    sunset: callSheet.sunset,
    generalNotes: callSheet.generalNotes,
    specialInstructions: callSheet.specialInstructions,
    // Phase 2 Call Sheet Editor PR E: equipment notes columns.
    equipmentCamera: callSheet.equipmentCamera,
    equipmentLighting: callSheet.equipmentLighting,
    equipmentGrip: callSheet.equipmentGrip,
    equipmentSpecialty: callSheet.equipmentSpecialty,
    equipmentArriving: callSheet.equipmentArriving,
    equipmentReturning: callSheet.equipmentReturning,
    equipmentNotes: callSheet.equipmentNotes,
    // Phase 2 Call Sheet Editor PR F: 3-period weather block.
    weatherMorningSummary: callSheet.weatherMorningSummary,
    weatherMorningTemp: callSheet.weatherMorningTemp,
    weatherEveningSummary: callSheet.weatherEveningSummary,
    weatherEveningTemp: callSheet.weatherEveningTemp,
    weatherFetchedAt: callSheet.weatherFetchedAt?.toISOString() ?? null,
    // Phase 2 Call Sheet Editor PR I: distribution tracking.
    lastSentAt: callSheet.lastSentAt?.toISOString() ?? null,
    sentCount: callSheet.sentCount,
    status: callSheet.status as CallSheetStatus,
    crewCalls: callSheet.crewCalls.map((cc) => ({
      id: cc.id,
      crewMemberId: cc.crewMemberId,
      name: cc.name,
      role: cc.role,
      callTime: cc.callTime,
      notes: cc.notes,
      phone: cc.crewMember?.phone ?? null,
      email: cc.crewMember?.email ?? null,
    })),
    dayIndicator,
    scheduleBlocks,
    createdAt: callSheet.createdAt.toISOString(),
    updatedAt: callSheet.updatedAt.toISOString(),
  };

  const scheduleDayEquipment =
    callSheet.scheduleDay?.equipmentAssignments.map((eq) => ({
      id: eq.id,
      itemName: eq.itemName,
      category: eq.category,
      quantity: eq.quantity,
      // PE seam (C2): DB money is integer cents; donor components render dollars.
      dailyRate: eq.dailyRateCents === null ? null : eq.dailyRateCents / 100,
    })) ?? null;

  // Phase 2 Call Sheet Editor PR A: surface the existing ShootDaySchedule editor
  // inside the call sheet detail page. Auto-creates a ShootDaySchedule when the
  // call sheet is linked to a ScheduleDay but no schedule exists yet. The editor
  // (components/app/production/ShootDayScheduleEditor) plus its API surface
  // already exist; this just renders it where producers expect to build the
  // run-of-day, alongside the call sheet they are filling in.
  let shootDayScheduleSummary: {
    id: string;
    scheduleDayId: string;
  } | null = null;

  const existing = callSheet.shootDaySchedule;
  if (existing) {
    shootDayScheduleSummary = {
      id: existing.id,
      scheduleDayId: existing.scheduleDayId,
    };
  } else if (callSheet.scheduleDayId) {
    // Upsert by the unique scheduleDayId. If another call sheet already linked
    // a schedule to this day, the upsert just attaches it to this call sheet.
    const created = await prisma.shootDaySchedule.upsert({
      where: { scheduleDayId: callSheet.scheduleDayId },
      update: { callSheetId: callSheet.id },
      create: {
        // PE seam: typed creates stamp the tenant explicitly.
        tenantId: requireTenant().tenantId,
        projectId: callSheet.projectId,
        scheduleDayId: callSheet.scheduleDayId,
        callSheetId: callSheet.id,
        title: `Run of Day · ${callSheet.shootDate.toISOString().slice(0, 10)}`,
      },
      select: { id: true },
    });
    shootDayScheduleSummary = {
      id: created.id,
      scheduleDayId: callSheet.scheduleDayId,
    };
  }

  const [siblingCallSheets, projectLocations] = await Promise.all([
    prisma.callSheet.findMany({
      where: { projectId: callSheet.projectId },
      orderBy: { shootDate: "asc" },
      select: {
        id: true,
        projectId: true,
        shootDate: true,
        callTime: true,
        wrapTime: true,
        locationId: true,
        locationName: true,
        status: true,
      },
    }),
    prisma.projectLocation.findMany({
      where: { projectId: callSheet.projectId },
      include: { location: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const locations: LocationOption[] = projectLocations.map(({ location }) => ({
    id: location.id,
    name: location.name,
    address: location.address,
    city: location.city,
    state: location.region,
  }));
  const siblings: CallSheetSummary[] = siblingCallSheets.map((cs) => ({
    id: cs.id,
    projectId: cs.projectId,
    shootDate: cs.shootDate.toISOString(),
    callTime: cs.callTime,
    wrapTime: cs.wrapTime,
    locationId: cs.locationId,
    locationName: cs.locationName,
    status: cs.status as CallSheetStatus,
  }));
  const shootDaySummaries: ShootDaySummary[] = shootDays.map((d) => ({
    key: d.key,
    dayNumber: d.dayNumber,
    shootDate: d.date.toISOString(),
    scheduleDayId: d.scheduleDayId,
    callSheetId: d.callSheetId,
    callTime: d.callTime,
    wrapTime: d.wrapTime,
    locationName: d.locationName,
    callSheetStatus: d.callSheetStatus,
  }));

  // Server-side detection of optional auto-fetch keys. Drives whether the
  // Weather refresh + Hospital lookup buttons render in the editor. Without
  // them, the sections stay editable manually; per NO-DASHBOARD-THEATER we
  // don't render buttons that would only ever surface "key not configured".
  const apiKeys = {
    weather: !!process.env.TOMORROW_IO_API_KEY,
    hospital: !!process.env.GOOGLE_MAPS_API_KEY,
  };

  // PE seam: shoot dates format in the workspace timezone (TenantConfig.ianaTimezone),
  // not the donor's pinned Central. Defaults to UTC when unset.
  const config = await prisma.tenantConfig.findFirst({
    select: { ianaTimezone: true },
  });

  // ProjectShell comes from the projects/[id] layout above this route,
  // same as every other project page; no per-page mount needed.
  return (
    <CallSheetDetailClient
      callSheet={serialized}
      scheduleDayEquipment={scheduleDayEquipment}
      shootDaySchedule={shootDayScheduleSummary}
      locations={locations}
      siblingCallSheets={siblings}
      shootDays={shootDaySummaries}
      apiKeys={apiKeys}
      workspaceTimeZone={config?.ianaTimezone ?? "UTC"}
    />
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CallSheetDetailPageScoped(
  ...args: Parameters<typeof CallSheetDetailPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    CallSheetDetailPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
