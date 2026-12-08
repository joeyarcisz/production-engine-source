"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { OverageLadderStep } from "@prisma/client";
import { nextLadderStep } from "@/lib/overage-ladder";
import OverageLadderChip from "./OverageLadderChip";

interface TransitionRecord {
  id: string;
  fromStep: OverageLadderStep | null;
  toStep: OverageLadderStep;
  note: string | null;
  createdAt: Date | string;
  transitionedByUser: { id: string; name?: string | null } | null;
}

interface ChangeOrder {
  id: string;
  title?: string | null;
}

interface AdminUser {
  id: string;
  name?: string | null;
}

interface OverageRequest {
  id: string;
  projectId: string;
  currentStep: OverageLadderStep;
  amount: number;
  currency: string;
  label: string;
  description: string;
  resolvedAt: Date | string | null;
  resolution: string | null;
  resolvedByUser: AdminUser | null;
  openedByUser: AdminUser | null;
  changeOrder: ChangeOrder | null;
  transitions: TransitionRecord[];
}

interface Props {
  overage: OverageRequest;
  onActed?: () => void;
}

type AdvanceStatus = "idle" | "sending" | "error";
type ResolveStatus = "idle" | "open" | "sending" | "error";

const STEP_LABELS: Record<OverageLadderStep, string> = {
  early_warning: "Early Warning",
  overage_approval_request: "Approval Request",
  change_order: "Change Order",
  overrun_notice: "Overrun Notice",
  wrap_variance_summary: "Wrap Variance",
  producer_review: "Producer Review",
  client_notice: "Client Notice",
  client_approval: "Client Approval",
  approved: "Approved",
  rejected: "Rejected",
};

function fmt(n: number): string {
  return "$" + n.toLocaleString();
}

function formatDate(d: Date | string): string {
  return new Date(d).toLocaleDateString();
}

