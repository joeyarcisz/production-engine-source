"use client";

import { useCallback, useEffect, useState } from "react";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import type { CrossProjectTask } from "@/lib/production-types";
import type { SystemGap } from "@/lib/system-gaps";

export interface TasksTabProps {
  projectId: string;
}

// Gap titles carry ISO dates ("No call sheet for 2026-10-09"). A browser may
// break a line at a hyphen, which on a phone leaves "2026-10-" on one line and
// "09" on the next, so each date renders as one unbreakable run.
const ISO_DATE = /(\d{4}-\d{2}-\d{2})/;
function keepDatesWhole(text: string) {
  return text.split(ISO_DATE).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export default function TasksTab({ projectId }: TasksTabProps) {
  const [count, setCount] = useState<number | null>(null);
  const [gaps, setGaps] = useState<SystemGap[]>([]);
  const [loading, setLoading] = useState(true);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [gapError, setGapError] = useState<string | null>(null);

  // Both requests used to end in a catch that returned null or an empty array,
  // and a non-ok response never reached the catch at all. The tab then rendered
  // the same as a project with nothing outstanding: no count, no gaps, no
  // reason. The two loads are tracked apart so a failure on one does not hide
  // the other, and the "actions needed" total is withheld unless both landed,
  // because a partial total is a smaller number than the truth.
  const load = useCallback(async () => {
    setLoading(true);
    setTaskError(null);
    setGapError(null);

    const loadCriticalCount = async () => {
      const res = await fetch(
        `/api/production/tasks?scope=project&projectId=${projectId}&criticalOnly=true`,
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Critical tasks could not be loaded."),
        );
      }
      const tasks: CrossProjectTask[] = await res.json();
      return tasks.filter((t) => t.status !== "Done").length;
    };

    const loadGaps = async () => {
      const res = await fetch(
        `/api/production/projects/${projectId}/system-gaps`,
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Missing items could not be loaded."),
        );
      }
      const body: { gaps?: SystemGap[] } = await res.json();
      return body.gaps ?? [];
    };

    const [countResult, gapResult] = await Promise.allSettled([
      loadCriticalCount(),
      loadGaps(),
    ]);

    if (countResult.status === "fulfilled") {
      setCount(countResult.value);
    } else {
      setCount(null);
      setTaskError(loadFailureMessage(countResult.reason, "critical tasks"));
    }

    if (gapResult.status === "fulfilled") {
      setGaps(gapResult.value);
    } else {
      setGaps([]);
      setGapError(loadFailureMessage(gapResult.reason, "live system gaps"));
    }

    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    // The loader raises its own loading flag before it awaits, the same shape
    // the fixed talent call sheet client uses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const criticalSafe = count ?? 0;
  const liveCount = criticalSafe + gaps.length;
  const hasAnything = liveCount > 0;
  const loadFailed = Boolean(taskError || gapError);
  const failedWhat =
    taskError && gapError
      ? "outstanding actions"
      : taskError
        ? "critical tasks"
        : "live system gaps";

  return (
    // No side padding on phones: the project page already sets the 16px
    // gutter, and the cards here must line up with every other tab's cards.
    <div className="py-6 sm:px-6 space-y-6">
      {loading ? (
        <p className="text-muted text-sm text-center">
          Loading outstanding actions
        </p>
      ) : loadFailed ? (
        <LoadFailureNotice
          what={failedWhat}
          detail={taskError && gapError ? null : (taskError ?? gapError)}
          onRetry={() => void load()}
          className="max-w-md mx-auto"
        />
      ) : hasAnything ? (
        <div className="dashboard-card max-w-md mx-auto text-center">
          <div className="dashboard-card-body">
            <div className="text-3xl font-[family-name:var(--font-heading)]">
              {liveCount}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-muted">
              {liveCount === 1 ? "action needed" : "actions needed"}
            </div>
            {gaps.length > 0 && (
              <div className="text-[10px] uppercase tracking-widest text-muted mt-1">
                {criticalSafe} critical task{criticalSafe === 1 ? "" : "s"}
                {" · "}
                {gaps.length} live gap{gaps.length === 1 ? "" : "s"}
              </div>
            )}
          </div>
        </div>
      ) : count === 0 ? (
        <p className="text-muted text-sm text-center">
          No critical actions outstanding.
        </p>
      ) : null}

      {gaps.length > 0 && (
        <div className="dashboard-card max-w-2xl mx-auto">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Missing items
            </h2>
            <p className="ml-auto text-[10px] text-muted">
              auto-detected · not stored as tasks
            </p>
          </div>
          <div className="dashboard-card-body p-0">
            <ul className="divide-y divide-card-border/40">
              {gaps.map((gap, i) => (
                <li key={`${gap.kind}-${gap.entityId ?? i}`} className="p-4">
                  <a
                    href={gap.remediationHref}
                    className="flex items-start gap-3 hover:bg-white/[0.02] -m-4 p-4 transition-colors"
                  >
                    <span className="mt-0.5 inline-block w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-white text-sm">{keepDatesWhole(gap.title)}</p>
                      <p className="text-muted text-xs mt-1">{gap.detail}</p>
                    </div>
                    <span className="text-muted text-[10px] uppercase tracking-widest">
                      Fix →
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="text-center">
        <a
          href={`/app/production/projects/${projectId}/tasks`}
          className="inline-block text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-2 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
        >
          Open Task Board
        </a>
      </div>
    </div>
  );
}
