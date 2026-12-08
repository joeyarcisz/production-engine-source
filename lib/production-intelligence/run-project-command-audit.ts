import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { evaluateAccuracyIssues } from "./accuracy/evaluate-accuracy-issues";
// evaluateAutomationDrafts intentionally not imported. Its output was zeroed
// per AP autonomy doctrine ("AP noticed N issues" recommendation clouds fail
// the SUGGEST test). The evaluator file is preserved for a future
// producer-action loop that drives real auto-fixes on these signals through
// the gated proposal flow.
import { evaluateProjectBlockers } from "./blockers/evaluate-project-blockers";
import { evaluateRequiredDecisions } from "./decisions/evaluate-required-decisions";
import { evaluateDependencyChains } from "./dependencies/evaluate-dependency-chains";
import { evaluateProjectReadiness } from "./readiness/evaluate-project-readiness";
import { evaluateProjectRisks } from "./risks/evaluate-project-risks";
import { summarizeProjectCommandAudit } from "./summaries/summarize-project-command-audit";
import { loadProjectCommandState } from "./load-project-command-state";
import {
  actionFromAccuracyIssue,
  actionFromBlocker,
  actionFromDecision,
  actionFromRisk,
} from "./action-registry";
import { momentumText } from "./momentum-language";
import type {
  AccuracyIssue,
  AutomationDraftOpportunity,
  ProjectBlocker,
  ProjectCommandAudit,
  ProjectDependencyChain,
  ProjectCommandState,
  ProjectDecision,
  ProjectRisk,
  ReadinessCategoryResult,
  RiskLevel,
  SourceRecord,
} from "./types";

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

function dateFromIso(value: string | undefined): Date | undefined {
  return value ? new Date(value) : undefined;
}

function isoFromDate(value: Date | null | undefined): string | undefined {
  return value ? value.toISOString() : undefined;
}

function jsonArray<T>(value: Prisma.JsonValue | null | undefined): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function jsonObject<T>(value: Prisma.JsonValue | null | undefined): T | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as T;
}

const LATE_PHASE_CONTEXT_CATEGORIES = new Set<ReadinessCategoryResult["key"]>([
  "schedule",
  "crew",
  "equipment",
  "locations",
  "safety",
  "permits",
  "insurance",
  "callSheets",
]);

const LATE_PHASE_WORK_PATTERN =
  /\b(post|edit|cut|version|revision|review|feedback|approval|approve|approved|deliverable|delivery|export|final|finish|finishing|color|mix|audio|sound|graphics|caption|subtitle|client review|portal|media|file|drive|upload|wrap|billing|invoice|actual|archive|closeout|close out)\b/i;

const PRODUCTION_PRESSURE_PATTERN =
  /\b(call\s*sheet|crew call|hospital|safety plan|permit|fire marshal|pyro|firearm|drone|airspace|coi|insurance|location agreement|talent release|minor|guardian|schedule day|shoot day|before shoot|shoot work)\b/i;

function auditItemText(item: {
  title?: string;
  reason?: string;
  recommendedAction?: string;
  recommendedOption?: string;
  description?: string;
  sourceRecord?: SourceRecord;
  sourceRecords?: SourceRecord[];
}) {
  return [
    item.title,
    item.reason,
    item.recommendedAction,
    item.recommendedOption,
    item.description,
    item.sourceRecord?.type,
    item.sourceRecord?.label,
    ...(item.sourceRecords ?? []).flatMap((record) => [record.type, record.label]),
  ]
    .filter(Boolean)
    .join(" ");
}

function latePhaseRiskLevel(score: number): RiskLevel {
  if (score < 45) return "Critical";
  if (score < 65) return "High";
  if (score < 82) return "Medium";
  return "Low";
}

function isLatePhaseProductionPressure(
  state: ProjectCommandState | null | undefined,
  item: Parameters<typeof auditItemText>[0],
) {
  if (!state || !["post", "wrap", "closed"].includes(state.project.phase)) return false;
  const text = auditItemText(item);
  return PRODUCTION_PRESSURE_PATTERN.test(text) && !LATE_PHASE_WORK_PATTERN.test(text);
}

