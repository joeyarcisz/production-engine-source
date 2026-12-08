/**
 * Live progress contract for the three-path estimator.
 *
 * The estimator used to open its UI message stream only after every model
 * call had finished, so the panel sat on "Building estimate..." for a minute
 * or more with nothing to show. The generator now reports each stage and each
 * finished path through `onProgress`, and `respondWithEstimatorGeneration`
 * writes them into the stream as `data-estimator-progress` parts. The client
 * reads them back with `readEstimatorProgress` and renders the estimate as it
 * takes shape.
 *
 * Every part carries an `id` so the AI SDK reconciles it in place: there is
 * one `stage` part and at most one part per path in the message, never a
 * growing log.
 */

export const ESTIMATOR_PROGRESS_PART = "data-estimator-progress" as const;

export type EstimatorPathKey = "minimum" | "right" | "premium";

export const ESTIMATOR_PATH_ORDER: EstimatorPathKey[] = ["minimum", "right", "premium"];

export const ESTIMATOR_PATH_LABELS: Record<EstimatorPathKey, string> = {
  minimum: "Minimum",
  right: "Recommended",
  premium: "Premium",
};

export type EstimatorProgressStage =
  | "reading"
  | "building"
  | "guarding"
  | "finalizing"
  | "saving"
  | "done";

export const ESTIMATOR_STAGE_LABELS: Record<EstimatorProgressStage, string> = {
  reading: "Reading the brief",
  building: "Pricing three paths",
  guarding: "Checking against the budget",
  finalizing: "Finalizing line items",
  saving: "Saving",
  done: "Done",
};

export interface EstimatorPathPreview {
  summary: string;
  shootDays: number;
  crewShape: string;
  lineItemCount: number;
  /** Whole dollars, summed from the path's line totals as the model returned them. */
  totalDollars: number;
  /** The largest lines by total, at most six, for the preview window. */
  topLines: { name: string; lineTotal: number }[];
}

export type EstimatorProgressEvent =
  | { kind: "stage"; stage: EstimatorProgressStage }
  | { kind: "path"; path: EstimatorPathKey; status: "started" }
  | { kind: "path"; path: EstimatorPathKey; status: "done"; preview: EstimatorPathPreview }
  | { kind: "question" };

export type EstimatorProgressListener = (event: EstimatorProgressEvent) => void;

/** Stable part ids so each event replaces its predecessor in the message. */
export function estimatorProgressPartId(event: EstimatorProgressEvent): string {
  if (event.kind === "path") return `estimator-path-${event.path}`;
  return "estimator-stage";
}

interface PreviewablePath {
  summary: string;
  shootDays: number;
  crewShape: string;
  lineItems: { name: string; lineTotal: number }[];
}

export function pathPreviewFromPath(path: PreviewablePath): EstimatorPathPreview {
  const lines = path.lineItems.filter(
    (li) => li && typeof li.name === "string" && Number.isFinite(li.lineTotal),
  );
  const totalDollars = Math.round(lines.reduce((sum, li) => sum + li.lineTotal, 0));
  const topLines = [...lines]
    .sort((a, b) => b.lineTotal - a.lineTotal)
    .slice(0, 6)
    .map((li) => ({ name: li.name, lineTotal: Math.round(li.lineTotal) }));
  return {
    summary: path.summary,
    shootDays: path.shootDays,
    crewShape: path.crewShape,
    lineItemCount: lines.length,
    totalDollars,
    topLines,
  };
}

export interface EstimatorProgressState {
  stage: EstimatorProgressStage | null;
  started: Partial<Record<EstimatorPathKey, true>>;
  paths: Partial<Record<EstimatorPathKey, EstimatorPathPreview>>;
  askedQuestion: boolean;
}

export const EMPTY_ESTIMATOR_PROGRESS: EstimatorProgressState = {
  stage: null,
  started: {},
  paths: {},
  askedQuestion: false,
};

/**
 * Fold the progress parts of a UI message list into one state. Pure, so the
 * public and admin panels can share it inside a useMemo over `messages`.
 * Only the LAST assistant message is read: a new turn starts a new estimate.
 */
export function readEstimatorProgress(
  messages: ReadonlyArray<{ role: string; parts: ReadonlyArray<unknown> }>,
): EstimatorProgressState {
  let last: { role: string; parts: ReadonlyArray<unknown> } | null = null;
  for (const msg of messages) if (msg.role === "assistant") last = msg;
  if (!last) return EMPTY_ESTIMATOR_PROGRESS;

  const state: EstimatorProgressState = {
    stage: null,
    started: {},
    paths: {},
    askedQuestion: false,
  };
  for (const raw of last.parts) {
    const part = raw as { type?: unknown; data?: unknown };
    if (part.type !== ESTIMATOR_PROGRESS_PART) continue;
    const event = part.data as EstimatorProgressEvent | undefined;
    if (!event || typeof event !== "object") continue;
    if (event.kind === "stage") state.stage = event.stage;
    else if (event.kind === "question") state.askedQuestion = true;
    else if (event.kind === "path") {
      state.started[event.path] = true;
      if (event.status === "done") state.paths[event.path] = event.preview;
    }
  }
  return state;
}
