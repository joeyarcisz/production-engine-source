/**
 * Shared repair for estimator tool payloads.
 *
 * Single-field payload rejections killed whole estimates in production on
 * 2026-07-14. PRs #117 and #120 hardened adjacent schema seams; this module
 * gives every estimator route the same bounded repair behavior.
 */
import { generateObject, NoSuchToolError } from "ai";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import type { ToolCallRepairFunction, ToolSet } from "ai";
import type { z } from "zod";

import { askQuestionInputSchema, generateEstimateInputSchema } from "./estimator-tools";
import { logError, logWarn } from "./logger";

export type DeterministicRepairResult =
  | { status: "repaired"; input: string; coercions: string[] }
  | { status: "valid"; input: string }
  | { status: "unrepairable"; reason: string };

export type ModelRepairFn = (args: {
  model: string;
  toolName: string;
  rawInput: string;
  errorMessage: string;
}) => Promise<unknown>;

const estimatorToolSchemas = {
  generate_estimate: generateEstimateInputSchema,
  ask_question: askQuestionInputSchema,
};

type EstimatorToolName = keyof typeof estimatorToolSchemas;
type RuleName =
  | "null-to-absent"
  | "empty-array"
  | "null-fill"
  | "string-to-number"
  | "round-int"
  | "enum-case"
  | "number-to-string";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isEstimatorToolName(toolName: string): toolName is EstimatorToolName {
  return Object.prototype.hasOwnProperty.call(estimatorToolSchemas, toolName);
}

function getEstimatorToolSchema(toolName: string) {
  return isEstimatorToolName(toolName) ? estimatorToolSchemas[toolName] : undefined;
}

function dottedPath(path: PropertyKey[]): string {
  if (path.length === 0) return "<root>";
  return path
    .map((segment) =>
      typeof segment === "symbol" ? segment.description ?? segment.toString() : String(segment),
    )
    .join(".");
}

function valueAtPath(value: unknown, path: PropertyKey[]): unknown {
  let current = value;
  for (const segment of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = Reflect.get(current, segment);
  }
  return current;
}

function locationAtPath(
  value: unknown,
  path: PropertyKey[],
): { parent: object; key: PropertyKey } | null {
  if (path.length === 0) return null;
  const parent = valueAtPath(value, path.slice(0, -1));
  if (typeof parent !== "object" || parent === null) return null;
  return { parent, key: path[path.length - 1] };
}

export function repairEstimatorToolInput(
  toolName: string,
  rawInput: string,
): DeterministicRepairResult {
  const schema = getEstimatorToolSchema(toolName);
  if (!schema) {
    return { status: "unrepairable", reason: `Unknown estimator tool: ${toolName}` };
  }
  return repairInputAgainstSchema(schema, rawInput);
}

/**
 * Deterministic repair of a raw JSON payload against ANY zod schema: the
 * schema-generic core the parallel three-path generator reuses for its
 * per-path sub-calls (each validates a slice of the estimate contract, so the
 * same coercions must apply). repairEstimatorToolInput is the tool-name-keyed
 * wrapper the chat routes use.
 */
