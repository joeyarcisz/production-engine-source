/**
 * Reading AI SDK tool-part state on the client.
 *
 * A tool part ends in one of four states. Two of them mean the artifact
 * arrived (`input-available`, `output-available`) and two mean it did not
 * (`input-error`, `output-error`). A panel that only checks for the success
 * states reads a failed run as "nothing has happened yet", which is how a
 * discarded scope packet came to render as "Scope packet drafted" while
 * nothing was saved.
 */

/** The tool part carries a usable input the UI can read. */
export const TOOL_PART_SUCCESS_STATES = [
  "input-available",
  "output-available",
] as const;

/** The tool call failed. The run is over and there is nothing to load. */
export const TOOL_PART_ERROR_STATES = ["input-error", "output-error"] as const;

type PartLike = { type?: unknown; state?: unknown };

function partState(part: unknown): string | null {
  if (!part || typeof part !== "object") return null;
  const state = (part as PartLike).state;
  return typeof state === "string" ? state : null;
}

export function isToolPartSuccess(part: unknown): boolean {
  const state = partState(part);
  return (
    state != null && (TOOL_PART_SUCCESS_STATES as readonly string[]).includes(state)
  );
}

export function isToolPartError(part: unknown): boolean {
  const state = partState(part);
  return (
    state != null && (TOOL_PART_ERROR_STATES as readonly string[]).includes(state)
  );
}

/**
 * True when any assistant message carries a failed part for one of
 * `toolTypes` (the `tool-<name>` part type the SDK emits for a static tool).
 */
export function hasFailedToolPart(
  messages: ReadonlyArray<{ role: string; parts?: ReadonlyArray<unknown> }>,
  toolTypes: readonly string[],
): boolean {
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts ?? []) {
      const type = (part as PartLike | null)?.type;
      if (typeof type !== "string" || !toolTypes.includes(type)) continue;
      if (isToolPartError(part)) return true;
    }
  }
  return false;
}
