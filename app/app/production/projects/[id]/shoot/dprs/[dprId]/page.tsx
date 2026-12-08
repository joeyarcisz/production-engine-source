import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import type { HotCostCategory } from "@prisma/client";
import DPRStatusChip from "@/components/admin/shoot/DPRStatusChip";
import { formatAdminDateIso } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import IssueSeverityChip from "@/components/admin/shoot/IssueSeverityChip";
import MealPenaltyBadge from "@/components/admin/shoot/MealPenaltyBadge";
import TurnaroundRiskBadge from "@/components/admin/shoot/TurnaroundRiskBadge";
import DPRSetupLog from "@/components/admin/shoot/DPRSetupLog";
import DPRMealBreakLog from "@/components/admin/shoot/DPRMealBreakLog";
import DPRCompanyMoveLog from "@/components/admin/shoot/DPRCompanyMoveLog";
import HotCostEntryForm from "@/components/admin/shoot/HotCostEntryForm";
import HotCostApproveButton from "@/components/admin/shoot/HotCostApproveButton";
import SetIssueForm from "@/components/admin/shoot/SetIssueForm";
import SetIssueResolveButton from "@/components/admin/shoot/SetIssueResolveButton";
import WeatherEventForm from "@/components/admin/shoot/WeatherEventForm";
import WeatherEventActions from "@/components/admin/shoot/WeatherEventActions";
import CoverageGapList from "@/components/admin/shoot/CoverageGapList";
import DPRNotesForm from "@/components/admin/shoot/DPRNotesForm";
import DPRStartButton from "@/components/admin/shoot/DPRStartButton";
import DPRWrapButton from "@/components/admin/shoot/DPRWrapButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatTime } from "@/lib/printable-helpers";
import { parseCallTimeOnDate } from "@/lib/call-time";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";

export const metadata = { title: "Daily production report · Production Engine" };

const HOT_COST_CATEGORY_LABELS: Record<HotCostCategory, string> = {
  overtime: "Overtime",
  meal_penalty: "Meal penalty",
  extra_day_player: "Extra day player",
  extra_gear: "Extra gear",
  weather_related: "Weather related",
  safety_related: "Safety related",
  creative_add: "Creative add",
  other: "Other",
};

