"use client";

/**
 * In-session response surface for the project-header Assistant Producer
 * prompt. Closes the loop opened by ProjectAssistantPromptBar: after
 * the producer submits, the AP's text reply, tool-call count, and any
 * pending approval cards render here so the producer can see what the
 * assistant did without scrolling for a panel or opening a tab.
 *
 * The strip is mounted by the prompt bar only while there's something
 * to show (in-flight turn, recent assistant message, or pending
 * proposals AND not dismissed). Producer can dismiss with the × button;
 * a new turn auto-reopens via the prompt bar resetting `dismissed`.
 */

import type { UIMessage } from "ai";
import { useState } from "react";
import ApprovalCard from "@/components/admin/assistant-chat/ApprovalCard";
import { extractAssistantSummary } from "@/components/admin/assistant-chat/proposal";

interface AssistantResponseStripProps {
  projectId: string;
  messages: UIMessage[];
  isBusy: boolean;
  hasError?: boolean;
  onDismiss: () => void;
  onProposalDecided: (
    toolName: string,
    decision: "approved" | "denied",
    result?: unknown,
  ) => void;
}

export default function AssistantResponseStrip({
  projectId,
  messages,
  isBusy,
  hasError = false,
  onDismiss,
  onProposalDecided,
}: AssistantResponseStripProps) {
  const [expanded, setExpanded] = useState(true);
  const latestUserIndex = messages.findLastIndex((message) => message.role === "user");
  const lastAssistant = messages.slice(latestUserIndex + 1).findLast((message) => message.role === "assistant");
  const summary = extractAssistantSummary(lastAssistant);
  const statusLabel = hasError
    ? "Response interrupted"
    : isBusy
      ? "Working..."
      : summary.pendingApprovals.length > 0
        ? "Needs your approval"
        : "Response finished";

  return (
    <div
      role="region"
      aria-label="Assistant Producer response"
      className="mt-2 border border-card-border bg-[#060606] px-3 py-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" aria-live="polite" className="text-[12px] text-steel">
              {statusLabel}
            </p>
            {summary.toolCallCount > 0 && (
              <p className="text-[11px] text-muted">
                {summary.toolCallCount} tool {summary.toolCallCount === 1 ? "call" : "calls"}
              </p>
            )}
            {summary.text && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
                className="text-[11px] text-steel underline underline-offset-4 hover:text-white"
              >
                {expanded ? "Collapse response" : "Expand response"}
              </button>
            )}
          </div>
          <div
            role="region"
            aria-label="Response content"
            aria-busy={isBusy}
            tabIndex={expanded ? 0 : undefined}
            className={expanded ? "max-h-[40dvh] overflow-y-auto overscroll-contain pr-2" : "line-clamp-3"}
          >
            {summary.text ? (
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-chrome">
                {summary.text}
              </p>
            ) : !isBusy && !hasError && summary.pendingApprovals.length === 0 ? (
              <p className="text-[13px] text-chrome">No answer was returned. Try asking again.</p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss response"
          title="Dismiss"
          className="shrink-0 px-1 text-muted transition-colors hover:text-chrome"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3 w-3"
            aria-hidden
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {summary.pendingApprovals.length > 0 && (
        <div className="mt-2 space-y-2">
          {summary.pendingApprovals.map((p) => (
            <ApprovalCard
              key={p.toolCallId}
              projectId={projectId}
              toolCallId={p.toolCallId}
              toolName={p.toolName}
              proposal={p.proposal}
              onDecided={onProposalDecided}
            />
          ))}
        </div>
      )}
    </div>
  );
}
