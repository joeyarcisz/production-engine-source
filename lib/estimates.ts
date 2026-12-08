/**
 * Estimate persistence domain (WS1, kill shot #1's storage layer).
 *
 * Auth-independent by design: tenancy comes from the AsyncLocalStorage
 * context (withTenant), exactly how the tenant gate
 * (lib/tenant-gate.ts) drives it. Every write is transactional; history is
 * append-only snapshots.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { UNASSIGNED_CLIENT_NAME } from "./crm";
import { generateEstimateNumberInTx } from "./estimate-number";
import {
  generatedLineItemSchema,
  normalizeGeneratedLineItem,
  computeScenarioTotals,
  type NormalizedLineItem,
} from "./line-item";
import {
  finalizeEstimateIntegrity,
  type EstimateIntegrityDiagnostics,
  type EstimateIntegrityStatus,
} from "./estimate-integrity";

export type EstimateIntegrityAggregate = {
  status: EstimateIntegrityStatus;
  diagnostics: Array<
    EstimateIntegrityDiagnostics & {
      key: string;
      upstream: EstimateIntegrityDiagnostics | null;
    }
  >;
};

const INTEGRITY_STATUS_PRIORITY: Record<EstimateIntegrityStatus, number> = {
  reviewed: 0,
  fallback_reviewed: 1,
  review_required: 2,
};

function asIntegrityDiagnostics(value: unknown): EstimateIntegrityDiagnostics | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<EstimateIntegrityDiagnostics>;
  if (
    candidate.schemaVersion !== "estimate-integrity.v1" ||
    (candidate.status !== "reviewed" &&
      candidate.status !== "fallback_reviewed" &&
      candidate.status !== "review_required")
  ) {
    return null;
  }
  return value as EstimateIntegrityDiagnostics;
}

function aggregateIntegrityStatus(
  statuses: EstimateIntegrityStatus[],
): EstimateIntegrityStatus {
  return statuses.reduce<EstimateIntegrityStatus>(
    (highest, status) =>
      INTEGRITY_STATUS_PRIORITY[status] > INTEGRITY_STATUS_PRIORITY[highest]
        ? status
        : highest,
    "reviewed",
  );
}

export interface GeneratedScenarioInput {
  /** Scenario label, e.g. "A" | "B" | "C". */
  key: string;
  name: string;
  /** The generate_estimate tool payload (or a compatible shape). */
  generated: {
    lineItems: unknown[];
    warnings?: string[];
    assumptions?: string[];
    [extra: string]: unknown;
  };
}

/**
 * Persists a generated estimate: Estimate + one row per scenario (with
 * server-recomputed cents totals) + Snapshot v1, in ONE transaction.
 */