function applyPhaseMomentum(audit: ProjectCommandAudit, state?: ProjectCommandState | null): ProjectCommandAudit {
  if (!state || !["post", "wrap", "closed"].includes(state.project.phase)) return audit;

  const readinessCategories = audit.readiness.categories.map((category) => {
    if (!LATE_PHASE_CONTEXT_CATEGORIES.has(category.key)) return category;
    const score = Math.max(category.score, 88);
    return {
      ...category,
      score,
      status: "ready" as const,
      missingRequirements: [],
      blockingItems: [],
    };
  });
  const overallScore =
    readinessCategories.length > 0
      ? Math.max(0, Math.min(100, Math.round(readinessCategories.reduce((sum, item) => sum + item.score, 0) / readinessCategories.length)))
      : audit.readiness.overallScore;

  return {
    ...audit,
    readiness: {
      ...audit.readiness,
      overallScore,
      riskLevel: latePhaseRiskLevel(overallScore),
      categories: readinessCategories,
    },
    blockers: audit.blockers.filter((blocker) => !isLatePhaseProductionPressure(state, blocker)),
    risks: audit.risks.filter((risk) => !isLatePhaseProductionPressure(state, risk)),
    decisions: audit.decisions.filter((decision) => !isLatePhaseProductionPressure(state, decision)),
    accuracyIssues: audit.accuracyIssues.filter((issue) => !isLatePhaseProductionPressure(state, issue)),
    recommendedActions: audit.recommendedActions.filter((action) => !isLatePhaseProductionPressure(state, action)),
    automationDrafts: audit.automationDrafts.filter((draft) => !isLatePhaseProductionPressure(state, draft)),
  };
}

function normalizeCommandAuditLanguage(audit: ProjectCommandAudit, state?: ProjectCommandState | null): ProjectCommandAudit {
  const phaseAdjusted = applyPhaseMomentum(audit, state);
  return {
    ...phaseAdjusted,
    summary: momentumText(summarizeProjectCommandAudit(phaseAdjusted)),
    readiness: {
      ...phaseAdjusted.readiness,
      categories: phaseAdjusted.readiness.categories.map((category) => ({
        ...category,
        missingRequirements: category.missingRequirements.map(momentumText),
        blockingItems: category.blockingItems.map(momentumText),
      })),
    },
    blockers: phaseAdjusted.blockers.map((blocker) => ({
      ...blocker,
      title: momentumText(blocker.title),
      reason: momentumText(blocker.reason),
    })),
    risks: phaseAdjusted.risks.map((risk) => ({
      ...risk,
      title: momentumText(risk.title),
      reason: momentumText(risk.reason),
      recommendedAction: momentumText(risk.recommendedAction),
    })),
    decisions: phaseAdjusted.decisions.map((decision) => ({
      ...decision,
      title: momentumText(decision.title),
      reason: momentumText(decision.reason),
      options: decision.options.map(momentumText),
      recommendedOption: momentumText(decision.recommendedOption),
    })),
    dependencyChains: phaseAdjusted.dependencyChains.map((chain) => ({
      ...chain,
      name: momentumText(chain.name),
      scenario: momentumText(chain.scenario),
      items: chain.items.map((item) => ({
        ...item,
        title: momentumText(item.title),
      })),
    })),
    accuracyIssues: phaseAdjusted.accuracyIssues.map((issue) => ({
      ...issue,
      title: momentumText(issue.title),
      description: momentumText(issue.description),
      recommendedFix: momentumText(issue.recommendedFix),
    })),
    recommendedActions: phaseAdjusted.recommendedActions.map((action) => ({
      ...action,
      title: momentumText(action.title),
      reason: momentumText(action.reason),
    })),
    automationDrafts: phaseAdjusted.automationDrafts.map((draft) => ({
      ...draft,
      title: momentumText(draft.title),
      reason: momentumText(draft.reason),
    })),
  };
}

