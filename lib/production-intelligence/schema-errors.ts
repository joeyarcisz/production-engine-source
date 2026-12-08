import type {
  ProjectCommandAudit,
  ReadinessCategoryKey,
  SourceRecord,
} from "./types";
import type { ProjectPhase } from "@prisma/client";

export function isPrismaSchemaUnavailableError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const maybePrismaError = error as { code?: unknown; message?: unknown };
  if (maybePrismaError.code === "P2021" || maybePrismaError.code === "P2022") {
    return true;
  }

  return (
    typeof maybePrismaError.message === "string" &&
    (maybePrismaError.message.includes("does not exist in the current database") ||
      maybePrismaError.message.includes("The column") ||
      maybePrismaError.message.includes("The table"))
  );
}

const READINESS_LABELS: Array<[ReadinessCategoryKey, string]> = [
  ["creative", "Creative"],
  ["schedule", "Schedule"],
  ["crew", "Crew"],
  ["equipment", "Equipment"],
  ["locations", "Locations"],
  ["safety", "Safety"],
  ["permits", "Permits"],
  ["insurance", "Insurance"],
  ["budget", "Budget"],
  ["clientApprovals", "Client Approvals"],
  ["callSheets", "Call Sheets"],
  ["deliverables", "Deliverables"],
  ["postWrap", "Post / Wrap"],
];

export function buildSchemaUnavailableCommandAudit(
  projectId: string,
  phase: ProjectPhase,
): ProjectCommandAudit {
  const generatedAt = new Date().toISOString();
  const sourceRecord: SourceRecord = {
    type: "database_schema",
    label: "Prisma migration state",
  };

  return {
    projectId,
    generatedAt,
    readiness: {
      projectId,
      overallScore: 0,
      riskLevel: "Unknown",
      categories: READINESS_LABELS.map(([key, label]) => ({
        key,
        label,
        score: 0,
        status: "unknown",
        missingRequirements: ["Database schema migration is needed before evaluation."],
        blockingItems: ["Command intelligence could not read the full project graph."],
        sourceRecords: [sourceRecord],
        lastEvaluatedAt: generatedAt,
      })),
      lastEvaluatedAt: generatedAt,
    },
    blockers: [
      {
        id: `${projectId}:schema-unavailable`,
        projectId,
        title: "Command intelligence schema migration needed",
        severity: "critical",
        reason:
          "The connected database is missing one or more columns/tables required by the project command evaluator.",
        ownerLabel: "Admin",
        sourceRecord,
        affectedPhase: phase,
        requiredBefore: phase,
        status: "open",
      },
    ],
    risks: [
      {
        id: `${projectId}:schema-unavailable-risk`,
        projectId,
        title: "Readiness guidance may be stale",
        category: "Data accuracy",
        severity: "critical",
        probability: "high",
        impact: "high",
        reason:
          "The command audit cannot inspect all required records until migrations are applied.",
        evidence: [{ ...sourceRecord, detail: "Prisma reported missing schema elements." }],
        recommendedAction:
          "Apply the pending Prisma migrations, then rerun the project command audit.",
      },
    ],
    decisions: [],
    dependencyChains: [],
    accuracyIssues: [
      {
        id: `${projectId}:schema-unavailable-accuracy`,
        projectId,
        title: "Database schema is behind command-center code",
        severity: "critical",
        category: "stale_data",
        description:
          "The app code expects project command intelligence fields that are not available in the connected database yet.",
        evidence: [
          {
            ...sourceRecord,
            observedValue: "Missing schema element",
            expectedValue: "Command intelligence schema deployed",
          },
        ],
        recommendedFix: "Run the project command center Prisma migration before relying on this audit.",
        canAutoFix: false,
        status: "open",
      },
    ],
    recommendedActions: [
      {
        id: `${projectId}:apply-command-migration`,
        projectId,
        title: "Apply pending Prisma migrations",
        reason:
          "Command intelligence needs the deployed database shape before it can produce reliable guidance.",
        priority: "critical",
        ownerLabel: "Admin",
        sourceRecord,
        supportedActions: ["open_source_record", "create_task", "dismiss_with_reason"],
      },
    ],
    automationDrafts: [],
    summary:
      "Command intelligence could not complete because the connected database schema is behind the application code.",
  };
}
