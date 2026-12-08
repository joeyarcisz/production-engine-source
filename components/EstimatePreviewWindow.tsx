"use client";

/**
 * EstimatePreviewWindow: the bottom-right live preview for the three-path
 * estimator. Composes LivePreviewWindow with the estimator's own stage rail
 * and one row per path (minimum, right, premium) as they land.
 */

import LivePreviewWindow, { type LivePreviewStage } from "@/components/ai/LivePreviewWindow";
import {
  ESTIMATOR_PATH_LABELS,
  ESTIMATOR_PATH_ORDER,
  ESTIMATOR_STAGE_LABELS,
  type EstimatorProgressState,
} from "@/lib/estimator-progress";

const RAIL_STAGES: LivePreviewStage[] = (["reading", "building", "guarding", "finalizing"] as const).map(
  (key) => ({ key, label: ESTIMATOR_STAGE_LABELS[key] }),
);

interface EstimatePreviewWindowProps {
  active: boolean;
  done: boolean;
  progress: EstimatorProgressState;
  onClose?: () => void;
}

export default function EstimatePreviewWindow({
  active,
  done,
  progress,
  onClose,
}: EstimatePreviewWindowProps) {
  const currentStage =
    progress.stage === "saving" || progress.stage === "done" ? "finalizing" : progress.stage;
  const isDone = done || progress.stage === "done";

  return (
    <LivePreviewWindow
      active={active}
      title="Building your estimate"
      stages={RAIL_STAGES}
      currentStage={currentStage}
      done={isDone}
      onClose={onClose}
    >
      {progress.askedQuestion ? (
        <div className="text-[11px] text-muted">Needs one answer first</div>
      ) : (
        ESTIMATOR_PATH_ORDER.map((key) => {
          const preview = progress.paths[key];
          const started = progress.started[key];
          return (
            <div key={key} className="flex items-start justify-between gap-2">
              <span className="text-[10px] uppercase tracking-widest text-muted shrink-0">
                {ESTIMATOR_PATH_LABELS[key]}
              </span>
              <div className="text-right min-w-0">
                {preview ? (
                  <>
                    <div className="text-sm text-white">
                      ${preview.totalDollars.toLocaleString("en-US")}
                    </div>
                    <div className="text-[10px] text-muted">
                      {preview.shootDays} day{preview.shootDays === 1 ? "" : "s"} ·{" "}
                      {preview.lineItemCount} lines
                    </div>
                    {preview.topLines.length > 0 && (
                      <div className="text-[10px] text-muted truncate">
                        {preview.topLines
                          .slice(0, 3)
                          .map((li) => li.name)
                          .join(", ")}
                      </div>
                    )}
                  </>
                ) : started && !isDone ? (
                  <span className="text-[10px] text-muted animate-pulse">Pricing…</span>
                ) : (
                  <span className="text-[10px] text-muted/60">Waiting</span>
                )}
              </div>
            </div>
          );
        })
      )}
    </LivePreviewWindow>
  );
}
