/**
 * Persist an authenticated estimator generation (closes WS1's storage loop
 * from the live estimator). Called from the /api/app/estimates/ai route's
 * onFinish, inside the tenant scope.
 */
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { createEstimateFromGeneration } from "./estimates";
import { ensureUnassignedClient } from "./crm";
import { Events } from "./analytics-events";
import { ONBOARDING_VERSION } from "./onboarding-contract";
import { trackServerEvent } from "./server-analytics";
import type { EstimateIntegrityDiagnostics } from "./estimate-integrity";

/** One path of the generate_estimate tool input we persist. */
export interface GeneratedEstimatePath {
  summary?: string;
  shootDays?: number;
  crewShape?: string;
  confidence?: string;
  notIncluded?: string[];
  whyTheseNumbers?: string;
  lineItems: unknown[];
  [key: string]: unknown;
}

/** The three-path generate_estimate tool input (superset of what we read). */
export interface GeneratedEstimatePayload {
  title: string;
  paths: {
    minimum: GeneratedEstimatePath;
    right: GeneratedEstimatePath;
    premium: GeneratedEstimatePath;
  };
  recommendedPath?: string;
  recommendationReason?: string;
  priceMovers?: string[];
  warnings?: string[];
  assumptions?: string[];
  integrity?: EstimateIntegrityDiagnostics;
  [key: string]: unknown;
}

interface ToolCallLike {
  toolName: string;
  input?: unknown;
}

const PATH_KEYS = ["minimum", "right", "premium"] as const;

/**
 * Pull the generate_estimate input out of an AI SDK onFinish toolCalls array.
 * Null when the model asked a question instead, or the payload is malformed.
 */
export function extractGeneratedEstimate(
  toolCalls: ToolCallLike[]
): GeneratedEstimatePayload | null {
  for (const call of toolCalls) {
    if (call.toolName !== "generate_estimate") continue;
    const input = call.input as Record<string, unknown> | undefined;
    if (!input || typeof input.title !== "string") continue;
    const paths = input.paths as Record<string, { lineItems?: unknown }> | undefined;
    if (
      paths &&
      PATH_KEYS.every((key) => Array.isArray(paths[key]?.lineItems))
    ) {
      return input as unknown as GeneratedEstimatePayload;
    }
  }
  return null;
}

/**
 * Save a generation: a Brief carrying the prompt, plus an Estimate whose
 * three scenarios are the three paths (A=Minimum, B=Right, C=Premium), each
 * with server-recomputed cents totals. Returns the estimate with its
 * scenarios, ready for issueApprovalToken (WS2).
 */
export async function persistEstimatorGeneration(args: {
  promptText: string;
  generated: GeneratedEstimatePayload;
}) {
  const { tenantId, userId, role } = requireTenant();
  const existingEstimate = await prisma.estimate.findFirst({
    select: { id: true },
  });

  // Every brief carries a client (NOT NULL after Migration B); chat briefs
  // adopt the tenant's reserved "Unassigned" client until someone files them.
  const { id: clientId } = await ensureUnassignedClient();

  const brief = await prisma.brief.create({
    data: {
      tenantId,
      clientId,
      title: args.generated.title,
      rawText: args.promptText,
      source: "CHAT",
    },
  });

  const sharedAssumptions = args.generated.assumptions ?? [];
  const sharedWarnings = args.generated.warnings ?? [];
  const scenarioFor = (path: GeneratedEstimatePath) => ({
    ...path,
    lineItems: path.lineItems,
    // Shared prose plus this path's explicit exclusions, so each scenario
    // stands alone when read later.
    assumptions: [
      ...sharedAssumptions,
      ...(path.notIncluded ?? []).map((item) => `Not included: ${item}`),
    ],
    warnings: sharedWarnings,
    integrity: args.generated.integrity ?? null,
    integritySourceText: args.promptText,
  });

  const estimate = await createEstimateFromGeneration({
    briefId: brief.id,
    title: args.generated.title,
    // The recommended path becomes the estimate the producer edits and sends;
    // the other two stay as scenario options.
    primaryScenarioKey:
      args.generated.recommendedPath === "minimum"
        ? "A"
        : args.generated.recommendedPath === "premium"
          ? "C"
          : "B",
    scenarios: [
      { key: "A", name: "Minimum", generated: scenarioFor(args.generated.paths.minimum) },
      { key: "B", name: "Right", generated: scenarioFor(args.generated.paths.right) },
      { key: "C", name: "Premium", generated: scenarioFor(args.generated.paths.premium) },
    ],
  });

  if (!existingEstimate) {
    trackServerEvent(
      Events.FIRST_ESTIMATE_IN_WORKSPACE,
      { distinctId: userId ?? tenantId, tenantId },
      {
        estimateId: estimate.id,
        userRole: role ?? "unknown",
        onboardingVersion: ONBOARDING_VERSION,
      },
    );
  }

  return estimate;
}
