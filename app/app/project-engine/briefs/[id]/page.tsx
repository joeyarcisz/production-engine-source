import { estimateReviewRisks } from "@/lib/project-engine/estimate-review-warnings";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import ProjectEngineWorkspace, {
  type WorkspaceInitial,
} from "@/components/admin/ProjectEngineWorkspace";
import ParsedBriefSummary from "@/components/admin/intake/ParsedBriefSummary";
import type {
  ScopePacketToolInput,
  DeliverableMatrixRow,
} from "@/lib/scope-engine-types";
import type { ParsedBrief } from "@/lib/parse-brief";
import {
  deriveDealLifecycle,
  isScopeRunResumable,
  productionPhaseLabel,
  type DeriveBriefInput,
} from "@/lib/project-engine/lifecycle";
import {
  scoreBriefIntake,
  buildIntakeChecklist,
  buildMissingInfoReviewCategories,
} from "@/lib/intake-completeness";
import {
  buildWorkspaceAiMeta,
  type WorkspaceAiMeta,
  type WorkspaceIntegrity,
} from "@/lib/project-engine/ai-meta";
import { parseScenarioEstimateSanityCheckFromNotes } from "@/lib/scenario-estimate-sanity";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";

export const metadata = { title: "Brief · Production Engine" };

async function ProjectEngineWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const brief = await prisma.brief.findFirst({
    where: { id },
    include: {
      attachments: true,
      contact: true,
      project: {
        select: {
          id: true,
          name: true,
          phase: true,
          status: true,
          deletedAt: true,
          closedAt: true,
        },
      },
      bidScenarios: {
        orderBy: { label: "asc" },
        include: {
          estimate: {
            select: {
              id: true,
              estimateNumber: true,
              totalCents: true,
              status: true,
              validUntil: true,
              createdAt: true,
              notes: true,
              client: { select: { name: true } },
              contact: { select: { name: true } },
            },
          },
        },
      },
      scopeSnapshots: {
        where: { supersededById: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        include: {
          assumptions: { orderBy: { sortOrder: "asc" } },
          exclusions: { orderBy: { sortOrder: "asc" } },
          risks: true,
          deliverableMatrix: true,
        },
      },
    },
  });

  if (!brief) notFound();

  const snap = brief.scopeSnapshots[0] ?? null;
  const hasSnapshot = Boolean(snap);

  const confidence = snap?.confidence;
  const normalizedConfidence: "high" | "medium" | "low" =
    confidence === "high" || confidence === "low" ? confidence : "medium";

  const packet: ScopePacketToolInput | null = snap
    ? {
        title: brief.title,
        summary: snap.summary ?? "",
        market: snap.market ?? "",
        projectType: snap.projectType ?? "",
        shootDays: snap.shootDays ?? 0,
        confidence: normalizedConfidence,
        assumptions: snap.assumptions.map((a) => ({ text: a.text })),
        exclusions: snap.exclusions.map((e) => ({ text: e.text })),
        risks: [...estimateReviewRisks(brief.bidScenarios), ...snap.risks.map((r) => ({
          text: r.text,
          severity: r.severity as "low" | "medium" | "high",
          mitigation: r.mitigation ?? undefined,
        }))],
        deliverableMatrix: {
          rows:
            ((snap.deliverableMatrix[0]?.rows as unknown) as
              | DeliverableMatrixRow[]
              | null) ?? [],
        },
        bidScenarios: brief.bidScenarios.map((s) => ({
          label: s.label as "A" | "B" | "C",
          title: s.title,
          description: s.description ?? undefined,
          estimateStub: {
            shootDays: snap.shootDays ?? 0,
            projectType: snap.projectType ?? "",
          },
        })),
      }
    : null;

  // Primary estimate = bid scenario B first, then the first scenario with an
  // estimate. This matches how promote picks the budget seed.
  const primaryEstimateId =
    brief.bidScenarios.find((bs) => bs.label === "B" && bs.estimate)?.estimate
      ?.id ??
    brief.bidScenarios.find((bs) => bs.estimate)?.estimate?.id ??
    null;

  // Derive the canonical lifecycle for this brief with the SAME engine the
  // Project Drafts list uses, so the brief header and the list never disagree.
  // The promotion bridge below reads `isPromoted` (driven by brief.projectId),
  // not brief.status, and surfaces an orphaned promotion (status=promoted with
  // no linked project, e.g. when the production project was hard-deleted).
  const deriveInput: DeriveBriefInput = {
    status: brief.status,
    projectId: brief.projectId,
    clientName: brief.clientName,
    contactName: brief.contact?.name ?? null,
    hasScopeSnapshot: hasSnapshot,
    project: brief.project
      ? {
          id: brief.project.id,
          title: brief.project.name,
          phase: brief.project.phase ?? "",
          status: brief.project.status,
          deletedAt: brief.project.deletedAt,
        }
      : null,
    scenarios: brief.bidScenarios.map((s) => ({
      label: s.label,
      // PE seam (C2): lifecycle totals are integer cents matching the DB rows
      // directly (no conversion at this seam).
      totalCents: s.totalCents,
      estimate: s.estimate
        ? {
            estimateNumber: s.estimate.estimateNumber ?? "",
            status: s.estimate.status,
            validUntil: s.estimate.validUntil,
            totalCents: s.estimate.totalCents,
            clientName: s.estimate.client?.name ?? null,
            contactName: s.estimate.contact?.name ?? null,
          }
        : null,
    })),
  };
  const derived = deriveDealLifecycle(deriveInput);

  // Stage 01 Intake summary, computed with the same helpers the full Intake
  // Review page uses so the folded summary and the detailed view agree.
  const intakeCategories = buildMissingInfoReviewCategories(brief);
  const intakeReview = {
    completenessScore: scoreBriefIntake(brief).score,
    checklistCount: buildIntakeChecklist(brief).length,
    needsAttentionCount: intakeCategories.filter((c) => c.status !== "present")
      .length,
  };

  // Assistant Producer freshness/staleness per AI section, plus the integrity
  // flags Prompt 2 deferred. Every timestamp is already loaded here, so the
  // rules run server-side (the old client scopeIsStale could never fire).
  const primaryEstimateCreatedAt =
    brief.bidScenarios.find((bs) => bs.estimate?.id === primaryEstimateId)
      ?.estimate?.createdAt ?? null;
  const aiMeta: WorkspaceAiMeta = buildWorkspaceAiMeta({
    parsedBriefAt: brief.parsedBriefAt,
    inputsChangedAt: brief.inputsChangedAt,
    scopeCorrectionAt: brief.scopeCorrectionAt,
    snapshotCreatedAt: snap?.createdAt ?? null,
    estimateCreatedAt: primaryEstimateCreatedAt,
  });
  const integrity: WorkspaceIntegrity = {
    flags: derived.flags,
    headlineIsExpired: derived.headlineIsExpired,
    headlineIsDeclined: derived.headlineIsDeclined,
    headlineEstimateNumber: derived.headlineEstimateNumber,
    headlineTotalCents: derived.headlineTotalCents,
  };

  // A run the producer walked away from leaves the brief at `analyzing`
  // forever. Derived here so the workspace can offer the run again instead of
  // rendering a permanently inert button.
  const scopeRunResumable = isScopeRunResumable({
    status: brief.status,
    hasScopeSnapshot: hasSnapshot,
    updatedAt: brief.updatedAt,
  });

  const initial: WorkspaceInitial = {
    id: brief.id,
    title: brief.title,
    status: brief.status,
    updatedAt: brief.updatedAt.toISOString(),
    scopeRunResumable,
    rawText: brief.rawText,
    market: brief.market,
    agency: brief.agency,
    targetStartDate: brief.targetStartDate?.toISOString() ?? null,
    targetEndDate: brief.targetEndDate?.toISOString() ?? null,
    // PE seam (C2): the workspace form edits dollars; cents live in the DB.
    budgetHint: brief.budgetHintCents != null ? brief.budgetHintCents / 100 : null,
    projectTypeHint: brief.projectTypeHint,
    scopeCorrectionNotes: brief.scopeCorrectionNotes,
    scopeCorrectionAt: brief.scopeCorrectionAt?.toISOString() ?? null,
    contact: brief.contact
      ? {
          id: brief.contact.id,
          name: brief.contact.name,
          company: brief.contact.company,
        }
      : null,
    project: brief.project
      ? { id: brief.project.id, title: brief.project.name }
      : null,
    bridge: {
      isPromoted: derived.isPromoted,
      // Orphaned promotion: brief claims promoted but no project is linked
      // (the production project was deleted). Cannot link, must repair.
      isBrokenPromotion: brief.status === "promoted" && !brief.projectId,
      stageLabel: derived.stageLabel,
      productionPhaseLabel: productionPhaseLabel(derived.productionPhase),
      productionDeleted: derived.productionDeleted,
      productionClosed: derived.productionClosed,
      productionStateLabel: derived.productionStateLabel,
    },
    intakeReview,
    aiMeta,
    integrity,
    hasSnapshot,
    packet,
    bidScenarios: brief.bidScenarios.map((s) => ({
      id: s.id,
      label: s.label,
      title: s.title,
      description: s.description,
      estimateId: s.estimate?.id ?? null,
      estimateNumber: s.estimate?.estimateNumber ?? null,
      estimateCreatedAt: s.estimate?.createdAt?.toISOString() ?? null,
      estimateSanityCheck: parseScenarioEstimateSanityCheckFromNotes(
        s.estimate?.notes,
      ),
      // PE seam (C2): scenario totals render as dollars here; the integrity
      // headline carries integer cents (formatted via formatCents at the edge).
      total: s.totalCents / 100,
    })),
    primaryEstimateId,
  };

  // Phase 2: surface the parsed output above the workspace when the
  // intake parser has run on this brief. Uses a separate row of the
  // grid so it doesn't disturb the workspace layout below.
  const parsed = brief.parsedBrief
    ? (brief.parsedBrief as unknown as ParsedBrief)
    : null;

  return (
    <AdminPaperPage width="wide">
      {/* A closed job's Scope page opens its brief here. The brief reads only
          until the job is reopened (lib/wrap-access.ts
          refuseIfBriefProjectClosed), and the banner carries the way back. */}
      {derived.productionClosed && brief.project && (
        <ClosedProjectBanner
          projectId={brief.project.id}
          closedAt={
            (brief.project.closedAt ?? brief.project.deletedAt)?.toISOString() ?? null
          }
        />
      )}
      {parsed && (
        <ParsedBriefSummary
          parsed={parsed}
          parsedAt={brief.parsedBriefAt?.toISOString() ?? null}
          briefId={brief.id}
          intakeCompletenessScore={brief.intakeCompletenessScore}
          meta={aiMeta.parse}
        />
      )}
      <ProjectEngineWorkspace initial={initial} />
    </AdminPaperPage>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectEngineWorkspacePageScoped(
  ...args: Parameters<typeof ProjectEngineWorkspacePage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectEngineWorkspacePage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