export async function createEstimateFromGeneration(input: {
  briefId?: string;
  title: string;
  scenarios: GeneratedScenarioInput[];
  /**
   * The scenario whose lines become the estimate's own line items, number and
   * total. The estimate page, its editor, the list total, print and accept
   * all read EstimateLineItem rows, not scenario JSON, so without this the
   * saved estimate opened at $0.00 with no lines (live 2026-09-23). Omitted
   * keeps the scenario-only behavior the approval flow is built on.
   */
  primaryScenarioKey?: string;
}) {
  const { tenantId } = requireTenant();

  return await prisma.$transaction(async (tx) => {
    // Every estimate carries a client (NOT NULL after Migration B): inherit
    // the brief's, else adopt the tenant's reserved "Unassigned" client.
    let clientId: string | null = null;
    if (input.briefId) {
      const brief = await tx.brief.findFirst({
        where: { id: input.briefId },
        select: { clientId: true },
      });
      clientId = brief?.clientId ?? null;
    }
    if (!clientId) {
      const unassigned =
        (await tx.client.findFirst({ where: { isDefault: true }, select: { id: true } })) ??
        (await tx.client.create({
          data: { tenantId, name: UNASSIGNED_CLIENT_NAME, isDefault: true },
          select: { id: true },
        }));
      clientId = unassigned.id;
    }

    const estimate = await tx.estimate.create({
      data: { tenantId, briefId: input.briefId, clientId, title: input.title },
    });

    const scenarios = [];
    let primary: { lines: NormalizedLineItem[]; totalCents: number } | null = null;
    const integrityDiagnostics: EstimateIntegrityAggregate["diagnostics"] = [];
    for (const scenario of input.scenarios) {
      // The estimator recomputes every lineTotal server-side before it gets
      // here (recomputeEstimateLineTotals), and a PER_MILE or percent line can
      // land on cents ($36.48). The schema wants whole dollars, and at this
      // point lineTotal is only the drift reference against the cents total
      // normalizeGeneratedLineItem computes itself, so round it rather than
      // throw away the whole estimate at save time (live 2026-09-23).
      const parsed = scenario.generated.lineItems.map((li) =>
        generatedLineItemSchema.parse(
          typeof li === "object" && li !== null && typeof (li as { lineTotal?: unknown }).lineTotal === "number"
            ? { ...li, lineTotal: Math.round((li as { lineTotal: number }).lineTotal) }
            : li,
        ),
      );
      const integritySourceText =
        typeof scenario.generated.integritySourceText === "string"
          ? scenario.generated.integritySourceText
          : "";
      const finalized = finalizeEstimateIntegrity({
        estimate: {
          lineItems: parsed,
          warnings: scenario.generated.warnings ?? [],
          assumptions: scenario.generated.assumptions ?? [],
        },
        authoritativeSourceText: integritySourceText,
        workingSourceText: integritySourceText,
        routeLabel: "createEstimateFromGeneration",
        scenarioLabel: scenario.key,
        enforcePublishable: false,
      });
      const upstreamIntegrity = asIntegrityDiagnostics(scenario.generated.integrity);
      const persistedIntegrity = {
        ...finalized.integrity,
        status: aggregateIntegrityStatus([
          finalized.integrity.status,
          ...(upstreamIntegrity ? [upstreamIntegrity.status] : []),
        ]),
        upstream: upstreamIntegrity,
      };
      integrityDiagnostics.push({ key: scenario.key, ...persistedIntegrity });
      const normalized = finalized.lineItems.map(normalizeGeneratedLineItem);
      const normalizationWarnings = normalized.flatMap((n) => n.warnings);
      const totals = computeScenarioTotals(normalized.map((n) => n.line));
      if (scenario.key === input.primaryScenarioKey) {
        primary = { lines: totals.lines, totalCents: totals.totalCents };
      }

      scenarios.push(
        await tx.estimateScenario.create({
          data: {
            tenantId,
            estimateId: estimate.id,
            key: scenario.key,
            name: scenario.name,
            // Generated payload verbatim (provenance) + the normalized cents
            // truth budget seeding will consume (WS2).
            lineItems: {
              generated: finalized.lineItems,
              normalized: totals.lines,
              integrity: persistedIntegrity,
            } as unknown as Prisma.InputJsonValue,
            subtotalCents: totals.subtotalCents,
            totalCents: totals.totalCents,
            assumptions: finalized.assumptions as Prisma.InputJsonValue,
            warnings: [
              ...finalized.warnings,
              ...normalizationWarnings,
            ] as Prisma.InputJsonValue,
          },
        })
      );
    }

    let saved = estimate;
    if (primary) {
      const estimateNumber = await generateEstimateNumberInTx(tx, tenantId);
      await tx.estimateLineItem.createMany({
        data: primary.lines.map((line, i) => ({
          tenantId,
          estimateId: estimate.id,
          name: line.name,
          category: line.category,
          department: line.department,
          rateType: line.rateType,
          // Row convention: percent lines carry basis points in unitRateCents.
          unitRateCents: line.percentBps ?? line.unitRateCents,
          quantity: line.quantity,
          days: line.days,
          // Percent lines arrive resolved by computeScenarioTotals, so the
          // rows sum to exactly the scenario total stored beside them.
          lineTotalCents: line.lineTotalCents,
          baseRateCents: line.baseRateCents ?? null,
          isOwnerLabor: line.isOwnerLabor ?? false,
          notes: line.notes,
          sortOrder: i,
        })),
      });
      saved = await tx.estimate.update({
        where: { id: estimate.id },
        data: { estimateNumber, totalCents: primary.totalCents },
      });
    }

    const integrity: EstimateIntegrityAggregate = {
      status: aggregateIntegrityStatus(
        integrityDiagnostics.map((diagnostic) => diagnostic.status),
      ),
      diagnostics: integrityDiagnostics,
    };

    await tx.estimateSnapshot.create({
      data: {
        tenantId,
        estimateId: estimate.id,
        version: 1,
        reason: "GENERATED",
        payload: {
          title: input.title,
          briefId: input.briefId ?? null,
          scenarios: input.scenarios,
          integrity: integrity.diagnostics,
          integrityStatus: integrity.status,
        } as unknown as Prisma.InputJsonValue,
      },
    });

    return { ...saved, scenarios, integrity };
  });
}

