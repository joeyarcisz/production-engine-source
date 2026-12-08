/**
 * Live progress contract for the paste-or-upload intake at
 * /app/estimator/intake.
 *
 * The pipeline (lib/intake/pipeline.ts) is one blocking run: stage, detect,
 * extract, parse, price, save. It now reports each step through an optional
 * `onProgress` listener, and POST /api/app/intake relays those events as
 * newline-delimited JSON when the client asks for `application/x-ndjson`.
 * Clients that send no such Accept header still get the original JSON body,
 * so nothing else that calls the route changes.
 *
 * Events are small on purpose: the preview window shows what was read, not a
 * second copy of the scope read. Money is whole dollars for display only; the
 * persisted numbers stay integer cents on the server.
 */

import type { IntakeScopeResult } from "./pipeline";

export const INTAKE_NDJSON_MIME = "application/x-ndjson" as const;

export type IntakeProgressStage =
  | "staged"
  | "detecting"
  | "extracting"
  | "parsing"
  | "pricing"
  | "saving"
  | "done";

export const INTAKE_STAGE_LABELS: Record<IntakeProgressStage, string> = {
  staged: "Received",
  detecting: "Checking the file",
  extracting: "Reading the text",
  parsing: "Understanding the brief",
  pricing: "Pricing the scope",
  saving: "Saving the read",
  done: "Done",
};

export type IntakeProgressEvent =
  | { kind: "stage"; stage: IntakeProgressStage }
  | { kind: "detected"; label: string }
  | { kind: "extracted"; chars: number; converter: string }
  | {
      kind: "parsed";
      title: string;
      projectType: string | null;
      shootDays: number | null;
      deliverables: string[];
      budgetHintDollars: number | null;
      completeness: string | null;
    }
  | {
      kind: "priced";
      lineItemCount: number;
      baseDollars: number;
      topLines: { name: string; lineTotal: number }[];
    }
  | { kind: "degraded"; reason: string }
  | { kind: "result"; result: IntakeScopeResult }
  | { kind: "error"; message: string };

export type IntakeProgressListener = (event: IntakeProgressEvent) => void;

export function encodeIntakeProgressLine(event: IntakeProgressEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** Parse one NDJSON line; malformed lines are skipped, never thrown. */
export function decodeIntakeProgressLine(line: string): IntakeProgressEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const value = JSON.parse(trimmed) as { kind?: unknown };
    if (!value || typeof value !== "object" || typeof value.kind !== "string") return null;
    return value as IntakeProgressEvent;
  } catch {
    return null;
  }
}

export interface IntakeProgressState {
  stage: IntakeProgressStage | null;
  detected: string | null;
  extracted: { chars: number; converter: string } | null;
  parsed: Extract<IntakeProgressEvent, { kind: "parsed" }> | null;
  priced: Extract<IntakeProgressEvent, { kind: "priced" }> | null;
  degraded: string | null;
  result: IntakeScopeResult | null;
  error: string | null;
}

export const EMPTY_INTAKE_PROGRESS: IntakeProgressState = {
  stage: null,
  detected: null,
  extracted: null,
  parsed: null,
  priced: null,
  degraded: null,
  result: null,
  error: null,
};

export function applyIntakeProgress(
  state: IntakeProgressState,
  event: IntakeProgressEvent,
): IntakeProgressState {
  switch (event.kind) {
    case "stage":
      return { ...state, stage: event.stage };
    case "detected":
      return { ...state, detected: event.label };
    case "extracted":
      return { ...state, extracted: { chars: event.chars, converter: event.converter } };
    case "parsed":
      return { ...state, parsed: event };
    case "priced":
      return { ...state, priced: event };
    case "degraded":
      return { ...state, degraded: event.reason };
    case "result":
      return { ...state, result: event.result, stage: "done" };
    case "error":
      return { ...state, error: event.message };
    default:
      return state;
  }
}
