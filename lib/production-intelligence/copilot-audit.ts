import type { Prisma } from "@prisma/client";
import { logActivity } from "@/lib/activity";

export type CopilotAuthorityLevel = "L1" | "L2" | "L3" | "L4" | "L5";

export type CopilotActionStatus =
  | "completed"
  | "completed_with_caveat"
  | "staged_for_review"
  | "needs_source_data"
  | "needs_confirmation"
  | "failed";

export interface CopilotFieldChange {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

export async function logCopilotActivity(params: {
  projectId: string;
  userRequest?: string | null;
  action: string;
  tool: string;
  authorityLevel: CopilotAuthorityLevel;
  status: CopilotActionStatus;
  fieldsChanged?: CopilotFieldChange[];
  confirmationRequired?: boolean;
  reason?: string | null;
  error?: string | null;
}) {
  const changed = params.fieldsChanged ?? [];
  const description =
    params.status === "failed"
      ? `Copilot failed: ${params.action}`
      : params.status === "needs_confirmation"
        ? `Copilot needs confirmation: ${params.action}`
        : params.status === "staged_for_review"
          ? `Copilot staged for review: ${params.action}`
          : `Copilot ${params.status.replaceAll("_", " ")}: ${params.action}`;

  return logActivity({
    type: params.status === "staged_for_review" ? "created" : params.status === "failed" ? "note" : "updated",
    projectId: params.projectId,
    description,
    metadata: jsonValue({
      action: "project_intelligence_copilot",
      userRequest: params.userRequest ?? null,
      performedAction: params.action,
      fieldsChanged: changed,
      oldValues: Object.fromEntries(changed.map((change) => [change.field, change.oldValue])),
      newValues: Object.fromEntries(changed.map((change) => [change.field, change.newValue])),
      authorityLevel: params.authorityLevel,
      tool: params.tool,
      timestamp: new Date().toISOString(),
      status: params.status,
      success: params.status !== "failed" && params.status !== "needs_source_data" && params.status !== "needs_confirmation",
      confirmationRequired: params.confirmationRequired ?? false,
      reason: params.reason ?? null,
      error: params.error ?? null,
    }),
  });
}