/** Scoped fetch with scenarios; null for missing OR foreign-tenant ids. */
export async function getEstimateWithScenarios(id: string) {
  requireTenant();
  return await prisma.estimate.findFirst({
    where: { id },
    include: { scenarios: { orderBy: { key: "asc" } } },
  });
}

/**
 * Cursor-paginated listing (plan rule: paginate from day one, never
 * reproduce the donor's unpaginated loads).
 */
export async function listEstimates(opts: { take?: number; cursor?: string } = {}) {
  requireTenant();
  const take = Math.min(Math.max(opts.take ?? 20, 1), 100);
  const items = await prisma.estimate.findMany({
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  const hasMore = items.length > take;
  const page = hasMore ? items.slice(0, take) : items;
  return { items: page, nextCursor: hasMore ? page[page.length - 1].id : null };
}

/**
 * Representative display total per estimate for list/dashboard surfaces.
 * Money lives in one of two homes: line-item estimates (builder /
 * scope-generation) carry a server-recomputed Estimate.totalCents with no
 * EstimateScenario rows; estimator-chat estimates leave Estimate.totalCents
 * at 0 and keep their money on scenario rows. Prefer a nonzero
 * Estimate.totalCents; otherwise take the max scenario totalCents (empty-
 * shell scenarios at 0 lose to real money via the max-reduce). Every input
 * id gets a Map entry (0 when there is no money anywhere). Integer cents
 * only, no dollar math or formatting here.
 */
export async function displayTotalsForEstimates(
  estimates: Array<{ id: string; totalCents: number }>
): Promise<Map<string, number>> {
  requireTenant();

  const result = new Map<string, number>();
  const zeroIds: string[] = [];

  for (const e of estimates) {
    if (e.totalCents > 0) {
      result.set(e.id, e.totalCents);
    } else {
      zeroIds.push(e.id);
      result.set(e.id, 0);
    }
  }

  if (zeroIds.length > 0) {
    const scenarios = await prisma.estimateScenario.findMany({
      where: { estimateId: { in: zeroIds } },
      select: { estimateId: true, totalCents: true },
    });
    for (const row of scenarios) {
      const current = result.get(row.estimateId) ?? 0;
      if (row.totalCents > current) {
        result.set(row.estimateId, row.totalCents);
      }
    }
  }

  return result;
}

/**
 * Appends the next snapshot version and bumps Estimate.currentVersion
 * atomically. Concurrent snapshots collide on the
 * [tenantId, estimateId, version] unique instead of forking history:
 * callers may retry on that conflict.
 */
export async function snapshotEstimate(
  estimateId: string,
  reason: string,
  payload: unknown
): Promise<{ version: number }> {
  const { tenantId } = requireTenant();

  return await prisma.$transaction(async (tx) => {
    const estimate = await tx.estimate.findFirst({ where: { id: estimateId } });
    if (!estimate) {
      throw new Error(`Estimate ${estimateId} not found in this tenant`);
    }
    const version = estimate.currentVersion + 1;
    await tx.estimateSnapshot.create({
      data: {
        tenantId,
        estimateId,
        version,
        reason,
        payload: payload as Prisma.InputJsonValue,
      },
    });
    await tx.estimate.updateMany({
      where: { id: estimateId },
      data: { currentVersion: version },
    });
    return { version };
  });
}
