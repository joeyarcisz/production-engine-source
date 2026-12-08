/**
 * Run-step state for the Project Engine drop-to-estimate intake.
 *
 * The step list is the only progress the producer sees while the chain runs,
 * so a step that already finished must stay finished. `@vercel/blob` emits a
 * final upload-progress event after its upload promise resolves, which landed
 * after the upload step was marked done and pushed it back to "active" with a
 * stale percentage. The step then read as in progress for the rest of the run.
 *
 * These transitions live here rather than inline in the page so the guard runs
 * under the repo's node-environment vitest setup.
 */

export type StepKey = "upload" | "read" | "create" | "parse" | "estimate";
export type StepState = "pending" | "active" | "done" | "skipped" | "failed";

export interface RunStep {
  key: StepKey;
  label: string;
  state: StepState;
  detail?: string;
}

/**
 * States a step never leaves. A run that starts over replaces the whole array
 * (`buildSteps`), so nothing legitimately reopens one of these in place.
 */
const TERMINAL_STEP_STATES = new Set<StepState>(["done", "skipped", "failed"]);

export function isTerminalStepState(state: StepState): boolean {
  return TERMINAL_STEP_STATES.has(state);
}

/**
 * Move one step, ignoring anything that arrives after it already settled.
 */
export function applyStepUpdate(
  steps: RunStep[],
  key: StepKey,
  state: StepState,
  detail?: string,
): RunStep[] {
  return steps.map((step) => {
    if (step.key !== key) return step;
    if (isTerminalStepState(step.state)) return step;
    return { ...step, state, detail };
  });
}

/**
 * Fail the step that threw and skip everything still waiting behind it. Steps
 * that already finished keep their result.
 */
export function applyStepFailure(steps: RunStep[], key: StepKey): RunStep[] {
  return steps.map((step) => {
    if (step.key === key) {
      return isTerminalStepState(step.state)
        ? step
        : { ...step, state: "failed" as StepState };
    }
    return step.state === "pending"
      ? { ...step, state: "skipped" as StepState }
      : step;
  });
}
