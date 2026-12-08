"use client";

import { useState, useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ScopeEngineChat from "@/components/admin/ScopeEngineChat";
import ScopePacketView, {
  type ScopePacketScenarioAction,
} from "@/components/admin/ScopePacketView";
import CreateProjectFromBrief from "@/components/admin/CreateProjectFromBrief";
import BriefShareButton from "@/components/admin/project-engine/BriefShareButton";
import BidScenarioEstimates, {
  type BidScenarioRow,
} from "@/components/admin/BidScenarioEstimates";
import type { ScopePacketToolInput } from "@/lib/scope-engine-types";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import {
  AiFreshness,
  FlagPill,
  AiActionButton,
  ProvenanceTag,
  ReviewStatusBadge,
} from "@/components/admin/ai/AiMeta";
import type {
  WorkspaceAiMeta,
  WorkspaceIntegrity,
} from "@/lib/project-engine/ai-meta";
import { projectBookHref, projectCommandHref } from "@/lib/project-engine/project-href";
import { formatCents } from "@/lib/money";
import { SCOPE_RUN_MAX_MS } from "@/lib/project-engine/lifecycle";

type TabKey =
  | "intake"
  | "scope"
  | "scenarios"
  | "estimate"
  | "proposal"
  | "mobilization";

export interface WorkspaceInitial {
  id: string;
  title: string;
  status: string;
  /** Last server activity, used only to bound observation of a background run. */
  updatedAt?: string;
  /** Brief is parked at `analyzing` from an interrupted run and can be started again. */
  scopeRunResumable?: boolean;
  rawText: string;
  market: string | null;
  agency: string | null;
  targetStartDate: string | null;
  targetEndDate: string | null;
  budgetHint: number | null;
  projectTypeHint: string | null;
  scopeCorrectionNotes: string | null;
  scopeCorrectionAt: string | null;
  contact: { id: string; name: string; company: string | null } | null;
  project: { id: string; title: string } | null;
  bridge: WorkspaceBridge;
  intakeReview: WorkspaceIntakeReview;
  aiMeta: WorkspaceAiMeta;
  integrity: WorkspaceIntegrity;
  hasSnapshot: boolean;
  packet: ScopePacketToolInput | null;
  bidScenarios: BidScenarioRow[];
  primaryEstimateId: string | null;
}

/** Stage 01 Intake summary, computed server-side from the same intake
 *  completeness helpers the full Intake Review page uses. Lets Intake own
 *  "what we know vs. what's missing" and link to the detailed review. */
export interface WorkspaceIntakeReview {
  completenessScore: number | null;
  checklistCount: number;
  needsAttentionCount: number;
}

/** Promotion-bridge state, derived once on the server with the same lifecycle
 *  engine the Project Drafts list uses. `isPromoted` is driven by the linked
 *  production project (brief.projectId), never brief.status, so the header
 *  badge and stage-07 Mobilization always agree. */
export interface WorkspaceBridge {
  isPromoted: boolean;
  /** Brief claims promoted but no project is linked (the production project
   *  was deleted). Cannot link, must repair. */
  isBrokenPromotion: boolean;
  stageLabel: string;
  productionPhaseLabel: string | null;
  /** True only when the linked project was moved to Deleted (route 404s). No
   *  forward link is rendered in this case. */
  productionDeleted: boolean;
  /** The linked project was closed through Wrap. The brief is that job's
   *  record: its controls hide, its routes refuse, and it opens the Book. */
  productionClosed: boolean;
  /** "Deleted" / "Archived" / "Closed" for an off-active linked project. */
  productionStateLabel: string | null;
}

const OS_TABS: Array<{ key: TabKey; label: string; short: string }> = [
  { key: "intake", label: "Intake", short: "01" },
  { key: "scope", label: "Scope", short: "02" },
  { key: "scenarios", label: "Options", short: "03" },
  { key: "estimate", label: "Estimate", short: "04" },
  { key: "proposal", label: "Proposal", short: "05" },
  { key: "mobilization", label: "Kickoff", short: "06" },
];

function money(value: number | null | undefined) {
  if (!value) return "Not priced";
  return `$${value.toLocaleString()}`;
}

function moneyCents(cents: number | null | undefined) {
  if (!cents) return "Not priced";
  return formatCents(cents);
}

function compactDate(iso: string | null) {
  if (!iso) return "Unconfirmed";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Accent text on a neutral wash so risk chips read in BOTH the dark workspace
// and the tan paper surface (.admin-paper collapses bg-red/bg-amber + text-red/
// text-amber to one solid color, which would hide the text on a same-hue fill).
function riskTone(severity?: string) {
  if (severity === "high") return "border-red-300/40 bg-black/5 text-red-700";
  if (severity === "medium") return "border-amber-300/40 bg-black/5 text-amber-700";
  return "border-steel/25 bg-steel/10 text-steel";
}

function compactText(text: string, limit = 260) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  const firstSentence = cleaned.match(/^(.+?[.!?])\s/)?.[1];
  const candidate = firstSentence && firstSentence.length <= limit ? firstSentence : cleaned;
  return candidate.length > limit ? `${candidate.slice(0, limit - 1).trim()}...` : candidate;
}

function buildWorkspaceDna(initial: WorkspaceInitial) {
  if (initial.packet?.summary) return compactText(initial.packet.summary);

  const type = initial.projectTypeHint
    ? initial.projectTypeHint.replace(/_/g, " ")
    : "new production inquiry";
  const schedule =
    initial.targetStartDate || initial.targetEndDate
      ? `${compactDate(initial.targetStartDate)} to ${compactDate(initial.targetEndDate)}`
      : "dates unconfirmed";
  const budget = initial.budgetHint ? `with a ${money(initial.budgetHint)} budget signal` : "with budget still open";
  return `${type} ${budget}; ${schedule}.`;
}

function nextProducerMove(initial: WorkspaceInitial) {
  if (initial.bridge.productionClosed) return "The project is closed. Reopen it to change this brief.";
  if (initial.project) return "Launch kickoff from the active project command center.";
  if (initial.primaryEstimateId) return "Shape the proposal story and decide whether this is ready to send.";
  if (initial.bidScenarios.some((scenario) => scenario.estimateId)) {
    return "Choose the strongest bid path, then open the estimate readout.";
  }
  if (initial.hasSnapshot) return "Compare Lean, Base, and Elevated production paths.";
  return "Generate the brief breakdown so the Assistant Producer can extract the production architecture.";
}

function stageState(tab: TabKey, initial: WorkspaceInitial) {
  if (tab === "intake" || tab === "scope") return "Open";
  if (tab === "scenarios") return initial.hasSnapshot ? "Open" : "Needs scope";
  if (tab === "estimate") {
    return initial.primaryEstimateId ? "Open" : "Needs scenario";
  }
  if (tab === "proposal") {
    return initial.primaryEstimateId ? "Open" : "Needs estimate";
  }
  // Stage 07 Mobilization reads the SAME promotion signal as the header badge.
  if (initial.bridge.isPromoted) return "Became a project";
  if (initial.bridge.isBrokenPromotion) return "Link broken";
  return "Needs award";
}

export default function ProjectEngineWorkspace({
  initial,
}: {
  initial: WorkspaceInitial;
}) {
  const router = useRouter();
  const [committedSnapshot, setHasSnapshot] = useState(false);
  const hasSnapshot = initial.hasSnapshot || committedSnapshot;
  const [observedBackgroundRun] = useState(initial.status === "analyzing");
  const [recoveryRequested, setRecoveryRequested] = useState(false);
  const [observationStartedAt] = useState(Date.now);
  const [observedAt, setObservedAt] = useState(observationStartedAt);
  const [refreshPending, startRefresh] = useTransition();
  const lastActivityAt = initial.updatedAt ? Date.parse(initial.updatedAt) : observationStartedAt;
  const observationExpired = initial.scopeRunResumable ||
    (initial.status === "analyzing" && observedAt - lastActivityAt > SCOPE_RUN_MAX_MS);
  const observing = initial.status === "analyzing" && !observationExpired;
  const backgroundFailed = observedBackgroundRun && initial.status === "draft";
  const needsRecovery = Boolean(observationExpired || backgroundFailed);

  useEffect(() => {
    if (!observing) return;
    const timer = setInterval(() => {
      setObservedAt(Date.now());
      // Refresh only reads the server component. It must never start AI work.
      if (!refreshPending) startRefresh(() => router.refresh());
    }, 3000);
    return () => clearInterval(timer);
  }, [observing, refreshPending, router]);
  const scenariosHaveEstimates = initial.bidScenarios.some(
    (scenario) => scenario.estimateId,
  );

  const [tab, setTab] = useState<TabKey>(() => {
    if (initial.project) return "mobilization";
    if (hasSnapshot && initial.primaryEstimateId) return "estimate";
    if (hasSnapshot) return "scope";
    return "intake";
  });
  // The six-stage tab bar is retired from the default view behind this toggle.
  // The readiness checklist is the calm default; "Show all stages" reveals the
  // full internal process for power navigation. Jumping to a stage from the
  // checklist opens its lane without needing the bar.
  const [showAllStages, setShowAllStages] = useState(false);
  function goToStage(next: TabKey) {
    setTab(next);
    setShowAllStages(true);
  }

  const [agency, setAgency] = useState(initial.agency ?? "");
  const [targetStartDate, setTargetStartDate] = useState(
    initial.targetStartDate ? initial.targetStartDate.slice(0, 10) : "",
  );
  const [targetEndDate, setTargetEndDate] = useState(
    initial.targetEndDate ? initial.targetEndDate.slice(0, 10) : "",
  );
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [correctionText, setCorrectionText] = useState(
    initial.scopeCorrectionNotes ?? "",
  );
  const [correctionSavedAt, setCorrectionSavedAt] = useState(
    initial.scopeCorrectionAt,
  );
  const [correctionStatus, setCorrectionStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [regenerateSignal, setRegenerateSignal] = useState(0);
  const [correctionPanelOpen, setCorrectionPanelOpen] = useState(false);
  const [scopeEstimatePendingId, setScopeEstimatePendingId] = useState<
    string | null
  >(null);
  const [scopeEstimateError, setScopeEstimateError] = useState<string | null>(
    null,
  );
  // Server-derived: the scope packet's inputs changed after it was built. The
  // old client comparison could never fire (the workspace never sees rawText
  // change), so freshness is computed in the brief page and threaded here.
  const scopeIsStale = initial.aiMeta.scope.isStale;

  useEffect(() => {
    if (saveStatus !== "saved") return;
    const timeout = setTimeout(() => setSaveStatus("idle"), 2000);
    return () => clearTimeout(timeout);
  }, [saveStatus]);

  async function saveBriefMeta() {
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/scope-engine/briefs/${initial.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agency: agency.trim() || null,
          targetStartDate: targetStartDate
            ? new Date(targetStartDate).toISOString()
            : null,
          targetEndDate: targetEndDate
            ? new Date(targetEndDate).toISOString()
            : null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The brief could not be saved. Try again."),
        );
      }
      setSaveStatus("saved");
      router.refresh();
    } catch (e) {
      setSaveError(
        displayErrorMessage(e, "The brief could not be saved. Try again."),
      );
      setSaveStatus("error");
    }
  }

  async function saveScopeCorrection({ regenerate = false } = {}) {
    const notes = correctionText.trim();
    if (notes.length < 10) {
      setCorrectionError("Add a short note about what the AI got wrong.");
      setCorrectionStatus("error");
      return;
    }

    setCorrectionStatus("saving");
    setCorrectionError(null);
    try {
      const res = await fetch(`/api/scope-engine/briefs/${initial.id}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The route's error field is authored copy; anything else falls back.
        const authored = (body as { error?: unknown })?.error;
        throw new ApiMessageError(
          typeof authored === "string" && authored.trim()
            ? authored
            : "The correction could not be saved. Try again.",
        );
      }
      const correction = (body as {
        correction?: { scopeCorrectionAt?: string | null };
      }).correction;
      setCorrectionSavedAt(correction?.scopeCorrectionAt ?? new Date().toISOString());
      setCorrectionStatus("saved");
      if (regenerate) {
        setTab("scope");
        setRegenerateSignal((value) => value + 1);
      } else {
        router.refresh();
      }
    } catch (e) {
      setCorrectionError(
        displayErrorMessage(e, "The correction could not be saved. Try again."),
      );
      setCorrectionStatus("error");
    }
  }

  async function generateEstimateFromScenario(scenarioId: string) {
    setScopeEstimatePendingId(scenarioId);
    setScopeEstimateError(null);
    try {
      const res = await fetch(
        `/api/scope-engine/briefs/${initial.id}/scenarios/${scenarioId}/generate-estimate`,
        { method: "POST" },
      );
      const body: { error?: string; estimateId?: string } = await res
        .json()
        .catch(() => ({}));
      if (!res.ok) {
        throw new ApiMessageError(
          typeof body.error === "string" && body.error.trim()
            ? body.error
            : "The estimate could not be generated. Try again.",
        );
      }
      router.refresh();
      if (body.estimateId) {
        router.push(`/app/estimates/${body.estimateId}`);
        return;
      }
      setTab("estimate");
    } catch (e) {
      setScopeEstimateError(
        displayErrorMessage(e, "The estimate could not be generated. Try again."),
      );
    } finally {
      setScopeEstimatePendingId(null);
    }
  }

  const promoted = initial.bridge.isPromoted;
  const brokenPromotion = initial.bridge.isBrokenPromotion;
  const closed = initial.bridge.productionClosed;
  const topRisks = initial.packet?.risks.slice(0, 3) ?? [];
  const recommendedScenario =
    initial.bidScenarios.find((scenario) => scenario.label === "B") ??
    initial.bidScenarios[0] ??
    null;
  const scopeScenarioActions: ScopePacketScenarioAction[] = initial.bidScenarios
    .filter((scenario) => !closed || scenario.estimateId)
    .map((scenario) => ({
      label: scenario.label,
      estimateId: scenario.estimateId,
      estimateNumber: scenario.estimateNumber,
      total: scenario.total,
      pending: scopeEstimatePendingId === scenario.id,
      disabled: Boolean(
        scopeEstimatePendingId && scopeEstimatePendingId !== scenario.id,
      ),
      onGenerate: scenario.estimateId
        ? undefined
        : () => generateEstimateFromScenario(scenario.id),
    }));
  // Headline ceiling comes from the trustworthy (active, non-expired) estimate
  // the deriver picked, never the naive max that silently trusted an expired
  // figure. headlineIsExpired drives the integrity flag below.
  const headlineTotalCents = initial.integrity.headlineTotalCents;

  // The readiness checklist: the calm default orientation that replaces the
  // six-stage tab ceremony. Done-signals come straight from the same lifecycle
  // signals the tabs use, so the checklist and the stages never disagree. Each
  // line opens its stage lane when clicked.
  const readiness: Array<{
    key: TabKey;
    label: string;
    state: "done" | "attention" | "pending";
    sub: string;
  }> = [
    {
      key: "intake",
      label: "Brief read",
      state: initial.packet || hasSnapshot ? "done" : "pending",
      sub:
        initial.packet || hasSnapshot
          ? "Brief parsed into a breakdown."
          : "Generate the breakdown from the brief.",
    },
    {
      key: "scope",
      label: "Scope confirmed",
      state: !hasSnapshot ? "pending" : scopeIsStale ? "attention" : "done",
      sub: !hasSnapshot
        ? "No breakdown yet."
        : scopeIsStale
          ? "Brief changed after the packet. Review before pricing."
          : "Breakdown locked.",
    },
    {
      key: "estimate",
      label: "Estimate approved",
      state: !initial.primaryEstimateId
        ? "pending"
        : initial.aiMeta.estimate.isStale
          ? "attention"
          : "done",
      sub: !initial.primaryEstimateId
        ? "No estimate yet."
        : initial.aiMeta.estimate.isStale
          ? "Scope changed after this estimate."
          : `${moneyCents(headlineTotalCents)} on the recommended path.`,
    },
    {
      key: "mobilization",
      label: "Project created",
      state:
        promoted && !initial.bridge.productionDeleted
          ? "done"
          : brokenPromotion || initial.bridge.productionDeleted
            ? "attention"
            : "pending",
      sub:
        promoted && !initial.bridge.productionDeleted
          ? "Linked to a production project."
          : brokenPromotion
            ? "Project link broken. Repair it."
            : initial.bridge.productionDeleted
              ? "Linked project was deleted. Repair the link."
              : "Create the project once the estimate is approved.",
    },
  ];

  const tabReadiness: Record<
    TabKey,
    { ready: boolean; advisoryReason: string | null }
  > = {
    intake: { ready: true, advisoryReason: null },
    scope: { ready: true, advisoryReason: null },
    scenarios: hasSnapshot
      ? { ready: true, advisoryReason: null }
      : {
          ready: false,
          advisoryReason: "Comparing options works best after a brief breakdown.",
        },
    estimate:
      hasSnapshot && (initial.primaryEstimateId || scenariosHaveEstimates)
        ? { ready: true, advisoryReason: null }
        : hasSnapshot
          ? {
              ready: false,
              advisoryReason: "An estimate will make this view more useful.",
            }
          : {
              ready: false,
              advisoryReason: "Scope and an estimate will make this view more useful.",
            },
    proposal: initial.primaryEstimateId
      ? { ready: true, advisoryReason: null }
      : {
          ready: false,
          advisoryReason: "A proposal works best with an estimate.",
        },
    mobilization: promoted
      ? { ready: true, advisoryReason: null }
      : {
          ready: false,
          advisoryReason: "Kickoff is most useful after award or becoming a project.",
        },
  };

  return (
    <div className="space-y-5">
      <div role="status" aria-live="polite" aria-atomic="true">
        {observing ? (
          <p className="border border-card-border bg-card px-4 py-3 text-sm text-steel">
            {hasSnapshot ? "Generating the estimate. Scope is saved." : "Generating scope and estimate. Your brief is saved."}
          </p>
        ) : needsRecovery ? (
          <div className="border border-amber-300/40 bg-black/5 px-4 py-3 text-sm text-steel">
            <p>{observationExpired ? "Taking longer than expected. Your brief is saved; completion is not confirmed." : "Generation stopped. Your brief is saved."}</p>
            <button type="button" className="mt-2 underline" onClick={() => {
              setRecoveryRequested(true);
              goToStage(hasSnapshot ? "scenarios" : "scope");
            }}>
              {hasSnapshot ? "Review scope and estimate" : "Retry scope generation"}
            </button>
          </div>
        ) : initial.primaryEstimateId ? (
          <Link href={`/app/estimates/${initial.primaryEstimateId}`} className="inline-block border border-card-border bg-card px-4 py-3 text-sm text-steel underline">
            Open saved estimate
          </Link>
        ) : null}
      </div>
      <header className="border border-card-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-5xl p-4">
            <p className="text-[10px] uppercase tracking-widest text-muted">
              Bids / {initial.bridge.stageLabel}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="text-2xl uppercase tracking-widest text-steel">
                {initial.title}
              </h1>
              <span
                className={`border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest ${
                  promoted
                    ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700"
                    : brokenPromotion
                      ? "border-red-400/30 bg-black/5 text-red-700"
                      : "border-steel/25 bg-steel/10 text-steel"
                }`}
              >
                {brokenPromotion ? "Project link broken" : initial.bridge.stageLabel}
              </span>
              {promoted && initial.bridge.productionStateLabel && (
                <span className="border border-amber-300/30 bg-black/5 px-2 py-0.5 text-[9px] uppercase tracking-widest text-amber-700">
                  {initial.bridge.productionStateLabel} on production side
                </span>
              )}
            </div>
            <p className="mt-3 max-w-4xl text-sm leading-relaxed text-chrome">
              {buildWorkspaceDna(initial)}
            </p>
            {initial.contact && (
              <p className="mt-2 text-xs text-muted">
                {initial.contact.name}
                {initial.contact.company ? ` / ${initial.contact.company}` : ""}
              </p>
            )}
            {initial.integrity.flags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {initial.integrity.flags.map((f) => (
                  <FlagPill key={f.code} flag={f} />
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 p-4">
            {closed && (
              <p className="text-xs text-muted">
                Read only while the project is closed.
              </p>
            )}
            {initial.packet && !closed && (
              <AiActionButton
                variant="secondary"
                kind="correct"
                idleLabel="Correct AI read"
                busyLabel="Correct AI read"
                onClick={() => {
                  setTab("scope");
                  setCorrectionPanelOpen(true);
                }}
              />
            )}
            {initial.packet && <BriefShareButton briefId={initial.id} projectClosed={closed} />}
            {promoted && initial.project && !initial.bridge.productionDeleted && (
              <Link
                href={
                  closed
                    ? projectBookHref(initial.project.id)
                    : projectCommandHref(initial.project.id)
                }
                className="bg-steel px-4 py-2 text-[10px] uppercase tracking-widest text-black"
              >
                Open project
              </Link>
            )}
            {brokenPromotion && initial.packet && (
              <CreateProjectFromBrief
                briefId={initial.id}
                label="Repair project link"
                busyLabel="Repairing link..."
              />
            )}
            {promoted && initial.bridge.productionDeleted && initial.packet && (
              <CreateProjectFromBrief
                briefId={initial.id}
                label="Repair project link"
                busyLabel="Repairing link..."
              />
            )}
            {!promoted && !brokenPromotion && initial.packet && initial.status === "ready" && (
              <CreateProjectFromBrief briefId={initial.id} />
            )}
          </div>
        </div>

        <div className="border-t border-card-border p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-[10px] uppercase tracking-widest text-steel">
              Readiness
            </p>
            <p className="text-xs text-muted">{nextProducerMove(initial)}</p>
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {readiness.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => goToStage(item.key)}
                  className="flex w-full items-start gap-3 border border-card-border px-3 py-2.5 text-left transition-colors hover:border-steel"
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 text-sm leading-none ${
                      item.state === "done"
                        ? "text-emerald-700"
                        : item.state === "attention"
                          ? "text-amber-700"
                          : "text-muted"
                    }`}
                  >
                    {item.state === "done"
                      ? "✓"
                      : item.state === "attention"
                        ? "!"
                        : "○"}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest text-steel">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {item.sub}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </header>

      {promoted && initial.project && (
        <div className="border border-emerald-300/25 bg-emerald-500/[0.07] p-3">
          <p className="text-[10px] uppercase tracking-widest text-emerald-700">
            Linked production project
          </p>
          <p className="mt-1 text-sm text-chrome">
            {initial.project.title}
            {initial.bridge.productionPhaseLabel
              ? ` · Phase: ${initial.bridge.productionPhaseLabel}`
              : ""}
            {initial.bridge.productionStateLabel
              ? ` · ${initial.bridge.productionStateLabel} on the production side`
              : ""}
          </p>
        </div>
      )}

      {brokenPromotion && (
        <div className="flex flex-wrap items-start justify-between gap-4 border border-red-400/30 bg-red-500/[0.07] p-3">
          <div>
            <p className="mb-1 text-[10px] uppercase tracking-widest text-red-300">
              Project link broken
            </p>
            <p className="max-w-3xl text-xs text-chrome">
              This deal is marked as a project, but no production project is linked. The project it became no longer exists. Repair the link to create a fresh production project, or keep shaping the deal.
            </p>
          </div>
          {initial.packet && (
            <div className="shrink-0">
              <CreateProjectFromBrief
                briefId={initial.id}
                label="Repair project link"
                busyLabel="Repairing link..."
              />
            </div>
          )}
        </div>
      )}

      {scopeIsStale && (
        <div className="flex items-start justify-between gap-4 border border-amber-500/30 bg-card p-3">
          <div>
            <p className="mb-1 text-[10px] uppercase tracking-widest text-amber-300">
              Scope may need review
            </p>
            <p className="text-xs text-chrome">
              {initial.aiMeta.scope.staleReason ??
                "The brief changed after the current breakdown was locked."}{" "}
              Regenerate before pricing or sending.
            </p>
          </div>
          <AiActionButton
            variant="secondary"
            kind="nav"
            idleLabel="Go to scope"
            busyLabel="Go to scope"
            onClick={() => setTab("scope")}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-b border-card-border pb-2">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
          {OS_TABS.find((t) => t.key === tab)?.label} stage
        </p>
        <button
          type="button"
          onClick={() => setShowAllStages((v) => !v)}
          aria-expanded={showAllStages}
          className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel"
        >
          {showAllStages ? "Hide stages" : "Show all stages"}
        </button>
      </div>

      {showAllStages && (
        <nav className="overflow-x-auto border-b border-card-border">
          <div className="flex min-w-max gap-1">
            {OS_TABS.map((item) => {
            const active = item.key === tab;
            const readiness = tabReadiness[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                title={readiness.advisoryReason ?? undefined}
                className={`group relative -mb-px flex min-w-[138px] flex-col gap-1 border-b-2 px-4 py-3 text-left transition-colors ${
                  active
                    ? "border-steel text-steel"
                    : readiness.ready
                      ? "border-transparent text-muted hover:text-chrome"
                      : "border-transparent text-muted hover:text-muted"
                }`}
              >
                <span className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest">
                  {item.short}
                </span>
                <span className="font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest">
                  {item.label}
                </span>
                <span className="text-[10px] normal-case tracking-normal text-muted/75">
                  {stageState(item.key, initial)}
                </span>
              </button>
            );
            })}
          </div>
        </nav>
      )}

      {tab === "intake" && (
        <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
          <section className="border border-card-border bg-card p-4">
            <div className="flex items-center gap-2">
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
                Brief check
              </p>
              <ProvenanceTag source="human" />
            </div>
            <div className="mt-4 space-y-4">
              <label className="block">
                <span className="text-[10px] uppercase tracking-widest text-muted">
                  Agency
                </span>
                <input aria-label="Leave blank for direct-to-brand"
                  type="text"
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  disabled={closed}
                  placeholder="Leave blank for direct-to-brand"
                  className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
                />
              </label>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] uppercase tracking-widest text-muted">
                    Target shoot start
                  </span>
                  <input
                    type="date"
                    value={targetStartDate}
                    onChange={(e) => setTargetStartDate(e.target.value)}
                    disabled={closed}
                    className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] uppercase tracking-widest text-muted">
                    Target shoot end
                  </span>
                  <input
                    type="date"
                    value={targetEndDate}
                    onChange={(e) => setTargetEndDate(e.target.value)}
                    disabled={closed}
                    className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
                  />
                </label>
              </div>
              {!closed && <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={saveBriefMeta}
                  disabled={saveStatus === "saving"}
                  className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black disabled:opacity-50"
                >
                  {saveStatus === "saving" ? "Saving..." : "Save intake"}
                </button>
                {saveStatus === "saved" && (
                  <span className="text-xs text-emerald-700">Saved</span>
                )}
                {saveStatus === "error" && saveError && (
                  <span className="text-xs text-red-300">{saveError}</span>
                )}
              </div>}
            </div>
          </section>

          <section className="border border-card-border bg-card p-4">
            <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
              Raw source
            </p>
            <p className="mt-2 text-sm text-muted">
              Kept as evidence, hidden by default after the Assistant Producer has a working read.
            </p>
            <details className="group mt-4 border border-card-border bg-black/20">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                <span>Open pasted brief</span>
                <span className="text-sm transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <pre className="max-h-[360px] overflow-y-auto whitespace-pre-wrap border-t border-card-border p-4 text-xs leading-relaxed text-chrome">
                {initial.rawText}
              </pre>
            </details>
          </section>

          {/* Intake owns "what we know vs. what's missing". The full Intake
              Review (completeness, missing-info categories, open questions,
              risk flags, checklist) is the expanded view, one click away. */}
          <section className="border border-card-border bg-card p-4 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
                  Brief review
                </p>
                <p className="mt-2 max-w-3xl text-sm text-chrome">
                  What we know versus what is still missing: completeness, the missing-info review, open questions, risk flags, and the brief checklist.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  {initial.intakeReview.completenessScore !== null && (
                    <span>
                      Completeness{" "}
                      <span
                        className={
                          initial.intakeReview.completenessScore >= 75
                            ? "text-emerald-700"
                            : initial.intakeReview.completenessScore >= 50
                              ? "text-amber-300"
                              : "text-red-300"
                        }
                      >
                        {initial.intakeReview.completenessScore}%
                      </span>
                    </span>
                  )}
                  <span>
                    {initial.intakeReview.checklistCount} checklist item
                    {initial.intakeReview.checklistCount === 1 ? "" : "s"}
                  </span>
                  <span>
                    {initial.intakeReview.needsAttentionCount} categor
                    {initial.intakeReview.needsAttentionCount === 1
                      ? "y needs"
                      : "ies need"}{" "}
                    attention
                  </span>
                </div>
              </div>
              <Link
                href={`/app/project-engine/briefs/${initial.id}/intake-review`}
                className="shrink-0 border border-card-border px-4 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel"
              >
                Open full Brief Review →
              </Link>
            </div>
          </section>

          {!hasSnapshot && !closed && (
            <section className="border border-steel/20 bg-card p-4 lg:col-span-2">
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
                Next move
              </p>
              <p className="mt-2 text-sm text-chrome">
                Generate the brief breakdown to turn this brief into production strategy.
              </p>
              <button
                type="button"
                onClick={() => setTab("scope")}
                className="mt-4 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
              >
                Shape scope
              </button>
            </section>
          )}
        </div>
      )}

      {tab === "scope" && (
        <div className="space-y-4">
          <DealReadout initial={initial} topRisks={topRisks} />
          {!closed && <section className="border border-card-border bg-card">
            <button
              type="button"
              onClick={() => setCorrectionPanelOpen((open) => !open)}
              className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
            >
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-[10px] uppercase tracking-widest text-steel">
                    Scope correction
                  </p>
                  <ProvenanceTag source="human" />
                </div>
                <p className="mt-1 text-xs text-muted">
                  {correctionSavedAt
                    ? `Saved ${new Date(correctionSavedAt).toLocaleString()}`
                    : "Optional note when the AI read is wrong"}
                </p>
              </div>
              <span className="text-sm text-muted">
                {correctionPanelOpen ? "-" : "+"}
              </span>
            </button>
            {correctionPanelOpen && (
              <div className="border-t border-card-border p-4">
                <p className="max-w-3xl text-sm text-chrome">
                  Say what the AI got wrong. This stays attached to the brief and guides the next regeneration.
                </p>
                <textarea aria-label="Example: This is not a simple short-form marketing video. The brief includes renderings, aerial photography, PDFs, testimonial audio, and a production package that changes scope."
                  value={correctionText}
                  onChange={(e) => {
                    setCorrectionText(e.target.value);
                    if (correctionStatus === "error") {
                      setCorrectionStatus("idle");
                      setCorrectionError(null);
                    }
                  }}
                  placeholder="Example: This is not a simple short-form marketing video. The brief includes renderings, aerial photography, PDFs, testimonial audio, and a production package that changes scope."
                  rows={4}
                  className="mt-3 w-full border border-card-border bg-black/30 px-3 py-2 text-sm leading-relaxed text-steel placeholder:text-muted"
                />
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <AiActionButton
                    variant="secondary"
                    kind="correct"
                    idleLabel="Save correction"
                    busyLabel="Saving..."
                    pending={correctionStatus === "saving"}
                    onClick={() => saveScopeCorrection()}
                  />
                  <AiActionButton
                    variant="primary"
                    kind="regenerate"
                    idleLabel="Save and revise scope"
                    busyLabel="Saving..."
                    pending={correctionStatus === "saving"}
                    onClick={() => saveScopeCorrection({ regenerate: true })}
                  />
                  {correctionStatus === "saved" && (
                    <span className="text-xs text-emerald-700">Correction saved</span>
                  )}
                  {correctionStatus === "error" && correctionError && (
                    <span className="text-xs text-red-300">{correctionError}</span>
                  )}
                </div>
              </div>
            )}
          </section>}
          {(!closed && !observing && (!needsRecovery || recoveryRequested)) && <ScopeEngineChat
            briefId={initial.id}
            briefStatus={initial.status}
            scopeRunResumable={recoveryRequested || initial.scopeRunResumable}
            hasSnapshot={hasSnapshot}
            correctionNotes={correctionText.trim() || initial.scopeCorrectionNotes}
            regenerateSignal={regenerateSignal}
            onPacketCommitted={() => {
              setHasSnapshot(true);
              router.refresh();
            }}
          />}
          {initial.packet && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 border border-card-border bg-card px-4 py-2">
                <ReviewStatusBadge
                  status={initial.aiMeta.scope.isStale ? "needs_review" : "ready"}
                />
                <AiFreshness
                  aiRanAt={initial.aiMeta.scope.aiRanAt}
                  isStale={initial.aiMeta.scope.isStale}
                  staleReason={initial.aiMeta.scope.staleReason}
                  compact
                />
              </div>
              <ScopePacketView
                packet={initial.packet}
                scenarioActions={scopeScenarioActions}
              />
              <div role="status" aria-live="polite">
                {scopeEstimatePendingId && (
                  <p className="text-xs text-muted">
                    Generating estimate line items. This usually takes 30 to 90 seconds.
                  </p>
                )}
                {scopeEstimateError && (
                  <p className="text-xs text-red-400">{scopeEstimateError}</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "scenarios" && (
        <div className="space-y-4">
          {initial.bidScenarios.length === 0 ? (
            <div className="border border-card-border bg-card p-6">
              <p className="text-sm text-chrome">
                {hasSnapshot
                  ? "No bid scenarios yet. Regenerate the breakdown to refresh Lean, Base, and Elevated options."
                  : "No bid scenarios yet. Shape scope first."}
              </p>
              {closed ? null : hasSnapshot ? (
                // The scope chat only auto-fires on a brief with no snapshot,
                // so a saved packet with no scenarios left the producer with
                // nothing to press. This is the same regenerate a correction
                // triggers, without requiring a correction note.
                <button
                  type="button"
                  onClick={() => {
                    setTab("scope");
                    setRegenerateSignal((value) => value + 1);
                  }}
                  className="mt-3 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
                >
                  Regenerate breakdown
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab("scope")}
                  className="mt-3 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
                >
                  Go to scope
                </button>
              )}
            </div>
          ) : (
            <BidScenarioEstimates
              briefId={initial.id}
              scenarios={initial.bidScenarios}
              meta={initial.aiMeta.scenarios}
              readOnly={closed}
            />
          )}
        </div>
      )}

      {tab === "estimate" && (
        <div className="space-y-4">
          {initial.primaryEstimateId ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 border border-card-border bg-card px-4 py-2">
                <ReviewStatusBadge
                  status={initial.aiMeta.estimate.isStale ? "needs_review" : "ready"}
                />
                <AiFreshness
                  aiRanAt={initial.aiMeta.estimate.aiRanAt}
                  isStale={initial.aiMeta.estimate.isStale}
                  staleReason={initial.aiMeta.estimate.staleReason}
                  compact
                />
              </div>
              {/* Compact estimate readout. The full editor is its own
                  (dark) surface; the review desk confirms the money and opens
                  it, rather than embedding the whole builder on paper. */}
              <section className="border border-card-border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-widest text-muted">
                      Saved estimate
                    </p>
                    <p
                      className={`mt-1 text-2xl ${initial.integrity.headlineIsExpired ? "text-red-700 line-through" : "text-steel"}`}
                    >
                      {moneyCents(headlineTotalCents)}
                    </p>
                    {initial.integrity.headlineEstimateNumber && (
                      <p className="mt-1 text-xs text-muted">
                        {initial.integrity.headlineEstimateNumber}
                        {recommendedScenario?.title
                          ? ` · ${recommendedScenario.title}`
                          : ""}
                      </p>
                    )}
                    {initial.integrity.headlineIsExpired && (
                      <p className="mt-1 text-[10px] uppercase tracking-widest text-red-700">
                        Expired, re-quote before sending
                      </p>
                    )}
                    {initial.integrity.headlineIsDeclined && (
                      <p className="mt-1 text-[10px] uppercase tracking-widest text-red-700">
                        Client declined this estimate
                      </p>
                    )}
                  </div>
                  <Link
                    href={`/app/estimates/${initial.primaryEstimateId}`}
                    className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
                  >
                    Open estimate
                  </Link>
                </div>
              </section>
            </div>
          ) : (
            <div className="border border-card-border bg-card p-6">
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                No estimate yet
              </p>
              <p className="mt-2 text-sm text-chrome">
                {hasSnapshot
                  ? "Generate a bid scenario estimate before opening estimate intelligence."
                  : "Commit a breakdown first, then generate bid scenarios."}
              </p>
              <button
                type="button"
                onClick={() => setTab(hasSnapshot ? "scenarios" : "scope")}
                className="mt-3 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
              >
                {hasSnapshot ? "Go to options" : "Go to scope"}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "proposal" && (
        <ProposalStage
          initial={initial}
          onEstimate={() => setTab("estimate")}
          onScope={() => setTab("scope")}
        />
      )}

      {tab === "mobilization" && (
        <MobilizationStage initial={initial} onEstimate={() => setTab("estimate")} />
      )}
    </div>
  );
}

// Collapsible "Deal readout": the risk/assumption summary that used to be the
// standalone "Deal Intelligence" stage, now folded into Scope (Prompt 3). Scope
// owns strategy/risk; this is its at-a-glance header.
function DealReadout({
  initial,
  topRisks,
}: {
  initial: WorkspaceInitial;
  topRisks: ScopePacketToolInput["risks"];
}) {
  const readyForEstimate = initial.bidScenarios.some((scenario) => scenario.estimateId);
  const riskCount = initial.packet?.risks.length ?? 0;
  const assumptionCount = initial.packet?.assumptions.length ?? 0;

  return (
    <details className="group border border-card-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-white/[0.03]">
        <span>
          <span className="block font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
            Notes
          </span>
          <span className="mt-1 block text-xs text-muted">
            {assumptionCount} assumption{assumptionCount === 1 ? "" : "s"} / {riskCount} risk{riskCount === 1 ? "" : "s"}
          </span>
        </span>
        <span className="shrink-0 text-sm text-muted transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <div className="grid gap-4 border-t border-card-border p-4 md:grid-cols-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">
              What it is
            </p>
            <p className="mt-2 text-sm leading-relaxed text-chrome">
              {buildWorkspaceDna(initial)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">
              Estimate readiness
            </p>
            <p className="mt-2 text-sm text-chrome">
              {readyForEstimate
                ? "Estimate exists"
                : initial.hasSnapshot
                  ? "Ready for options"
                  : "Scope can make this more useful"}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted">
              Priorities
            </p>
            <p className="mt-2 text-sm text-chrome">
              {riskCount === 0
                ? "No risks surfaced yet."
                : `${riskCount} risk${riskCount === 1 ? "" : "s"} available when useful.`}
            </p>
          </div>
        </div>

        <div className="grid gap-3 px-4 pb-4 md:grid-cols-3">
          {topRisks.map((risk, index) => (
            <div
              key={`${risk.text}-${index}`}
              className={`border p-4 ${riskTone(risk.severity)}`}
            >
              <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest">
                {risk.severity} / #{index + 1}
              </p>
              <p className="mt-2 text-sm leading-relaxed">{risk.text}</p>
              {risk.mitigation && (
                <p className="mt-2 text-xs opacity-80">{risk.mitigation}</p>
              )}
            </div>
          ))}
        </div>
      </details>
  );
}

function ProposalStage({
  initial,
  onEstimate,
  onScope,
}: {
  initial: WorkspaceInitial;
  onEstimate: () => void;
  onScope: () => void;
}) {
  const ready = Boolean(initial.primaryEstimateId);

  return (
    <section className="border border-card-border bg-card p-5">
      <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
        Production bid presentation
      </p>
      <p className="mt-3 max-w-3xl text-xl leading-snug text-white">
        {ready
          ? "Package the estimate as a production story: approach, cost drivers, creative ambition, and operating rationale."
          : "The proposal layer unlocks after an estimate exists."}
      </p>
      <div className="mt-6 grid gap-3 md:grid-cols-3">
        {[
          ["Approach", initial.packet?.projectType || "Needs scope"],
          ["Budget rationale", ready ? "Estimate ready" : "Needs estimate"],
          ["Client posture", initial.contact?.company || initial.contact?.name || "Unassigned"],
        ].map(([label, value]) => (
          <div key={label} className="border-l border-steel/20 pl-3">
            <p className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted">
              {label}
            </p>
            <p className="mt-1 text-sm text-steel">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {ready && initial.primaryEstimateId ? (
          <Link
            href={`/app/estimates/${initial.primaryEstimateId}`}
            className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
          >
            Open estimate readout
          </Link>
        ) : (
          <button
            type="button"
            onClick={initial.hasSnapshot ? onEstimate : onScope}
            className="bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
          >
            {initial.hasSnapshot ? "Build estimate" : "Shape scope"}
          </button>
        )}
      </div>
    </section>
  );
}

function MobilizationStage({
  initial,
  onEstimate,
}: {
  initial: WorkspaceInitial;
  onEstimate: () => void;
}) {
  if (initial.bridge.isPromoted && initial.project) {
    return (
      <section className="border border-emerald-600/30 bg-emerald-500/10 p-5">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-emerald-700">
          Became a project
        </p>
        <p className="mt-3 max-w-3xl text-xl leading-snug text-white">
          Awarded and kicking off. Move from bid architecture into staffing, vendor kickoff, schedule, budget activation, and risk closure.
        </p>
        <p className="mt-3 text-sm text-emerald-700/80">
          Linked project: {initial.project.title}
          {initial.bridge.productionPhaseLabel
            ? ` · current phase ${initial.bridge.productionPhaseLabel}`
            : ""}
          {initial.bridge.productionStateLabel
            ? ` · ${initial.bridge.productionStateLabel} on the production side`
            : ""}
        </p>
        {initial.bridge.productionDeleted ? (
          <div className="mt-6 space-y-3">
            <p className="text-sm text-amber-200">
              The production project was deleted on the production side, so it can no longer be opened from here.
            </p>
            {initial.packet && (
              <CreateProjectFromBrief
                briefId={initial.id}
                label="Repair project link"
                busyLabel="Repairing link..."
              />
            )}
          </div>
        ) : (
          <Link
            href={
              initial.bridge.productionClosed
                ? projectBookHref(initial.project.id)
                : projectCommandHref(initial.project.id)
            }
            className="mt-6 inline-block bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
          >
            Open project
          </Link>
        )}
      </section>
    );
  }

  if (initial.bridge.isBrokenPromotion) {
    return (
      <section className="border border-red-400/40 bg-black/5 p-5">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-red-700">
          Project link broken
        </p>
        <p className="mt-3 max-w-3xl text-xl leading-snug text-white">
          This deal is marked as a project, but its production project no longer exists. Repair the link to create a fresh production project and restore the handoff.
        </p>
        {initial.packet && (
          <div className="mt-6">
            <CreateProjectFromBrief
              briefId={initial.id}
              label="Repair project link"
              busyLabel="Repairing link..."
            />
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="border border-card-border bg-card p-5">
      <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel">
        Award and kickoff
      </p>
      <p className="mt-3 max-w-3xl text-xl leading-snug text-white">
        Once accepted, this deal should stop feeling estimate-centric and become a production launch plan.
      </p>
      <div className="mt-6 grid gap-3 md:grid-cols-4">
        {["Staffing kickoff", "Vendor kickoff", "Budget activation", "Risk closure"].map(
          (item) => (
            <div key={item} className="border border-card-border bg-black/20 p-3">
              <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                {item}
              </p>
            </div>
          ),
        )}
      </div>
      <button
        type="button"
        onClick={onEstimate}
        className="mt-6 bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black"
      >
        Review estimate
      </button>
    </section>
  );
}
