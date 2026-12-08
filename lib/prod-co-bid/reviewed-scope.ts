import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { prisma } from "@/lib/prisma";
import {
  DELIVERABLE_PLATFORMS,
  RISK_SEVERITIES,
} from "@/lib/scope-engine-types";

const boundedText = (max: number) => z.string().trim().min(1).max(max);

const riskSchema = z
  .object({
    text: boundedText(500),
    severity: z.enum(RISK_SEVERITIES),
    mitigation: boundedText(500).nullable(),
  })
  .strict();

const deliverableSchema = z
  .object({
    platform: z.enum(DELIVERABLE_PLATFORMS),
    aspect: boundedText(80),
    runtime: boundedText(80),
    language: boundedText(80),
    versions: z.number().int().min(1).max(100),
    legalCopy: boundedText(300).nullable(),
  })
  .strict();

const forbiddenKeyPattern =
  /rate|price|amount|total|cost|budget|fee|markup|margin|currency|tax|contingency/i;
const forbiddenSourceKeyPattern = /chunk|retrieval|tenant|sourceId/i;
const currencyProsePattern =
  /[$€£¥]|\b(?:USD|CAD|EUR|GBP|AUD|JPY|dollars?|cents?)\b/i;
const numericPercentagePattern =
  /\b\d+(?:[,.]\d+)*\s*(?:%|percent(?:age)?s?\b)/i;

function inspectSemanticSafety(
  value: unknown,
  path: Array<string | number>,
  issues: Array<{ path: Array<string | number>; message: string }>,
): void {
  if (typeof value === "string") {
    if (currencyProsePattern.test(value)) {
      issues.push({ path, message: "currency prose is not allowed" });
    }
    if (numericPercentagePattern.test(value)) {
      issues.push({ path, message: "numeric percentages are not allowed" });
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      inspectSemanticSafety(item, [...path, index], issues),
    );
    return;
  }

  if (typeof value !== "object" || value === null) return;

  for (const [key, child] of Object.entries(value)) {
    if (forbiddenKeyPattern.test(key) || forbiddenSourceKeyPattern.test(key)) {
      issues.push({ path: [...path, key], message: "forbidden key" });
    }
    inspectSemanticSafety(child, [...path, key], issues);
  }
}

export const reviewedScopeSchema = z
  .object({
    summary: boundedText(2_400),
    market: boundedText(160).nullable(),
    projectType: boundedText(160).nullable(),
    shootDays: z.number().int().min(1).max(365),
    confidence: z.enum(RISK_SEVERITIES),
    assumptions: z.array(boundedText(500)).min(1).max(20),
    exclusions: z.array(boundedText(500)).min(1).max(20),
    risks: z.array(riskSchema).max(15),
    deliverables: z.array(deliverableSchema).min(1).max(30),
  })
  .strict()
  .superRefine((value, context) => {
    const issues: Array<{
      path: Array<string | number>;
      message: string;
    }> = [];
    inspectSemanticSafety(value, [], issues);
    for (const issue of issues) {
      context.addIssue({
        code: "custom",
        path: issue.path,
        message: issue.message,
      });
    }
  });

export type ReviewedScope = z.infer<typeof reviewedScopeSchema>;

/**
 * The only ScopeSnapshot fields needed to reconstruct producer-reviewed scope.
 * Callers intentionally load at most two estimate-bound rows so ambiguity is a
 * first-class failure instead of silently choosing whichever row was newest.
 */
export const reviewedScopeSnapshotSelect = {
  summary: true,
  market: true,
  projectType: true,
  shootDays: true,
  confidence: true,
  assumptions: {
    orderBy: { sortOrder: "asc" },
    select: { text: true },
  },
  exclusions: {
    orderBy: { sortOrder: "asc" },
    select: { text: true },
  },
  risks: {
    select: { text: true, severity: true, mitigation: true },
  },
  deliverableMatrix: {
    select: { rows: true },
  },
} as const satisfies Prisma.ScopeSnapshotSelect;

const persistedDeliverableMatrixSchema = z
  .object({ rows: z.unknown() })
  .passthrough();

