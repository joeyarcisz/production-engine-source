"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import InlineStageDropdown from "./InlineStageDropdown";
import Toast from "./Toast";
import { EmptyState } from "@/components/app/EmptyState";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import {
  getOpportunityIntelligence,
  type OpportunitySignalTone,
} from "@/lib/opportunity-intelligence";
import { clientReplyLabel, hasUnreadClientReply } from "@/lib/estimate-status";
import { OPPORTUNITY_PRIORITY_LABELS } from "@/lib/crm-types";
import type { CRMOpportunity, CRMActivity } from "@/lib/crm-types";

interface OpportunityQuickPanelProps {
  opportunity: CRMOpportunity;
  onStageChange: (oppId: string, newStage: string) => void;
  onClose: () => void;
}

const PRIORITY_OPTIONS = ["high", "medium-high", "medium", "low"];

const PRIORITY_COLORS: Record<string, string> = {
  high: "border-red-500/40 text-red-400",
  "medium-high": "border-orange-500/40 text-orange-400",
  medium: "border-amber-500/40 text-amber-400",
  low: "border-muted/40 text-muted",
};

const ACTIVITY_COLORS: Record<string, string> = {
  note: "bg-blue-500",
  email_sent: "bg-purple-500",
  call: "bg-green-500",
  meeting: "bg-amber-500",
  stage_change: "bg-orange-500",
  created: "bg-emerald-500",
  updated: "bg-cyan-500",
};