export function repairInputAgainstSchema(
  schema: z.ZodType,
  rawInput: string,
): DeterministicRepairResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawInput) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: "unrepairable", reason: `Input is not valid JSON: ${message}` };
  }

  if (!isPlainObject(parsed)) {
    return { status: "unrepairable", reason: "Parsed input must be a plain object." };
  }

  const value: unknown = structuredClone(parsed);
  const coercions: string[] = [];
  const appliedPairs = new Set<string>();
  let blockingReason = "Schema validation failed.";

  for (let iteration = 0; iteration < 5; iteration += 1) {
    const result = schema.safeParse(value);
    if (result.success) {
      const input = JSON.stringify(value);
      return coercions.length > 0
        ? { status: "repaired", input, coercions }
        : { status: "valid", input };
    }

    const firstIssue = result.error.issues[0];
    if (firstIssue) {
      blockingReason = `${dottedPath(firstIssue.path)}: ${firstIssue.message}`;
    }

    let mutations = 0;

    for (const issue of result.error.issues) {
      const path = issue.path;
      const pathLabel = dottedPath(path);
      const location = locationAtPath(value, path);
      if (!location) continue;

      const currentValue = valueAtPath(value, path);
      let ruleName: RuleName | undefined;
      let applyMutation: (() => boolean) | undefined;

      if (currentValue === null) {
        ruleName = "null-to-absent";
        applyMutation = () => Reflect.deleteProperty(location.parent, location.key);
      } else if (
        currentValue === undefined &&
        !Object.prototype.hasOwnProperty.call(location.parent, location.key)
      ) {
        if (issue.code === "invalid_type" && issue.expected === "array") {
          ruleName = "empty-array";
          applyMutation = () => Reflect.set(location.parent, location.key, []);
        } else {
          ruleName = "null-fill";
          applyMutation = () => Reflect.set(location.parent, location.key, null);
        }
      } else if (
        issue.code === "invalid_type" &&
        (issue.expected === "number" || issue.expected === "int") &&
        typeof currentValue === "string" &&
        // Number("") is 0; an empty string is a missing rate, not a zero rate.
        currentValue.trim() !== "" &&
        Number.isFinite(Number(currentValue.trim()))
      ) {
        ruleName = "string-to-number";
        applyMutation = () =>
          Reflect.set(location.parent, location.key, Number(currentValue.trim()));
      } else if (
        issue.code === "invalid_type" &&
        issue.expected === "int" &&
        typeof currentValue === "number" &&
        !Number.isInteger(currentValue)
      ) {
        ruleName = "round-int";
        applyMutation = () => Reflect.set(location.parent, location.key, Math.round(currentValue));
      } else if (
        issue.code === "invalid_value" &&
        Array.isArray(issue.values) &&
        typeof currentValue === "string"
      ) {
        const candidates = issue.values.filter(
          (candidate): candidate is string =>
            typeof candidate === "string" &&
            candidate.toLowerCase() === currentValue.trim().toLowerCase(),
        );
        if (candidates.length === 1) {
          ruleName = "enum-case";
          applyMutation = () => Reflect.set(location.parent, location.key, candidates[0]);
        }
      } else if (
        issue.code === "invalid_type" &&
        issue.expected === "string" &&
        typeof currentValue === "number" &&
        Number.isFinite(currentValue)
      ) {
        ruleName = "number-to-string";
        applyMutation = () => Reflect.set(location.parent, location.key, String(currentValue));
      }

      if (!ruleName || !applyMutation) continue;
      const pair = `${pathLabel}\u0000${ruleName}`;
      if (appliedPairs.has(pair) || !applyMutation()) continue;

      appliedPairs.add(pair);
      coercions.push(`${ruleName}:${pathLabel}`);
      mutations += 1;
    }

    if (mutations === 0) {
      return { status: "unrepairable", reason: blockingReason };
    }
  }

  return { status: "unrepairable", reason: blockingReason };
}

/**
 * Put back fields the model repair round dropped.
 *
 * The repair prompt says "Preserve every value", but `generateObject` hands
 * back a fresh object, and optional fields are the ones it leaves out. On live
 * production 2026-09-23 a repaired Recommended path came back with no
 * `rateBasis`/`sourceClass` on any line, so every line of an estimate priced
 * on the DFW tables read "Estimator assumption". A prompt instruction is not
 * an enforcement mechanism, so the original values are restored here.
 *
 * Only ABSENT keys are restored (a value the repair changed stays changed),
 * arrays merge by index only when both sides are the same length, and the
 * merged payload is kept only if it still validates. Anything else returns
 * the repair's own object untouched.
 */
export function restoreDroppedFields(
  schema: z.ZodType,
  rawInput: string,
  repaired: unknown,
): unknown {
  let raw: unknown;
  try {
    raw = JSON.parse(rawInput) as unknown;
  } catch {
    return repaired;
  }
  const merge = (original: unknown, next: unknown): unknown => {
    if (Array.isArray(original) && Array.isArray(next)) {
      return original.length === next.length
        ? next.map((item, index) => merge(original[index], item))
        : next;
    }
    if (isPlainObject(original) && isPlainObject(next)) {
      const out: Record<string, unknown> = { ...next };
      for (const [key, value] of Object.entries(original)) {
        out[key] = key in next ? merge(value, next[key]) : value;
      }
      return out;
    }
    return next;
  };
  const merged = merge(raw, repaired);
  return schema.safeParse(merged).success ? merged : repaired;
}

const defaultModelRepair: ModelRepairFn = async ({
  model,
  toolName,
  rawInput,
  errorMessage,
}) => {
  const schema = getEstimatorToolSchema(toolName);
  if (!schema) throw new Error(`Unknown estimator tool: ${toolName}`);

  const result = await withModelGatewayRetry(
    () =>
      generateObject({
        model,
        schema,
        system: "Repair a malformed estimator tool payload and return a valid payload object.",
        prompt: [
          `Tool: ${toolName}`,
          `Validation error: ${errorMessage}`,
          "Malformed input:",
          rawInput,
          "Preserve every value and change only what is invalid. Never re-price anything or invent new content.",
        ].join("\n\n"),
        temperature: 0,
        maxOutputTokens: 32_000,
      }),
    { route: "estimator.tool-repair" },
  );

  return result.object;
};