async function DPRDetailPage({
  params,
}: {
  params: Promise<{ id: string; dprId: string }>;
}) {
  const { id, dprId } = await params;

  // PE seam: scoped bare-id lookup (findFirst, not findUnique); donor
  // Project.title is Project.name here (module 3).
  // A project moved to Deleted is gone; one finished through Wrap's Close
  // project still reads here, read-only.
  const dpr = await prisma.dailyProductionReport.findFirst({
    where: { id: dprId, project: OPEN_OR_CLOSED_PROJECT_WHERE },
    include: {
      project: {
        select: { id: true, name: true, status: true, deletedAt: true },
      },
      callSheet: { select: { id: true, callTime: true } },
      setups: { orderBy: [{ sortOrder: "asc" }, { plannedAt: "asc" }] },
      mealEvents: { orderBy: { calledAt: "asc" } },
      companyMoves: {
        orderBy: { createdAt: "asc" },
        include: {
          fromLocation: { select: { id: true, name: true } },
          toLocation: { select: { id: true, name: true } },
        },
      },
      hotCosts: { orderBy: { occurredAt: "desc" } },
      issues: {
        orderBy: { occurredAt: "desc" },
        include: { approvalHold: { select: { id: true, resolvedAt: true } } },
      },
      weatherEvents: { orderBy: { occurredAt: "desc" } },
    },
  });
  if (!dpr) notFound();
  if (dpr.projectId !== id) notFound();
  const readOnly = isWrapReadOnly(dpr.project);

  // Both queries are independent of each other once the DPR is loaded.
  // The DPR has no direct relation to a ShotList. Fall back to the
  // project's most recently updated ShotList for the coverage gap
  // surface. The DPR-to-ShotList linkage tightens in a future phase that
  // wires shotIds on setups.
  const [recentShotList, projectLocations] = await Promise.all([
    prisma.shotList.findFirst({
      where: { projectId: id },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    }),
    prisma.projectLocation.findMany({
      where: { projectId: id },
      select: { location: { select: { id: true, name: true } } },
    }),
  ]);
  const locations = projectLocations
    .map((pl) => ({ id: pl.location.id, name: pl.location.name }))
    .filter((location) => location.id)
    .sort((a, b) => a.name.localeCompare(b.name));

  const callAtDate =
    dpr.callSheet?.callTime != null
      ? parseCallTimeOnDate(dpr.shootDate, dpr.callSheet.callTime)
      : null;

  const isWrapped = dpr.status === "wrapped";
  // lib/dpr-status.ts: draft -> in_progress -> wrapped. Each surface renders the
  // one transition the server will accept, so no control can be pressed into a
  // 409. Wrap does not exist on the page until the day has actually started.
  const isDraft = dpr.status === "draft";

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
              Shoot: DPR
            </h1>
            <p className="text-xs text-muted mt-1">
              Shoot date: {formatAdminDateIso(dpr.shootDate)}
              {dpr.callSheet?.callTime ? `, call ${formatTime(dpr.callSheet.callTime)}` : ""}
            </p>
            {isDraft && (
              <p className="text-xs text-muted mt-1">
                {readOnly
                  ? "This project is closed, so this report cannot be started."
                  : "This report is a draft. Select Start day when the shoot begins."}
              </p>
            )}
            {/* Without this line a wrapped report is six greyed-out forms and
                no stated reason, which reads as a broken page. */}
            {isWrapped && (
              <p className="text-xs text-muted mt-1">
                Wrapped
                {dpr.wrappedAt ? ` ${formatAdminDateIso(dpr.wrappedAt)}` : ""}.
                This report is a historical record, so capture is closed.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DPRStatusChip status={dpr.status} />
            {isDraft && !readOnly && <DPRStartButton dprId={dpr.id} />}
            <Link
              href={`/app/production/projects/${id}/shoot/dprs`}
              className="min-h-[44px] flex items-center text-xs uppercase tracking-widest text-muted hover:text-steel"
            >
              All DPRs
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-6">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted mb-1">
              Meal penalty
            </p>
            <MealPenaltyBadge dprId={dpr.id} />
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted mb-1">
              Turnaround risk
            </p>
            <TurnaroundRiskBadge dprId={dpr.id} />
          </div>
        </div>
      </header>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Setup log
        </h2>
        <DPRSetupLog
          dprId={dpr.id}
          initialSetups={dpr.setups.map((s) => ({
            id: s.id,
            sortOrder: s.sortOrder,
            plannedAt: s.plannedAt,
            actualStartAt: s.actualStartAt,
            actualEndAt: s.actualEndAt,
            label: s.label,
            completed: s.completed,
          }))}
          disabled={isWrapped || readOnly}
        />
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Meal events
        </h2>
        <DPRMealBreakLog
          dprId={dpr.id}
          initialMeals={dpr.mealEvents.map((m) => ({
            id: m.id,
            calledAt: m.calledAt,
            restartedAt: m.restartedAt,
            penaltyUnits: m.penaltyUnits,
            notes: m.notes,
          }))}
          callAt={callAtDate}
          disabled={isWrapped || readOnly}
        />
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Company moves
        </h2>
        <DPRCompanyMoveLog
          dprId={dpr.id}
          initialMoves={dpr.companyMoves.map((m) => ({
            id: m.id,
            fromLocationId: m.fromLocationId,
            toLocationId: m.toLocationId,
            fromLocation: m.fromLocation
              ? { id: m.fromLocation.id, name: m.fromLocation.name }
              : null,
            toLocation: m.toLocation
              ? { id: m.toLocation.id, name: m.toLocation.name }
              : null,
            finishedAt: m.finishedAt,
            arrivedAt: m.arrivedAt,
            restartedAt: m.restartedAt,
            notes: m.notes,
          }))}
          locations={locations}
          disabled={isWrapped || readOnly}
        />
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Hot costs
        </h2>
        <HotCostEntryForm
          projectId={dpr.projectId}
          dprId={dpr.id}
          disabled={isWrapped || readOnly}
        />
        <div className="mt-4">
          {dpr.hotCosts.length === 0 ? (
            <EmptyState
              title="Nothing unplanned has been logged against this day."
              detail="A hot cost is a spend that was not in the budget: an extra truck, a replacement lens, overtime meals. Logging it on the day it happens is what gives the overage a paper trail instead of surfacing on a vendor invoice weeks later. Use the form above. Every DPR's hot costs roll up to the project's Shoot hot costs page, which has no form of its own."
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {dpr.hotCosts.map((c) => (
                <li
                  key={c.id}
                  className="border border-card-border rounded p-3 text-sm text-steel flex items-start justify-between gap-3"
                >
                  <div className="flex flex-col gap-1">
                    <p>
                      {c.label}
                      {c.department ? (
                        <span className="text-muted"> · {c.department}</span>
                      ) : null}
                    </p>
                    <p className="text-[10px] uppercase tracking-widest text-muted">
                      {HOT_COST_CATEGORY_LABELS[c.category]} ·{" "}
                      {formatAdminDateIso(c.occurredAt)}
                    </p>
                    {c.notes && (
                      <p className="text-xs text-muted italic">{c.notes}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <p className="text-steel font-[family-name:var(--font-heading)]">
                      {/* PE seam (C2): the canonical cents formatter, which is
                          also the one scripts/check-money-formatting.mjs
                          recognises. The old inline toLocaleString dropped the
                          trailing cent, so the $1,247.50 cost a producer is
                          about to approve read "$1,247.5". */}
                      {formatCents(c.amountCents)}
                    </p>
                    {/* Pending renders the control that ends it, not a chip
                        restating what the missing Approved chip already says. */}
                    {c.approved ? (
                      <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-green-500/20 text-green-300">
                        Approved
                      </span>
                    ) : (
                      <HotCostApproveButton
                        hotCostId={c.id}
                        disabled={isWrapped || readOnly}
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Set issues
        </h2>
        <SetIssueForm
          projectId={dpr.projectId}
          dprId={dpr.id}
          disabled={isWrapped || readOnly}
        />
        <div className="mt-4">
          {dpr.issues.length === 0 ? (
            <EmptyState
              title="No set issue has been logged against this day."
              detail="A set issue is anything that cost the day time or money: a location falling through, gear failing, a cast arrival running long. Writing it down here is what lets a later change order or client conversation point at a record rather than a memory. Use the form above. Issues roll up to the project's Shoot issues page, which has no form of its own."
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {dpr.issues.map((i) => {
                const activeHold =
                  i.approvalHold !== null && i.approvalHold.resolvedAt === null;
                return (
                  <li
                    key={i.id}
                    className="border border-card-border rounded p-3 text-sm text-steel flex items-start justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1">
                      <p>{i.title}</p>
                      {i.description && (
                        <p className="text-xs text-muted">{i.description}</p>
                      )}
                      <p className="text-[10px] uppercase tracking-widest text-muted">
                        {formatAdminDateIso(i.occurredAt)}
                        {i.resolvedAt
                          ? ` · resolved ${formatAdminDateIso(i.resolvedAt)}`
                          : " · open"}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <IssueSeverityChip severity={i.severity} />
                      {activeHold && (
                        <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-red-500/20 text-red-300">
                          Active hold
                        </span>
                      )}
                      {/* Open issues carry the resolve, which is also the only
                          way to clear the hold above. The meta line already
                          says open or resolved, so a resolved row shows no
                          control. */}
                      {i.resolvedAt === null && (
                        <SetIssueResolveButton
                          issueId={i.id}
                          hasActiveHold={activeHold}
                          disabled={isWrapped || readOnly}
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Weather events
        </h2>
        <WeatherEventForm
          projectId={dpr.projectId}
          dprId={dpr.id}
          disabled={isWrapped || readOnly}
        />
        <div className="mt-4">
          {dpr.weatherEvents.length === 0 ? (
            <EmptyState
              title="No weather event has been logged against this day."
              detail="A weather event records the condition and what it cost you: a rain delay, a wind hold, losing the light early. It is the evidence behind a weather day and behind an overage that otherwise reads as poor planning. Use the form above. Unlike hot costs and issues there is no cross-project roll-up, so this report is the only place it is written."
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {dpr.weatherEvents.map((w) => (
                <li
                  key={w.id}
                  className="border border-card-border rounded p-3 text-sm text-steel flex flex-col gap-1"
                >
                  <p>{w.condition}</p>
                  {w.impact && (
                    <p className="text-xs text-muted">{w.impact}</p>
                  )}
                  <p className="text-[10px] uppercase tracking-widest text-muted">
                    {formatAdminDateIso(w.occurredAt)}
                    {w.callChanged ? " · call time changed" : ""}
                  </p>
                  <WeatherEventActions
                    eventId={w.id}
                    condition={w.condition}
                    impact={w.impact}
                    callChanged={w.callChanged}
                    disabled={isWrapped || readOnly}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Coverage gap
        </h2>
        {recentShotList ? (
          <>
            <p className="mb-3 text-xs text-muted">
              Showing this project&apos;s most recently updated shot list and its completion marks.
            </p>
            <CoverageGapList shotListId={recentShotList.id} />
          </>
        ) : (
          <p className="text-xs text-muted">
            No shot list on this project yet.
          </p>
        )}
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Notes
        </h2>
        <DPRNotesForm
          dprId={dpr.id}
          initialMorningNotes={dpr.morningNotes}
          initialLunchCheckNotes={dpr.lunchCheckNotes}
          initialWrapNotes={dpr.wrapNotes}
          disabled={isWrapped || readOnly}
        />
      </section>

      {/* Wrap is the in_progress -> wrapped transition, so the section does not
          exist while the report is still a draft. The consequence copy lives in
          the button's own confirm, not on the page. */}
      {!isDraft && (
        <section className="mb-8 border-t border-card-border pt-6">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
            Wrap
          </h2>
          {readOnly && !isWrapped ? (
            <p className="text-xs text-muted">
              This project is closed, so this report cannot be wrapped.
            </p>
          ) : (
            <DPRWrapButton dprId={dpr.id} alreadyWrapped={isWrapped} />
          )}
        </section>
      )}
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function DPRDetailPageScoped(...args: Parameters<typeof DPRDetailPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => DPRDetailPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
