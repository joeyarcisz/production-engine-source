"use client";

/**
 * Producer-facing approval card for gated AP actions (commit_external
 * and destructive_or_sensitive per the autonomy contract).
 *
 * The Assistant Producer cannot fire gated tools directly. Its tool
 * execute() returns a `__requiresApproval` proposal; this card renders
 * it. When the producer clicks Run, the card POSTs to
 * `/api/production/projects/[id]/chat/proposals/[toolCallId]/approve`;
 * Skip POSTs to `/deny`. The server runs the executor under the
 * producer's session attribution, so the action is logged as theirs.
 *
 * Used by both AssistantChatPanel (in-thread) and AssistantResponseStrip
 * (project-header inline). Renderer must look identical in both contexts
 * so the producer sees consistent affordances regardless of surface.
 */

import { useState } from "react";
import type { GatedProposal, ProposalReasoning } from "./proposal";
import { reasoningHasContent } from "./proposal";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";

interface ApprovalCardProps {
  projectId: string;
  toolCallId: string;
  toolName: string;
  proposal: GatedProposal;
  onDecided: (
    toolName: string,
    decision: "approved" | "denied",
    result?: unknown,
  ) => void;
}

export default function ApprovalCard({
  projectId,
  toolCallId,
  toolName,
  proposal,
  onDecided,
}: ApprovalCardProps) {
  const persisted = proposal.decision;
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<{
    decision: "approved" | "denied";
    result?: unknown;
  } | null>(null);
  const [payloadOpen, setPayloadOpen] = useState(false);

  const decision = persisted ?? optimistic?.decision;
  const executionResult =
    proposal.executionResult ?? optimistic?.result ?? null;

  async function postDecision(kind: "approve" | "deny") {
    if (busy || decision) return;
    const fallback =
      kind === "approve"
        ? "The action could not be run. Try again."
        : "The action could not be skipped. Try again.";
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/chat/proposals/${toolCallId}/${kind}`,
        { method: "POST", credentials: "include" },
      );
      const body = (await res.json().catch(() => ({}))) as {
        error?: unknown;
        result?: unknown;
      };
      if (!res.ok) {
        // body.error is authored by our proposals route and safe to display.
        throw new ApiMessageError(
          typeof body.error === "string" && body.error.trim()
            ? body.error
            : fallback,
        );
      }
      const next: "approved" | "denied" =
        kind === "approve" ? "approved" : "denied";
      setOptimistic({ decision: next, result: body.result });
      onDecided(toolName, next, body.result);
    } catch (e) {
      setError(displayErrorMessage(e, fallback));
    } finally {
      setBusy(null);
    }
  }

  const baseClasses =
    "border rounded-sm bg-black/60 p-3 text-[11px] font-[family-name:var(--font-inter)] space-y-2";

  if (decision === "approved") {
    return (
      <div className={`${baseClasses} border-emerald-400/40`}>
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-emerald-400 font-[family-name:var(--font-heading)]">
          <span>{toolName}</span>
          <span>·</span>
          <span>Executed</span>
        </div>
        <p className="text-chrome">{proposal.summary}</p>
        {executionResult !== null && executionResult !== undefined && (
          <details>
            <summary className="text-muted cursor-pointer text-[10px] uppercase tracking-widest">
              Result
            </summary>
            <pre className="mt-1 text-[10px] font-mono whitespace-pre-wrap break-all bg-black/70 border border-card-border p-2 overflow-x-auto">
              {JSON.stringify(executionResult, null, 2)}
            </pre>
          </details>
        )}
      </div>
    );
  }

  if (decision === "denied") {
    return (
      <div className={`${baseClasses} border-muted/40`}>
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          <span>{toolName}</span>
          <span>·</span>
          <span>Skipped</span>
        </div>
        <p className="text-muted line-through">{proposal.summary}</p>
      </div>
    );
  }

  return (
    <div className={`${baseClasses} border-amber-400/40`}>
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-amber-400 font-[family-name:var(--font-heading)]">
        <span>{toolName}</span>
        <span>·</span>
        <span>Ready to run</span>
        <span className="text-muted">
          · {proposal.actionClass.replace(/_/g, " ")}
        </span>
      </div>
      <p className="text-steel">{proposal.summary}</p>
      {reasoningHasContent(proposal.reasoning) && (
        <ReasoningBlock reasoning={proposal.reasoning} />
      )}
      {proposal.proposedPayload !== undefined && (
        <button
          type="button"
          onClick={() => setPayloadOpen((v) => !v)}
          className="text-[10px] text-muted uppercase tracking-widest hover:text-chrome"
        >
          {payloadOpen ? "Hide payload" : "Show payload"}
        </button>
      )}
      {payloadOpen && proposal.proposedPayload !== undefined && (
        <pre className="text-[10px] font-mono whitespace-pre-wrap break-all bg-black/70 border border-card-border p-2 overflow-x-auto">
          {JSON.stringify(proposal.proposedPayload, null, 2)}
        </pre>
      )}
      {error && (
        <p className="text-red-400 text-[11px] border-l-2 border-red-400 pl-2">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => postDecision("approve")}
          disabled={busy !== null}
          className="bg-steel text-black px-3 py-1 text-[10px] uppercase tracking-widest font-bold hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {busy === "approve" ? "Running..." : "Run"}
        </button>
        <button
          type="button"
          onClick={() => postDecision("deny")}
          disabled={busy !== null}
          className="border border-card-border text-chrome px-3 py-1 text-[10px] uppercase tracking-widest font-bold hover:border-red-400 hover:text-red-400 disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {busy === "deny" ? "Skipping..." : "Skip"}
        </button>
      </div>
    </div>
  );
}

/**
 * Renders the autonomy-contract reasoning fields (whyNow / risk /
 * evidence / rollback / follow-up) inside the approval card. Visible by
 * default so the producer can read the rationale without expanding the
 * raw payload.
 */
function ReasoningBlock({ reasoning }: { reasoning: ProposalReasoning }) {
  const riskColor =
    reasoning.risk === "high"
      ? "text-red-400 border-red-400/40"
      : reasoning.risk === "medium"
        ? "text-amber-400 border-amber-400/40"
        : "text-emerald-400 border-emerald-400/40";

  return (
    <div className="border-l-2 border-card-border pl-3 space-y-1.5 text-[11px] text-chrome">
      {reasoning.whyNow && (
        <div>
          <span className="text-muted uppercase tracking-widest text-[9px] mr-2 font-[family-name:var(--font-heading)]">
            Why now
          </span>
          {reasoning.whyNow}
        </div>
      )}
      {reasoning.risk && (
        <div className="flex items-center gap-2">
          <span className="text-muted uppercase tracking-widest text-[9px] font-[family-name:var(--font-heading)]">
            Risk
          </span>
          <span
            className={`inline-block text-[9px] uppercase tracking-widest border px-1.5 py-0 font-[family-name:var(--font-heading)] ${riskColor}`}
          >
            {reasoning.risk}
          </span>
        </div>
      )}
      {reasoning.evidence && reasoning.evidence.length > 0 && (
        <div>
          <span className="text-muted uppercase tracking-widest text-[9px] mr-2 font-[family-name:var(--font-heading)]">
            Evidence
          </span>
          <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
            {reasoning.evidence.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {reasoning.affectedRecords && reasoning.affectedRecords.length > 0 && (
        <div>
          <span className="text-muted uppercase tracking-widest text-[9px] mr-2 font-[family-name:var(--font-heading)]">
            Affected
          </span>
          <span className="font-mono text-[10px]">
            {reasoning.affectedRecords.join(", ")}
          </span>
        </div>
      )}
      {reasoning.rollbackHint && (
        <div>
          <span className="text-muted uppercase tracking-widest text-[9px] mr-2 font-[family-name:var(--font-heading)]">
            Rollback
          </span>
          {reasoning.rollbackHint}
        </div>
      )}
      {reasoning.followUp && (
        <div>
          <span className="text-muted uppercase tracking-widest text-[9px] mr-2 font-[family-name:var(--font-heading)]">
            Follow-up
          </span>
          {reasoning.followUp}
        </div>
      )}
    </div>
  );
}