export default function OverageRequestCard({ overage, onActed }: Props) {
  const router = useRouter();
  const [advanceStatus, setAdvanceStatus] = useState<AdvanceStatus>("idle");
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  const [resolveStatus, setResolveStatus] = useState<ResolveStatus>("idle");
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolutionText, setResolutionText] = useState("");
  const [resolveChangeOrderId, setResolveChangeOrderId] = useState("");

  const next = nextLadderStep(overage.currentStep);
  const isResolved = overage.resolvedAt !== null;

  async function handleAdvance() {
    if (!next) return;
    setAdvanceError(null);
    setAdvanceStatus("sending");

    const res = await fetch(`/api/finance/overage-requests/${overage.id}/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toStep: next }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setAdvanceError(data.error ?? "Failed to advance overage request.");
      setAdvanceStatus("error");
      return;
    }

    setAdvanceStatus("idle");
    if (onActed) onActed();
    else router.refresh();
  }

  async function handleResolve(e: React.FormEvent) {
    e.preventDefault();
    setResolveError(null);
    setResolveStatus("sending");

    const body: Record<string, unknown> = {
      resolution: resolutionText.trim(),
    };
    if (resolveChangeOrderId.trim()) {
      body.changeOrderId = resolveChangeOrderId.trim();
    }

    const res = await fetch(`/api/finance/overage-requests/${overage.id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setResolveError(data.error ?? "Failed to resolve overage request.");
      setResolveStatus("error");
      return;
    }

    setResolveStatus("idle");
    router.refresh();
  }

  return (
    <div className="border border-card-border rounded-md p-4 bg-card flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-[family-name:var(--font-heading)] text-steel">
            {overage.label}
          </p>
          <p className="text-xs text-muted mt-0.5">{overage.description}</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <p className="text-lg font-[family-name:var(--font-heading)] text-steel">
            {fmt(overage.amount)}
          </p>
          <OverageLadderChip step={overage.currentStep} />
        </div>
      </div>

      {/* Opened by */}
      {overage.openedByUser && (
        <p className="text-[10px] text-muted uppercase tracking-widest">
          Opened by {overage.openedByUser.name ?? "unknown"}
        </p>
      )}

      {/* Transition history */}
      {overage.transitions.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted mb-2">History</p>
          <ul className="flex flex-col gap-1.5">
            {overage.transitions.map((t) => (
              <li key={t.id} className="text-xs text-chrome flex items-start gap-2">
                <span className="text-muted whitespace-nowrap">{formatDate(t.createdAt)}</span>
                <span>
                  {t.fromStep ? STEP_LABELS[t.fromStep] : "Created"} &#8594;{" "}
                  {STEP_LABELS[t.toStep]}
                  {t.note ? `: ${t.note}` : ""}
                  {t.transitionedByUser?.name
                    ? ` (${t.transitionedByUser.name})`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Resolved state */}
      {isResolved && (
        <div className="border-t border-card-border/50 pt-3">
          <p className="text-[10px] uppercase tracking-widest text-muted">Resolved</p>
          <p className="mt-1 text-xs text-steel">{overage.resolution ?? "No resolution note."}</p>
          {overage.resolvedByUser && (
            <p className="mt-0.5 text-[10px] text-muted">
              By {overage.resolvedByUser.name ?? "unknown"} on{" "}
              {formatDate(overage.resolvedAt!)}
            </p>
          )}
          {overage.changeOrder && (
            <p className="mt-0.5 text-[10px] text-muted">
              Change order: {overage.changeOrder.title ?? overage.changeOrder.id}
            </p>
          )}
        </div>
      )}

      {/* Actions (unresolved) */}
      {!isResolved && (
        <div className="flex flex-col gap-3 border-t border-card-border/50 pt-3">
          {/* Advance */}
          {next && (
            <div>
              <button
                type="button"
                onClick={handleAdvance}
                disabled={advanceStatus === "sending"}
                className="px-3 py-1.5 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
              >
                {advanceStatus === "sending"
                  ? "Advancing..."
                  : `Advance to ${STEP_LABELS[next]}`}
              </button>
              {advanceError && (
                <p className="mt-1 text-xs text-red-400">{advanceError}</p>
              )}
            </div>
          )}

          {/* Resolve */}
          {resolveStatus === "idle" || resolveStatus === "error" ? (
            <button
              type="button"
              onClick={() => setResolveStatus("open")}
              className="self-start px-3 py-1.5 border border-card-border rounded text-xs text-chrome hover:text-steel uppercase tracking-widest"
            >
              Resolve
            </button>
          ) : null}

          {(resolveStatus === "open" || resolveStatus === "sending") && (
            <form onSubmit={handleResolve} className="flex flex-col gap-3">
              <div>
                <label htmlFor="overage-request-card-resolution-note" className="block text-[10px] uppercase tracking-widest text-muted">
                  Resolution note
                </label>
                <textarea id="overage-request-card-resolution-note"
                  value={resolutionText}
                  onChange={(e) => setResolutionText(e.target.value)}
                  rows={2}
                  className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                  placeholder="Describe how this was resolved"
                />
              </div>
              <div>
                <label htmlFor="overage-request-card-change-order-id-optional" className="block text-[10px] uppercase tracking-widest text-muted">
                  Change order ID (optional)
                </label>
                <input id="overage-request-card-change-order-id-optional"
                  type="text"
                  value={resolveChangeOrderId}
                  onChange={(e) => setResolveChangeOrderId(e.target.value)}
                  className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                  placeholder="Link to a change order if applicable"
                />
              </div>
              {resolveError && <p className="text-xs text-red-400">{resolveError}</p>}
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={resolveStatus === "sending"}
                  className="px-3 py-1.5 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
                >
                  {resolveStatus === "sending" ? "Resolving..." : "Confirm resolve"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResolveStatus("idle");
                    setResolveError(null);
                  }}
                  className="px-3 py-1.5 border border-card-border rounded text-xs text-chrome hover:text-steel uppercase tracking-widest"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