const SIGNAL_CLASSES: Record<OpportunitySignalTone, string> = {
  strong: "border-green-500/35 text-green-300 bg-green-500/5",
  steady: "border-steel/30 text-steel bg-white/[0.02]",
  watch: "border-amber-400/35 text-amber-200 bg-amber-400/5",
  weak: "border-red-400/35 text-red-300 bg-red-400/5",
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatValue(low: number | null, high: number | null): string {
  if (!low && !high) return "";
  const fmt = (n: number) =>
    n >= 1000 ? `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K` : `$${n}`;
  if (low && high) return `${fmt(low)} - ${fmt(high)}`;
  return fmt(low || high!);
}

export default function OpportunityQuickPanel({
  opportunity,
  onStageChange,
  onClose,
}: OpportunityQuickPanelProps) {
  const [nextAction, setNextAction] = useState(opportunity.nextAction || "");
  const [priority, setPriority] = useState(opportunity.priority || "");
  const [activities, setActivities] = useState<CRMActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [activityType, setActivityType] = useState("note");
  const [activityDesc, setActivityDesc] = useState("");
  const [logging, setLogging] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [stage, setStage] = useState(opportunity.stage);
  const priorityRef = useRef<HTMLDivElement>(null);
  const intelligence = getOpportunityIntelligence(opportunity);

  // A failed load left activities empty and rendered "No history logged
  // yet.", which is what a brand-new opportunity shows. The 500 branch
  // was quieter still: it never reached the catch at all.
  const fetchActivities = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/people/activities?opportunityId=${opportunity.id}&limit=5`,
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Recent history could not be loaded."),
        );
      }
      setActivities(await res.json());
    } catch (error) {
      setLoadError(loadFailureMessage(error, "recent history"));
    } finally {
      setLoading(false);
    }
  }, [opportunity.id]);

  useEffect(() => {
    // The loader owns its own loading and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void fetchActivities();
  }, [fetchActivities]);

  // Click-outside handler for priority dropdown
  useEffect(() => {
    if (!priorityOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        priorityRef.current &&
        !priorityRef.current.contains(e.target as Node)
      ) {
        setPriorityOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [priorityOpen]);

  async function saveNextAction() {
    try {
      const res = await fetch(`/api/people/opportunities/${opportunity.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nextAction }),
      });
      if (res.ok) {
        setToastMessage("Saved");
      } else {
        setToastMessage("The next move could not be saved. Try again.");
      }
    } catch {
      setToastMessage("The next move could not be saved. Try again.");
    }
  }

  async function savePriority(newPriority: string) {
    // The pill redraws before the PATCH lands, so a failure has to put the
    // previous value back as well as speak. Leaving the new pill up was the
    // worst case in this file: the panel showed a priority the server never
    // took, and the toast alone reads as a mis-click.
    const previousPriority = priority;
    setPriority(newPriority);
    setPriorityOpen(false);
    try {
      const res = await fetch(`/api/people/opportunities/${opportunity.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priority: newPriority }),
      });
      if (res.ok) {
        setToastMessage("Priority updated");
      } else {
        setPriority(previousPriority);
        setToastMessage("The priority could not be saved. Try again.");
      }
    } catch {
      setPriority(previousPriority);
      setToastMessage("The priority could not be saved. Try again.");
    }
  }

  async function logActivity() {
    if (!activityDesc.trim()) return;
    setLogging(true);
    try {
      const res = await fetch("/api/people/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: activityType,
          description: activityDesc.trim(),
          opportunityId: opportunity.id,
          contactId: opportunity.contactId || undefined,
        }),
      });
      if (res.ok) {
        setActivityDesc("");
        setToastMessage("Activity logged");
        void fetchActivities();
      } else {
        setToastMessage("The activity could not be logged. Try again.");
      }
    } catch {
      setToastMessage("The activity could not be logged. Try again.");
    } finally {
      setLogging(false);
    }
  }

  function handleStageChange(newStage: string) {
    setStage(newStage);
    onStageChange(opportunity.id, newStage);
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-start justify-between p-5 border-b border-card-border">
        <div>
          <p className="mb-2 text-[10px] uppercase tracking-[0.2em] text-muted font-[family-name:var(--font-heading)]">
            Overview
          </p>
          <h2 className="text-lg text-white font-[family-name:var(--font-heading)] tracking-wider">
            {opportunity.title}
          </h2>
          {opportunity.company && (
            <p className="text-muted text-sm mt-0.5">{opportunity.company}</p>
          )}
        </div>
        <button
          onClick={onClose}
          aria-label="Close deal panel"
          className="text-muted hover:text-white text-xl leading-none p-1"
        >
          &times;
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Stage + Attention row */}
        <div className="flex gap-6">
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted block mb-1.5">
              Stage
            </label>
            <InlineStageDropdown
              stage={stage}
              type="opportunity"
              entityId={opportunity.id}
              onUpdated={handleStageChange}
            />
          </div>
          <div className="relative" ref={priorityRef}>
            <label className="text-[10px] uppercase tracking-widest text-muted block mb-1.5">
              Priority
            </label>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setPriorityOpen(!priorityOpen);
              }}
              className="cursor-pointer"
            >
              <span
                className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm ${
                  PRIORITY_COLORS[priority] || "border-card-border text-muted"
                }`}
              >
                {priority ? OPPORTUNITY_PRIORITY_LABELS[priority] ?? priority : "None"}
              </span>
            </button>
            {priorityOpen && (
              <div className="absolute top-full left-0 mt-1 z-50 min-w-[140px] bg-card border border-card-border rounded shadow-lg py-1">
                {PRIORITY_OPTIONS.map((p) => (
                  <button
                    key={p}
                    onClick={(e) => {
                      e.stopPropagation();
                      savePriority(p);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-sm hover:bg-[#1B1C1B] ${
                      p === priority ? "bg-[#1B1C1B]" : ""
                    }`}
                  >
                    <span
                      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm ${
                        PRIORITY_COLORS[p]
                      }`}
                    >
                      {OPPORTUNITY_PRIORITY_LABELS[p] ?? p}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Intelligence summary */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SignalPill
            label="Relationship"
            value={intelligence.relationshipMomentum.label}
            detail={intelligence.relationshipMomentum.detail}
            tone={intelligence.relationshipMomentum.tone}
          />
          <SignalPill
            label="Client engagement"
            value={intelligence.clientEngagement.label}
            detail={intelligence.clientEngagement.detail}
            tone={intelligence.clientEngagement.tone}
          />
          <SignalPill
            label="Fit"
            value={intelligence.operationalFit.label}
            detail={intelligence.operationalFit.detail}
            tone={intelligence.operationalFit.tone}
          />
          <SignalPill
            label="Worth it?"
            value={intelligence.strategicValue.label}
            detail={intelligence.strategicValue.detail}
            tone={intelligence.strategicValue.tone}
          />
        </div>

        <div>
          <label className="text-[10px] uppercase tracking-widest text-muted block mb-2">
            Job type
          </label>
          <div className="flex flex-wrap gap-1.5">
            {intelligence.projectDna.map((tag) => (
              <span
                key={tag}
                className="border border-card-border bg-white/[0.02] px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-chrome"
              >
                {tag}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Watch out: {intelligence.riskSignal}
          </p>
        </div>

        {/* Next Action */}
        <div>
          <label
            htmlFor="opportunity-quick-panel-strategic-next-move"
            className="text-[10px] uppercase tracking-widest text-muted block mb-1.5"
          >
            Next step
          </label>
          <textarea
            id="opportunity-quick-panel-strategic-next-move"
            value={nextAction}
            onChange={(e) => setNextAction(e.target.value)}
            onBlur={saveNextAction}
            rows={2}
            className="w-full bg-black/60 border border-card-border text-white text-sm rounded px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 resize-none"
            placeholder={intelligence.recommendedMove}
          />
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Recommendation: {intelligence.recommendedMove}
          </p>
        </div>

        {/* Value + relationship */}
        <div className="grid grid-cols-1 gap-4 border-y border-card-border py-4 sm:grid-cols-2">
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted block mb-1.5">
              Budget Range
            </label>
            <p className="text-sm text-steel">
              {formatValue(
                opportunity.estimatedValueLow,
                opportunity.estimatedValueHigh,
              )}
            </p>
          </div>
          {opportunity.contact && (
            <div>
              <label className="text-[10px] uppercase tracking-widest text-muted block mb-1.5">
                Relationship
              </label>
              <Link
                href={`/app/contacts/${opportunity.contactId}`}
                className="text-sm text-steel hover:text-white transition-colors"
              >
                {opportunity.contact.name}
              </Link>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {intelligence.relationshipStrength.detail}
              </p>
            </div>
          )}
        </div>

        {opportunity.estimates?.length || opportunity.briefs?.length ? (
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted block mb-2">
              Estimate steps
            </label>
            <div className="space-y-2">
              <div
                className={`border px-3 py-2 ${SIGNAL_CLASSES[intelligence.proposalStatus.tone]}`}
              >
                <p className="text-xs uppercase tracking-[0.16em]">
                  {intelligence.proposalStatus.label}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {intelligence.proposalStatus.detail}
                </p>
              </div>
              {opportunity.estimates?.slice(0, 2).map((estimate) => (
                <Link
                  key={estimate.id}
                  href={`/app/estimates/${estimate.id}`}
                  className="block border border-card-border px-3 py-2 text-xs text-chrome transition-colors hover:border-[#555] hover:text-white"
                >
                  {estimate.title} / {estimate.status}
                  {hasUnreadClientReply(estimate) && (
                    <span className="mt-1 block text-[10px] uppercase tracking-widest text-blue-400">
                      {clientReplyLabel(estimate.status)} · unread
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        {/* Log Activity */}
        <div className="border-t border-card-border pt-4">
          <label className="text-[10px] uppercase tracking-widest text-muted block mb-2">
            Add to History
          </label>
          <div className="flex gap-2 mb-2">
            <select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
              className="bg-black/60 border border-card-border text-white text-sm rounded px-2 py-1.5 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            >
              <option value="note">Note</option>
              <option value="call">Call</option>
              <option value="meeting">Meeting</option>
            </select>
            <input
              aria-label="Call, text, email, or anything they said about the bid..."
              value={activityDesc}
              onChange={(e) => setActivityDesc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") logActivity();
              }}
              placeholder="Call, text, email, or anything they said about the bid..."
              className="flex-1 bg-black/60 border border-card-border text-white text-sm rounded px-3 py-1.5 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            />
          </div>
          <button
            onClick={logActivity}
            disabled={logging || !activityDesc.trim()}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1 rounded hover:bg-white disabled:opacity-40 transition-colors"
          >
            {logging ? "Logging..." : "Log"}
          </button>
        </div>

        {/* Recent Activity */}
        <div className="border-t border-card-border pt-4">
          <label className="text-[10px] uppercase tracking-widest text-muted block mb-3">
            Recent History
          </label>
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-6 bg-black/30 rounded animate-pulse"
                />
              ))}
            </div>
          ) : loadError ? (
            <LoadFailureNotice
              compact
              what="recent history"
              detail={loadError}
              onRetry={() => void fetchActivities()}
            />
          ) : activities.length === 0 ? (
            <EmptyState
              title="No history logged yet."
              detail="This is the running record of contact on the deal: calls, meetings, notes, and emails sent from the opportunity. Log the first one with the field above. Without it, the momentum read on this panel has nothing to measure."
            />
          ) : (
            <div className="space-y-3">
              {activities.map((a) => (
                <div key={a.id} className="flex items-start gap-2">
                  <div
                    className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                      ACTIVITY_COLORS[a.type] || "bg-gray-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-steel truncate">
                      {a.description}
                    </p>
                    <p className="text-[10px] text-muted">
                      {timeAgo(a.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="p-5 border-t border-card-border">
        <Link
          href={`/app/pipeline/${opportunity.id}`}
          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors"
        >
          Open Full View &rarr;
        </Link>
      </div>

      {toastMessage && (
        <Toast message={toastMessage} onDone={() => setToastMessage(null)} />
      )}
    </div>
  );
}

function SignalPill({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone: OpportunitySignalTone;
}) {
  return (
    <div className={`border px-3 py-2 ${SIGNAL_CLASSES[tone]}`}>
      <p className="text-[9px] uppercase tracking-[0.18em] text-muted">
        {label}
      </p>
      <p className="mt-1 text-sm text-white">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>
    </div>
  );
}