const persistedReviewedScopeSchema = z
  .object({
    summary: z.unknown(),
    market: z.unknown(),
    projectType: z.unknown(),
    shootDays: z.unknown(),
    confidence: z.unknown(),
    assumptions: z.array(z.object({ text: z.unknown() }).passthrough()),
    exclusions: z.array(z.object({ text: z.unknown() }).passthrough()),
    risks: z.array(
      z
        .object({
          text: z.unknown(),
          severity: z.unknown(),
          mitigation: z.unknown(),
        })
        .passthrough(),
    ),
    // Production Engine's scoped 1:1 convention exposes this relation as a
    // list. Accept the donor's object shape too, but require exactly one row.
    deliverableMatrix: z.union([
      persistedDeliverableMatrixSchema,
      z.array(persistedDeliverableMatrixSchema).length(1),
    ]),
  })
  .passthrough();

export type EstimateBoundScopeRead =
  | { kind: "ready"; scope: ReviewedScope }
  | { kind: "missing" }
  | { kind: "ambiguous" }
  | { kind: "invalid" };

/**
 * Reconstruct reviewed scope only from the exact estimate relation. The caller
 * must supply every row returned for that estimate (capped at two); zero,
 * multiple, or malformed rows fail closed and never become editable truth.
 */
export function readEstimateBoundScope(
  snapshots: readonly unknown[],
): EstimateBoundScopeRead {
  if (snapshots.length === 0) return { kind: "missing" };
  if (snapshots.length !== 1) return { kind: "ambiguous" };

  const persisted = persistedReviewedScopeSchema.safeParse(snapshots[0]);
  if (!persisted.success) return { kind: "invalid" };

  const deliverableMatrix = Array.isArray(persisted.data.deliverableMatrix)
    ? persisted.data.deliverableMatrix[0]
    : persisted.data.deliverableMatrix;
  const candidate = reviewedScopeSchema.safeParse({
    summary: persisted.data.summary,
    market: persisted.data.market,
    projectType: persisted.data.projectType,
    shootDays: persisted.data.shootDays,
    confidence: persisted.data.confidence,
    assumptions: persisted.data.assumptions.map(({ text }) => text),
    exclusions: persisted.data.exclusions.map(({ text }) => text),
    risks: persisted.data.risks.map(({ text, severity, mitigation }) => ({
      text,
      severity,
      mitigation,
    })),
    deliverables: deliverableMatrix.rows,
  });

  return candidate.success
    ? { kind: "ready", scope: candidate.data }
    : { kind: "invalid" };
}

type ReviewedScopeTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function persistReviewedScopeInTx(
  tx: ReviewedScopeTx,
  {
    tenantId,
    briefId,
    estimateId,
    priorEstimateId,
    reviewedScope,
  }: {
    tenantId: string;
    briefId: string;
    estimateId: string;
    priorEstimateId?: string | null;
    reviewedScope: ReviewedScope;
  },
) {
  const priorSnapshots = priorEstimateId
    ? await tx.scopeSnapshot.findMany({
        where: {
          briefId,
          estimateId: priorEstimateId,
          supersededById: null,
        },
        select: { id: true },
      })
    : [];

  const latest = await tx.scopeSnapshot.findFirst({
    where: { briefId },
    orderBy: { version: "desc" },
    select: { version: true },
  });

  const snapshot = await tx.scopeSnapshot.create({
    data: {
      tenantId,
      briefId,
      estimateId,
      version: (latest?.version ?? 0) + 1,
      status: "READY",
      payload: reviewedScope as unknown as Prisma.InputJsonValue,
      confidence: reviewedScope.confidence,
      summary: reviewedScope.summary,
      market: reviewedScope.market,
      projectType: reviewedScope.projectType,
      shootDays: reviewedScope.shootDays,
      model: null,
      assumptions: {
        create: reviewedScope.assumptions.map((text, sortOrder) => ({
          tenantId,
          text,
          sortOrder,
        })),
      },
      exclusions: {
        create: reviewedScope.exclusions.map((text, sortOrder) => ({
          tenantId,
          text,
          sortOrder,
        })),
      },
      risks: {
        create: reviewedScope.risks.map((risk) => ({
          tenantId,
          text: risk.text,
          severity: risk.severity,
          mitigation: risk.mitigation,
        })),
      },
      deliverableMatrix: {
        create: {
          tenantId,
          rows: reviewedScope.deliverables as unknown as Prisma.InputJsonValue,
        },
      },
    },
  });

  if (priorSnapshots.length > 0) {
    await tx.scopeSnapshot.updateMany({
      where: { id: { in: priorSnapshots.map(({ id }) => id) } },
      data: { supersededById: snapshot.id },
    });
  }

  await tx.brief.update({
    where: { id: briefId },
    data: { status: "ready" },
  });

  return snapshot;
}