export function buildProjectCommandAuditFromState(
  state: ProjectCommandState,
): ProjectCommandAudit {
  const accuracyIssues = evaluateAccuracyIssues(state);
  const readiness = evaluateProjectReadiness(state);
  const blockers = evaluateProjectBlockers(state);
  const risks = evaluateProjectRisks(state, blockers);
  const decisions = evaluateRequiredDecisions(state, blockers, risks, accuracyIssues);
  const dependencyChains = evaluateDependencyChains(state);
  // automationDrafts intentionally zeroed. evaluateAutomationDrafts was
  // producing "Draft Fire Marshal Notice / Generate COI Request / Draft EMT
  // Booking Request" suggestion rows that the audit pipeline persisted to
  // ProjectAuditRun and any consumer (chat tools, future LLM
  // prompts reading audit state) could surface. That violates the AP
  // autonomy doctrine "AP-noticed-N-issues → SUGGEST → do not ship" test.
  // If a future producer-action loop needs to drive a real auto-fix on
  // these signals, wire it through the gated proposal flow instead of
  // returning a recommendation cloud here.
  const automationDrafts: AutomationDraftOpportunity[] = [];
  const recommendedActions = [
    ...blockers.slice(0, 8).map((blocker) => actionFromBlocker(state, blocker)),
    ...accuracyIssues.slice(0, 4).map(actionFromAccuracyIssue),
    ...risks.slice(0, 6).map(actionFromRisk),
    ...decisions.slice(0, 5).map(actionFromDecision),
  ].slice(0, 16);

  const audit: ProjectCommandAudit = {
    projectId: state.project.projectId,
    generatedAt: new Date().toISOString(),
    readiness,
    blockers,
    risks,
    decisions,
    dependencyChains,
    accuracyIssues,
    recommendedActions,
    automationDrafts,
    summary: "",
  };

  audit.summary = summarizeProjectCommandAudit(audit);
  return normalizeCommandAuditLanguage(audit, state);
}