export function createEstimatorToolRepair(options: {
  route: string;
  model: string;
  modelRepair?: ModelRepairFn;
}): ToolCallRepairFunction<ToolSet> {
  return async ({ toolCall, error }) => {
    try {
      if (NoSuchToolError.isInstance(error)) return null;

      const schema = getEstimatorToolSchema(toolCall.toolName);
      if (!schema) return null;

      const deterministic = repairEstimatorToolInput(toolCall.toolName, toolCall.input);
      if (deterministic.status === "valid") {
        return { ...toolCall, input: deterministic.input };
      }
      if (deterministic.status === "repaired") {
        logWarn(
          {
            route: options.route,
            toolName: toolCall.toolName,
            repair: "deterministic",
            coercions: deterministic.coercions,
          },
          "Repaired invalid estimator tool call deterministically",
        );
        return { ...toolCall, input: deterministic.input };
      }

      try {
        const object = await (options.modelRepair ?? defaultModelRepair)({
          model: options.model,
          toolName: toolCall.toolName,
          rawInput: toolCall.input,
          errorMessage: error.message,
        });
        const input = JSON.stringify(
          restoreDroppedFields(schema, toolCall.input, object),
        );
        logWarn(
          { route: options.route, toolName: toolCall.toolName, repair: "model" },
          "Repaired invalid estimator tool call via model round",
        );
        return { ...toolCall, input };
      } catch (modelError) {
        logError(
          { route: options.route, toolName: toolCall.toolName, repair: "model-failed" },
          modelError,
        );
        return null;
      }
    } catch (unexpectedError) {
      logError(
        { route: options.route, toolName: toolCall.toolName, stage: "tool-repair" },
        unexpectedError,
      );
      return null;
    }
  };
}

export type SchemaModelRepairFn = (args: {
  model: string;
  schema: z.ZodType;
  toolName: string;
  rawInput: string;
  errorMessage: string;
}) => Promise<unknown>;

const defaultSchemaModelRepair: SchemaModelRepairFn = async ({
  model,
  schema,
  toolName,
  rawInput,
  errorMessage,
}) => {
  const result = await withModelGatewayRetry(
    () =>
      generateObject({
        model,
        schema,
        system: "Repair a malformed estimator tool payload and return a valid payload object.",
        prompt: [
          `Tool: ${toolName}`,
          `Validation error: ${errorMessage}`,
          "Malformed input:",
          rawInput,
          "Preserve every value and change only what is invalid. Never re-price anything or invent new content.",
        ].join("\n\n"),
        temperature: 0,
        maxOutputTokens: 32_000,
      }),
    { route: "estimator.tool-repair-retry" },
  );
  return result.object;
};

/**
 * Single-tool repair against an explicit schema: the parallel three-path
 * generator uses this for each per-path sub-call (build_right_path,
 * build_path), so every sub-call gets the same deterministic-then-model repair
 * ladder the monolithic generate_estimate call has always had.
 */
export function createToolRepair(options: {
  route: string;
  model: string;
  schema: z.ZodType;
  toolName: string;
  modelRepair?: SchemaModelRepairFn;
}): ToolCallRepairFunction<ToolSet> {
  return async ({ toolCall, error }) => {
    try {
      if (NoSuchToolError.isInstance(error)) return null;
      if (toolCall.toolName !== options.toolName) return null;

      const deterministic = repairInputAgainstSchema(options.schema, toolCall.input);
      if (deterministic.status === "valid") {
        return { ...toolCall, input: deterministic.input };
      }
      if (deterministic.status === "repaired") {
        logWarn(
          {
            route: options.route,
            toolName: toolCall.toolName,
            repair: "deterministic",
            coercions: deterministic.coercions,
          },
          "Repaired invalid estimator tool call deterministically",
        );
        return { ...toolCall, input: deterministic.input };
      }

      try {
        const object = await (options.modelRepair ?? defaultSchemaModelRepair)({
          model: options.model,
          schema: options.schema,
          toolName: options.toolName,
          rawInput: toolCall.input,
          errorMessage: error.message,
        });
        const input = JSON.stringify(
          restoreDroppedFields(options.schema, toolCall.input, object),
        );
        logWarn(
          { route: options.route, toolName: toolCall.toolName, repair: "model" },
          "Repaired invalid estimator tool call via model round",
        );
        return { ...toolCall, input };
      } catch (modelError) {
        logError(
          { route: options.route, toolName: toolCall.toolName, repair: "model-failed" },
          modelError,
        );
        return null;
      }
    } catch (unexpectedError) {
      logError(
        { route: options.route, toolName: toolCall.toolName, stage: "tool-repair" },
        unexpectedError,
      );
      return null;
    }
  };
}
