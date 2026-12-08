import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import StartDPRForm, {
  type StartDPRCallSheetOption,
} from "@/components/admin/shoot/StartDPRForm";
import ClosedProjectNotice from "@/components/wrap/ClosedProjectNotice";
import { formatAdminDate, formatAdminDateIso } from "@/lib/dates";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatTime } from "@/lib/printable-helpers";

export const metadata = { title: "New daily report · Production Engine" };

// DailyProductionReport is unique on [tenantId, projectId, shootDate] and on
// callSheetId, so a call sheet is only an eligible origin while its day has no
// report. Both keys are compared on the UTC calendar day, which is what
// POST /api/shoot/dprs stores (it anchors the day to noon UTC).
function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function StartShootDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ callSheetId?: string }>;
}) {
  const { id } = await params;
  const { callSheetId } = await searchParams;
  const project = await getWrapProject(id);
  if (!project) notFound();
  if (isWrapReadOnly(project)) {
    return (
      <ClosedProjectNotice
        projectId={project.id}
        closedAt={project.closedAt ?? project.deletedAt}
        action="create a daily production report"
      />
    );
  }

  const [callSheets, existingDprs, requestedCallSheet] = await Promise.all([
    prisma.callSheet.findMany({
      where: { projectId: id, dpr: { is: null } },
      select: { id: true, shootDate: true, callTime: true },
      orderBy: { shootDate: "asc" },
    }),
    prisma.dailyProductionReport.findMany({
      where: { projectId: id },
      select: { id: true, callSheetId: true, shootDate: true },
    }),
    callSheetId
      ? prisma.callSheet.findFirst({
          where: { id: callSheetId, projectId: id },
          select: { id: true, shootDate: true },
        })
      : Promise.resolve(null),
  ]);

  const requestedDay = requestedCallSheet
    ? utcDayKey(requestedCallSheet.shootDate)
    : null;
  if (requestedCallSheet) {
    const existing =
      existingDprs.find((dpr) => dpr.callSheetId === requestedCallSheet.id) ??
      existingDprs.find((dpr) => utcDayKey(dpr.shootDate) === requestedDay);
    if (existing) {
      redirect(`/app/production/projects/${project.id}/shoot/dprs/${existing.id}`);
    }
  }

  const takenDays = new Set(existingDprs.map((d) => utcDayKey(d.shootDate)));
  const seen = new Set<string>();
  const options: StartDPRCallSheetOption[] = [];
  for (const sheet of callSheets) {
    const day = utcDayKey(sheet.shootDate);
    if (takenDays.has(day) || seen.has(day)) continue;
    if (day === requestedDay && sheet.id !== requestedCallSheet?.id) continue;
    seen.add(day);
    options.push({
      id: sheet.id,
      shootDate: day,
      label: `${formatAdminDate(sheet.shootDate, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })}${sheet.callTime ? `, call ${formatTime(sheet.callTime)}` : ""}`,
    });
  }
  const requestedUnavailable = Boolean(
    callSheetId && !options.some((sheet) => sheet.id === callSheetId),
  );

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          New daily report
        </h1>
        <Link
          href={`/app/production/projects/${project.id}/shoot/dprs`}
          className="text-xs uppercase tracking-widest text-muted hover:text-steel"
        >
          All DPRs
        </Link>
      </header>

      {requestedUnavailable ? (
        <div className="max-w-2xl">
          <p role="alert" className="text-sm text-red-400">
            This call sheet is unavailable for a new report in this project.
          </p>
          <Link
            href={`/app/production/projects/${project.id}/shoot/dprs/new`}
            className="mt-2 inline-flex min-h-[44px] items-center text-sm text-steel underline underline-offset-4 hover:text-muted"
          >
            Choose another call sheet or date
          </Link>
        </div>
      ) : (
        <StartDPRForm
          key={`${project.id}:${callSheetId ?? ""}`}
          projectId={project.id}
          callSheets={options}
          todayIso={formatAdminDateIso(new Date())}
          initialCallSheetId={callSheetId}
        />
      )}
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function StartShootDayPageScoped(
  ...args: Parameters<typeof StartShootDayPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => StartShootDayPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