export async function loadLatestProjectCommandAudit(
  projectId: string,
): Promise<ProjectCommandAudit | null> {
  const run = await prisma.projectAuditRun.findFirst({
    where: { projectId },
    orderBy: { generatedAt: "desc" },
    include: {
      readinessSnapshots: {
        orderBy: { generatedAt: "desc" },
        take: 1,
      },
      blockers: { orderBy: { generatedAt: "asc" } },
      risks: { orderBy: { generatedAt: "asc" } },
      decisions: { orderBy: { generatedAt: "asc" } },
      dependencyChains: { orderBy: { generatedAt: "asc" } },
      accuracyIssues: { orderBy: { generatedAt: "asc" } },
      automationDrafts: { orderBy: { generatedAt: "asc" } },
    },
  });

  if (!run) return null;

  const generatedAt = run.generatedAt.toISOString();
  const snapshot = run.readinessSnapshots[0];
  const blockers: ProjectBlocker[] = run.blockers.map((blocker) => ({
    id: blocker.findingKey,
    projectId: blocker.projectId,
    title: blocker.title,
    severity: blocker.severity as ProjectBlocker["severity"],
    reason: blocker.reason,
    ownerId: blocker.ownerId ?? undefined,
    ownerLabel: blocker.ownerLabel ?? undefined,
    dueDate: isoFromDate(blocker.dueDate),
    sourceRecord: jsonObject<SourceRecord>(blocker.sourceRecord),
    affectedPhase: blocker.affectedPhase,
    requiredBefore: blocker.requiredBefore,
    status: blocker.status as ProjectBlocker["status"],
  }));
  const risks: ProjectRisk[] = run.risks.map((risk) => ({
    id: risk.findingKey,
    projectId: risk.projectId,
    title: risk.title,
    category: risk.category as ProjectRisk["category"],
    severity: risk.severity as ProjectRisk["severity"],
    probability: risk.probability as ProjectRisk["probability"],
    impact: risk.impact as ProjectRisk["impact"],
    reason: risk.reason,
    evidence: jsonArray<ProjectRisk["evidence"][number]>(risk.evidence),
    recommendedAction: risk.recommendedAction,
    ownerId: risk.ownerId ?? undefined,
    ownerLabel: risk.ownerLabel ?? undefined,
    dueDate: isoFromDate(risk.dueDate),
    sourceType: risk.sourceType ?? undefined,
    sourceId: risk.sourceId ?? undefined,
  }));
  const decisions: ProjectDecision[] = run.decisions.map((decision) => ({
    id: decision.findingKey,
    projectId: decision.projectId,
    title: decision.title,
    reason: decision.reason,
    options: jsonArray<string>(decision.options),
    recommendedOption: decision.recommendedOption,
    financialImpact: decision.financialImpact,
    scheduleImpact: decision.scheduleImpact,
    safetyImpact: decision.safetyImpact,
    requiredByDate: isoFromDate(decision.requiredByDate),
    ownerId: decision.ownerId ?? undefined,
    ownerLabel: decision.ownerLabel ?? undefined,
    status: decision.status as ProjectDecision["status"],
    sourceRecords: jsonArray<SourceRecord>(decision.sourceRecords),
    auditTrail: jsonArray<ProjectDecision["auditTrail"][number]>(decision.auditTrail),
  }));
  const dependencyChains: ProjectDependencyChain[] = run.dependencyChains.map((chain) => ({
    id: chain.findingKey,
    projectId: chain.projectId,
    name: chain.name,
    scenario: chain.scenario,
    status: chain.chainStatus as ProjectDependencyChain["status"],
    items: jsonArray<ProjectDependencyChain["items"][number]>(chain.items),
    sourceRecords: jsonArray<SourceRecord>(chain.sourceRecords),
  }));
  const accuracyIssues: AccuracyIssue[] = run.accuracyIssues.map((issue) => ({
    id: issue.findingKey,
    projectId: issue.projectId,
    title: issue.title,
    severity: issue.severity as AccuracyIssue["severity"],
    category: issue.category as AccuracyIssue["category"],
    description: issue.description,
    evidence: jsonArray<AccuracyIssue["evidence"][number]>(issue.evidence),
    recommendedFix: issue.recommendedFix,
    canAutoFix: issue.canAutoFix,
    status: issue.status as AccuracyIssue["status"],
  }));
  const automationDrafts: AutomationDraftOpportunity[] = run.automationDrafts.map((draft) => ({
    id: draft.findingKey,
    projectId: draft.projectId,
    title: draft.title,
    draftType: draft.draftType as AutomationDraftOpportunity["draftType"],
    reason: draft.reason,
    authorityLevel: 3,
    sourceRecords: jsonArray<SourceRecord>(draft.sourceRecords),
  }));
  const stateForActions = await loadProjectCommandState(run.projectId).catch(() => null);

  const audit: ProjectCommandAudit = {
    projectId: run.projectId,
    generatedAt,
    readiness: snapshot
      ? {
          projectId: snapshot.projectId,
          overallScore: snapshot.overallScore,
          riskLevel: snapshot.riskLevel as RiskLevel,
          categories: jsonArray<ReadinessCategoryResult>(snapshot.categories),
          lastEvaluatedAt: snapshot.lastEvaluatedAt.toISOString(),
        }
      : {
          projectId: run.projectId,
          overallScore: run.readinessScore,
          riskLevel: run.riskLevel as RiskLevel,
          categories: [],
          lastEvaluatedAt: generatedAt,
        },
    blockers,
    risks,
    decisions,
    dependencyChains,
    accuracyIssues,
    recommendedActions: [
      ...blockers.slice(0, 8).map((blocker) => actionFromBlocker(stateForActions ?? {
        project: {
          projectId: run.projectId,
          title: "",
          clientName: null,
          projectType: null,
          phase: "brief",
          startDate: null,
          endDate: null,
          budgetLow: null,
          budgetHigh: null,
          description: null,
          notes: null,
          director: null,
          producer: null,
          deliverableNotes: null,
          shootLocation: null,
        },
        scheduleDays: [],
        callSheets: [],
        shotLists: [],
        projectCrew: [],
        projectEquipment: [],
        projectLocations: [],
        tasks: [],
        safetyPlan: null,
        permits: [],
        insuranceRequests: [],
        projectBudget: null,
        changeOrders: [],
        approvals: { pendingDecisions: [], holds: [] },
        deliverables: [],
        projectCasts: [],
        files: [],
        vendorQuotes: [],
        vendorCommitments: [],
        holds: [],
        bookings: [],
        dprs: [],
        archiveRecords: [],
        clientInvoices: [],
      }, blocker)),
      ...accuracyIssues.slice(0, 4).map(actionFromAccuracyIssue),
      ...risks.slice(0, 6).map(actionFromRisk),
      ...decisions.slice(0, 5).map(actionFromDecision),
    ].slice(0, 16),
    automationDrafts,
    summary: run.summary,
    lastAuditId: run.id,
  };

  return normalizeCommandAuditLanguage(audit, stateForActions);
}

