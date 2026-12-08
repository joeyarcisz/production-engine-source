import type { AccuracyIssue, ProjectCommandState, Severity } from "../types";
import { isProductionGuidanceActive, projectedBudgetCents, slugId, sourceRecord, statusOpen } from "../utils";

function issue(params: Omit<AccuracyIssue, "id" | "projectId" | "status"> & {
  state: ProjectCommandState;
  id: string;
}): AccuracyIssue {
  return {
    id: slugId("accuracy", params.id),
    projectId: params.state.project.projectId,
    title: params.title,
    severity: params.severity,
    category: params.category,
    description: params.description,
    evidence: params.evidence,
    recommendedFix: params.recommendedFix,
    canAutoFix: params.canAutoFix,
    status: "open",
  };
}

function formatCents(cents: number | null | undefined): string {
  if (cents == null) return "Missing";
  return `$${Math.round(cents / 100).toLocaleString()}`;
}

function dollars(value: number | null | undefined): string {
  if (value == null) return "Missing";
  return `$${value.toLocaleString()}`;
}

export function evaluateAccuracyIssues(state: ProjectCommandState): AccuracyIssue[] {
  const { projectId } = state.project;
  const issues: AccuracyIssue[] = [];
  const productionGuidanceActive = isProductionGuidanceActive(state);

  if (!state.project.clientName) {
    issues.push(
      issue({
        state,
        id: "missing_client",
        title: "Client field is not set yet",
        severity: "medium",
        category: "missing_required_field",
        description: "Project header does not identify the client.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: null,
            expectedValue: "Client name",
          },
        ],
        recommendedFix: "Assign the client or link the primary contact.",
        canAutoFix: false,
      }),
    );
  }

  if (!state.project.projectType) {
    issues.push(
      issue({
        state,
        id: "missing_project_type",
        title: "Project type is not set yet",
        severity: "low",
        category: "missing_required_field",
        description: "Project type improves phase-aware recommendations and dependency templates.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: null,
            expectedValue: "Project type",
          },
        ],
        recommendedFix: "Set project type in the project header.",
        canAutoFix: false,
      }),
    );
  }

  if (state.project.startDate && state.project.endDate && state.project.endDate < state.project.startDate) {
    issues.push(
      issue({
        state,
        id: "end_before_start",
        title: "Project date order needs review",
        severity: "high",
        category: "date_conflict",
        description: "The project header shows an end date earlier than the start date.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: `${state.project.startDate.toISOString().slice(0, 10)} to ${state.project.endDate.toISOString().slice(0, 10)}`,
            expectedValue: "End date after start date",
          },
        ],
        recommendedFix: "Correct the project start/end dates from the authoritative schedule.",
        canAutoFix: false,
      }),
    );
  }

  const earliestShoot =
    state.scheduleDays[0]?.date ?? state.callSheets[0]?.shootDate ?? null;
  const latestShoot =
    state.scheduleDays[state.scheduleDays.length - 1]?.date ??
    state.callSheets[state.callSheets.length - 1]?.shootDate ??
    null;
  if (state.project.startDate && earliestShoot && state.project.startDate > earliestShoot) {
    issues.push(
      issue({
        state,
        id: "start_after_shoot",
        title: "Project start date is after first shoot date",
        severity: "high",
        category: "date_conflict",
        description: "Header start date appears later than the production schedule.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: state.project.startDate.toISOString().slice(0, 10),
            expectedValue: earliestShoot.toISOString().slice(0, 10),
          },
        ],
        recommendedFix: "Update the project start date or reconcile schedule/call sheet dates.",
        canAutoFix: false,
      }),
    );
  }

  if (state.project.endDate && latestShoot && state.project.endDate < latestShoot) {
    issues.push(
      issue({
        state,
        id: "end_before_shoot",
        title: "Project end date is before latest shoot date",
        severity: "critical",
        category: "date_conflict",
        description: "Header end date conflicts with schedule/call sheet dates.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: state.project.endDate.toISOString().slice(0, 10),
            expectedValue: latestShoot.toISOString().slice(0, 10),
          },
        ],
        recommendedFix: "Update the project end date or remove erroneous shoot-day records.",
        canAutoFix: false,
      }),
    );
  }

  const noteDayMatch = [state.project.notes, state.project.description, state.project.deliverableNotes]
    .filter(Boolean)
    .join(" ")
    .match(/(\d+)\s*(shoot\s*)?days?/i);
  if (noteDayMatch) {
    const statedDays = Number(noteDayMatch[1]);
    const actualDays = Math.max(state.scheduleDays.length, state.callSheets.length);
    if (actualDays > 0 && statedDays !== actualDays) {
      issues.push(
        issue({
          state,
          id: "shoot_day_count_conflict",
          title: "Stated shoot-day count conflicts with records",
          severity: "high",
          category: "schedule_conflict",
          description: `Text says ${statedDays} day${statedDays === 1 ? "" : "s"}, but schedule/call sheet records imply ${actualDays}.`,
          evidence: [
            {
              ...sourceRecord(projectId, "project", "Project notes / brief", projectId, "overview"),
              observedValue: statedDays,
              expectedValue: actualDays,
            },
            sourceRecord(projectId, "schedule", "Schedule", undefined, "schedule"),
            sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets"),
          ],
          recommendedFix: "Reconcile the day count in notes, schedule days, and call sheets.",
          canAutoFix: false,
        }),
      );
    }
  }

  const budgetProjected = projectedBudgetCents(state);
  const headerLow = state.project.budgetLow ? state.project.budgetLow * 100 : null;
  const headerHigh = state.project.budgetHigh ? state.project.budgetHigh * 100 : null;
  if (state.project.budgetLow && state.project.budgetHigh && state.project.budgetLow > state.project.budgetHigh) {
    issues.push(
      issue({
        state,
        id: "budget_range_inverted",
        title: "Budget low is greater than budget high",
        severity: "critical",
        category: "budget_conflict",
        description: "The project header budget range is inverted.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: `${dollars(state.project.budgetLow)} - ${dollars(state.project.budgetHigh)}`,
            expectedValue: "Low <= high",
          },
        ],
        recommendedFix: "Correct the header budget range.",
        canAutoFix: false,
      }),
    );
  }

  if (budgetProjected && headerHigh && (budgetProjected < (headerLow ?? 0) * 0.8 || budgetProjected > headerHigh * 1.15)) {
    issues.push(
      issue({
        state,
        id: "budget_panel_header_conflict",
        title: "Budget panel conflicts with header range",
        severity: "high",
        category: "budget_conflict",
        description: `Projected budget ${formatCents(budgetProjected)} is outside the visible header range ${dollars(state.project.budgetLow)} - ${dollars(state.project.budgetHigh)}.`,
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            observedValue: `${dollars(state.project.budgetLow)} - ${dollars(state.project.budgetHigh)}`,
            expectedValue: formatCents(budgetProjected),
          },
          ...(state.projectBudget
            ? [
                {
                  ...sourceRecord(projectId, "budget", "Project budget", state.projectBudget.id, "budget"),
                  observedValue: formatCents(budgetProjected),
                },
              ]
            : []),
        ],
        recommendedFix: "Choose the authoritative budget and update the stale field.",
        canAutoFix: false,
      }),
    );
  }

  const openCriticalTasks = state.tasks.filter((task) => task.isCritical && statusOpen(task.status));
  if (openCriticalTasks.length > 0 && productionGuidanceActive) {
    issues.push(
      issue({
        state,
        id: "phase_with_open_important_tasks",
        title: "Important tasks remain open in the current phase",
        severity: "medium",
        category: "unsafe_state",
        description: `${openCriticalTasks.length} important task${openCriticalTasks.length === 1 ? "" : "s"} remain open in ${state.project.phase}.`,
        evidence: openCriticalTasks.slice(0, 6).map((task) => ({
          ...sourceRecord(projectId, "task", task.title, task.id, "tasks"),
          observedValue: task.status,
          expectedValue: "Done / handled when useful",
        })),
        recommendedFix: "Handle, dismiss with reason, or assign an owner for later follow-up.",
        canAutoFix: false,
      }),
    );
  }

  const staleTasks = state.tasks.filter((task) => {
    if (!statusOpen(task.status)) return false;
    const ageMs = Date.now() - task.updatedAt.getTime();
    return ageMs > 1000 * 60 * 60 * 24 * 14;
  });
  if (staleTasks.length > 0) {
    issues.push(
      issue({
        state,
        id: "stale_open_tasks",
        title: "Open tasks have not been updated in over 14 days",
        severity: "medium",
        category: "stale_data",
        description: `${staleTasks.length} open task${staleTasks.length === 1 ? "" : "s"} appear stale.`,
        evidence: staleTasks.slice(0, 8).map((task) => ({
          ...sourceRecord(projectId, "task", task.title, task.id, "tasks"),
          observedValue: task.updatedAt.toISOString().slice(0, 10),
          expectedValue: "Recent owner update",
        })),
        recommendedFix: "Refresh task status, owner, due date, or dismiss obsolete tasks with a reason.",
        canAutoFix: false,
      }),
    );
  }

  const duplicateUrlMap = new Map<string, string[]>();
  for (const cast of state.projectCasts) {
    const entries = [
      ["Website", cast.castMember.website],
      ["IMDb", cast.castMember.imdbUrl],
      ["Media Kit", cast.castMember.mediaKitUrl],
    ].filter((entry): entry is [string, string] => Boolean(entry[1]));
    for (const [label, value] of entries) {
      const normalized = value.trim().replace(/\/+$/, "").toLowerCase();
      duplicateUrlMap.set(normalized, [...(duplicateUrlMap.get(normalized) ?? []), `${cast.castMember.name} ${label}`]);
    }
  }
  const duplicateUrls = [...duplicateUrlMap.entries()].filter(([, labels]) => labels.length > 1);
  if (duplicateUrls.length > 0) {
    issues.push(
      issue({
        state,
        id: "duplicate_talent_urls",
        title: "Talent profile URLs appear duplicated",
        severity: "medium",
        category: "duplicate_data",
        description: "One or more talent URLs are repeated across profile fields.",
        evidence: duplicateUrls.slice(0, 5).map(([url, labels]) => ({
          ...sourceRecord(projectId, "project_cast", labels.join(", "), undefined, "cast"),
          observedValue: url,
          expectedValue: "Distinct URL fields unless intentionally shared",
        })),
        recommendedFix: "Normalize talent links into the correct Resume, Actors Access, Agency/Profile, or media-kit field.",
        canAutoFix: false,
      }),
    );
  }

  return issues.sort((a, b) => {
    const rank: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    return rank[b.severity] - rank[a.severity] || a.title.localeCompare(b.title);
  });
}