async function persistProjectCommandAudit(
  audit: ProjectCommandAudit,
  generatedBy: "system" | "user" | "assistant",
): Promise<string> {
  const sourceRecords = [
    ...audit.readiness.categories.flatMap((category) => category.sourceRecords),
    ...audit.blockers.flatMap((blocker) => blocker.sourceRecord ? [blocker.sourceRecord] : []),
    ...audit.risks.flatMap((risk) => risk.evidence),
    ...audit.accuracyIssues.flatMap((issue) => issue.evidence),
  ].slice(0, 250);

  // PE seam: the twin's command-intelligence models carry a required tenantId
  // (the donor app is single-tenant). The scoped Prisma client auto-stamps it, but
  // the generated create/createMany input TYPES still demand it, so pin it
  // explicitly from the ambient scope the route wrapper entered.
  const tenantId = requireTenant().tenantId;

  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.projectAuditRun.create({
      data: {
        projectId: audit.projectId,
        tenantId,
        generatedBy,
        status: "open",
        summary: audit.summary,
        readinessScore: audit.readiness.overallScore,
        riskLevel: audit.readiness.riskLevel,
        sourceRecords: jsonValue(sourceRecords),
        counts: jsonValue({
          blockers: audit.blockers.length,
          criticalBlockers: audit.blockers.filter((blocker) => blocker.severity === "critical").length,
          risks: audit.risks.length,
          decisions: audit.decisions.length,
          accuracyIssues: audit.accuracyIssues.length,
          dependencyChains: audit.dependencyChains.length,
          automationDrafts: audit.automationDrafts.length,
        }),
      },
    });

    await tx.projectReadinessSnapshot.create({
      data: {
        projectId: audit.projectId,
        tenantId,
        auditRunId: created.id,
        generatedBy,
        status: "open",
        overallScore: audit.readiness.overallScore,
        riskLevel: audit.readiness.riskLevel,
        categories: jsonValue(audit.readiness.categories),
        sourceRecords: jsonValue(sourceRecords),
        lastEvaluatedAt: new Date(audit.readiness.lastEvaluatedAt),
      },
    });

    if (audit.blockers.length > 0) {
      await tx.projectBlocker.createMany({
        data: audit.blockers.map((blocker) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: blocker.id,
          generatedBy,
          status: blocker.status,
          title: blocker.title,
          severity: blocker.severity,
          reason: blocker.reason,
          ownerId: blocker.ownerId,
          ownerLabel: blocker.ownerLabel,
          dueDate: dateFromIso(blocker.dueDate),
          sourceRecord: blocker.sourceRecord ? jsonValue(blocker.sourceRecord) : undefined,
          affectedPhase: blocker.affectedPhase,
          requiredBefore: blocker.requiredBefore,
        })),
      });
    }

    if (audit.risks.length > 0) {
      await tx.projectRisk.createMany({
        data: audit.risks.map((risk) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: risk.id,
          generatedBy,
          status: "open",
          title: risk.title,
          category: risk.category,
          severity: risk.severity,
          probability: risk.probability,
          impact: risk.impact,
          reason: risk.reason,
          evidence: jsonValue(risk.evidence),
          recommendedAction: risk.recommendedAction,
          ownerId: risk.ownerId,
          ownerLabel: risk.ownerLabel,
          dueDate: dateFromIso(risk.dueDate),
          sourceType: risk.sourceType,
          sourceId: risk.sourceId,
        })),
      });
    }

    if (audit.decisions.length > 0) {
      await tx.projectDecision.createMany({
        data: audit.decisions.map((decision) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: decision.id,
          generatedBy,
          status: decision.status,
          title: decision.title,
          reason: decision.reason,
          options: jsonValue(decision.options),
          recommendedOption: decision.recommendedOption,
          financialImpact: decision.financialImpact,
          scheduleImpact: decision.scheduleImpact,
          safetyImpact: decision.safetyImpact,
          requiredByDate: dateFromIso(decision.requiredByDate),
          ownerId: decision.ownerId,
          ownerLabel: decision.ownerLabel,
          sourceRecords: jsonValue(decision.sourceRecords),
          auditTrail: jsonValue(decision.auditTrail),
        })),
      });
    }

    if (audit.dependencyChains.length > 0) {
      await tx.projectDependencyChain.createMany({
        data: audit.dependencyChains.map((chain) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: chain.id,
          generatedBy,
          status: "open",
          name: chain.name,
          scenario: chain.scenario,
          chainStatus: chain.status,
          items: jsonValue(chain.items),
          sourceRecords: jsonValue(chain.sourceRecords),
        })),
      });
    }

    if (audit.accuracyIssues.length > 0) {
      await tx.projectAccuracyIssue.createMany({
        data: audit.accuracyIssues.map((issue) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: issue.id,
          generatedBy,
          status: issue.status,
          title: issue.title,
          severity: issue.severity,
          category: issue.category,
          description: issue.description,
          evidence: jsonValue(issue.evidence),
          recommendedFix: issue.recommendedFix,
          canAutoFix: issue.canAutoFix,
        })),
      });
    }

    if (audit.automationDrafts.length > 0) {
      await tx.projectAutomationDraft.createMany({
        data: audit.automationDrafts.map((draft) => ({
          projectId: audit.projectId,
          tenantId,
          auditRunId: created.id,
          findingKey: draft.id,
          generatedBy,
          status: "draft_opportunity",
          title: draft.title,
          draftType: draft.draftType,
          reason: draft.reason,
          authorityLevel: draft.authorityLevel,
          sourceRecords: jsonValue(draft.sourceRecords),
        })),
      });
    }

    return created;
  });

  await logActivity({
    type: "created",
    projectId: audit.projectId,
    description: `Ran project intelligence sync: ${audit.readiness.overallScore}% readiness, ${audit.blockers.length} guidance items, ${audit.risks.length} risks`,
    metadata: jsonValue({
      action: "project_command_audit",
      auditRunId: run.id,
      readinessScore: audit.readiness.overallScore,
      riskLevel: audit.readiness.riskLevel,
      criticalBlockers: audit.blockers.filter((blocker) => blocker.severity === "critical").length,
      risks: audit.risks.length,
      decisions: audit.decisions.length,
      accuracyIssues: audit.accuracyIssues.length,
    }),
  });

  return run.id;
}

export async function runProjectCommandAudit(params: {
  projectId: string;
  generatedBy?: "system" | "user" | "assistant";
  persist?: boolean;
}): Promise<ProjectCommandAudit> {
  const state = await loadProjectCommandState(params.projectId);
  const audit = buildProjectCommandAuditFromState(state);

  if (params.persist !== false) {
    const auditRunId = await persistProjectCommandAudit(
      audit,
      params.generatedBy ?? "system",
    );
    audit.lastAuditId = auditRunId;
  }

  return audit;
}
