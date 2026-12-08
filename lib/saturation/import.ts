/**
 * The tenant's Saturation connection and the one-way project import.
 *
 * "Sign in with Saturation" (lib/saturation/oauth.ts) leaves an OAuth access
 * and refresh token in TenantIntegration (slug "saturation", authType
 * "saturation-oauth"), encrypted by lib/mcp-credentials like every other
 * integration secret. The shared token-refresh cron only reads authType
 * "oauth" rows from the env-configured catalog, which Saturation is not in, so
 * this module refreshes its own token when it is about to expire.
 *
 * Imports are one-way and create a NEW Production Engine project. Which PE
 * project each Saturation project became is kept in the row's metadata, so a
 * second import of the same project points at the first instead of making a
 * duplicate budget.
 */

import { randomUUID } from "node:crypto";
import { ProjectStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { decryptCredentials, encryptCredentials } from "@/lib/mcp-credentials";
import { ensureUnassignedClient } from "@/lib/crm";
import { assertActiveProjectAvailable } from "@/lib/billing/capacity";
import {
  SATURATION_API_BASE,
  SaturationClient,
  saturationCents,
  saturationTransactionCents,
  SaturationError,
  type SaturationTransaction,
} from "@/lib/saturation/client";
import {
  refreshSaturationToken,
  type SaturationTokens,
} from "@/lib/saturation/oauth";
import { mapSaturationBudget } from "@/lib/saturation/map";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";
import type { PrismaTransactionClient } from "@/lib/sequence-number";

export const SATURATION_SLUG = "saturation";

type FetchLike = typeof fetch;

export type SaturationMetadata = {
  accountLabel?: string | null;
  lastActivityAt?: string | null;
  /** The OAuth client Production Engine registered; refresh needs it. */
  oauthClientId?: string | null;
  tokenExpiresAt?: string | null;
  /** Saturation project id -> PE project id. */
  importedProjects?: Record<string, string>;
  /** Saturation project id -> the last update's result and when it ran. */
  lastUpdates?: Record<string, SaturationUpdateResult & { at: string }>;
  /** Saturation project id -> (Saturation line id -> PE budget line id). */
  importedLines?: Record<string, Record<string, string>>;
  /** When the nightly sweep last finished, for the Integrations card. */
  lastSyncedAt?: string | null;
};

function readMetadata(value: unknown): SaturationMetadata {
  return value && typeof value === "object" && !Array.isArray(value)
    ? ({ ...(value as Record<string, unknown>) } as SaturationMetadata)
    : {};
}

function toJson(value: SaturationMetadata): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}


/**
 * Change the connection's metadata from what it holds now, under a row lock.
 * An import or update reads metadata before its Saturation calls; writing
 * that copy back would drop whatever another import or update wrote in the
 * meantime, such as a newly imported project's link.
 */
async function patchMetadata(
  tx: PrismaTransactionClient,
  id: string,
  patch: (current: SaturationMetadata) => SaturationMetadata,
) {
  await tx.$queryRaw`SELECT "id" FROM "TenantIntegration" WHERE "id" = ${id} FOR UPDATE`;
  const current = await tx.tenantIntegration.findUniqueOrThrow({ where: { id }, select: { metadata: true } });
  await tx.tenantIntegration.update({
    where: { id },
    data: { metadata: toJson(patch(readMetadata(current.metadata))) },
  });
}

export function findSaturationConnection() {
  return prisma.tenantIntegration.findFirst({ where: { slug: SATURATION_SLUG } });
}

export async function saturationStatus() {
  const row = await findSaturationConnection();
  const metadata = readMetadata(row?.metadata);
  return {
    connected: Boolean(row?.enabled && row.status === "connected"),
    workspaceName: metadata.accountLabel ?? null,
    connectedAt: row?.lastTestedAt?.toISOString() ?? null,
    importedCount: Object.keys(metadata.importedProjects ?? {}).length,
    lastSyncedAt: metadata.lastSyncedAt ?? null,
  };
}

/** Stores a finished "Sign in with Saturation". */
export async function saveSaturationSignIn(
  tokens: SaturationTokens,
  clientId: string,
  fetchImpl?: FetchLike,
) {
  const { tenantId } = requireTenant();
  // The workspace name is a label only. A sign-in that works but whose token
  // the REST API does not read still connects.
  const me = await new SaturationClient(tokens.accessToken, fetchImpl).me().catch(() => null);
  const workspaceName = me?.workspaces[0]?.workspaceName ?? me?.name ?? null;
  const existing = await findSaturationConnection();
  const metadata: SaturationMetadata = {
    ...readMetadata(existing?.metadata),
    accountLabel: workspaceName,
    oauthClientId: clientId,
    tokenExpiresAt: tokens.expiresAt.toISOString(),
    lastActivityAt: new Date().toISOString(),
  };
  const data = {
    name: "Saturation",
    provider: SATURATION_SLUG,
    transport: "http",
    serverUrl: SATURATION_API_BASE,
    authType: "saturation-oauth",
    encryptedCredentials: encryptCredentials({
      accessToken: tokens.accessToken,
      ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
    }),
    status: "connected",
    enabled: true,
    lastTestedAt: new Date(),
    lastError: null,
    metadata: toJson(metadata),
  };
  if (existing) {
    await prisma.tenantIntegration.update({ where: { id: existing.id }, data });
  } else {
    await prisma.tenantIntegration.create({ data: { tenantId, slug: SATURATION_SLUG, ...data } });
  }
  return { workspaceName };
}

/**
 * Drops the token. The import map stays in metadata so reconnecting later
 * still recognizes projects that were already imported.
 */
export async function disconnectSaturation() {
  const existing = await findSaturationConnection();
  if (!existing) return;
  await prisma.tenantIntegration.update({
    where: { id: existing.id },
    data: { encryptedCredentials: null, status: "disconnected", enabled: false },
  });
}

/** Refresh a minute early so a long import never starts on a dying token. */
const REFRESH_MARGIN_MS = 60_000;

/** The live access token, refreshed first when it is about to expire. */
export async function saturationAccessToken(fetchImpl?: FetchLike) {
  const row = await findSaturationConnection();
  if (!row?.enabled || row.status !== "connected" || !row.encryptedCredentials) {
    throw new SaturationError("Sign in with Saturation first.", 409);
  }
  const stored = decryptCredentials(row.encryptedCredentials);
  const metadata = readMetadata(row.metadata);
  if (!stored.accessToken) throw new SaturationError("Sign in with Saturation first.", 409);
  const expiresAt = metadata.tokenExpiresAt ? new Date(metadata.tokenExpiresAt).getTime() : 0;
  if (expiresAt - Date.now() > REFRESH_MARGIN_MS) {
    return { row, accessToken: stored.accessToken };
  }
  if (!stored.refreshToken || !metadata.oauthClientId) {
    throw new SaturationError("The Saturation sign-in has expired. Sign in with Saturation again.", 401);
  }
  let tokens: SaturationTokens;
  try {
    tokens = await refreshSaturationToken(
      { refreshToken: stored.refreshToken, clientId: metadata.oauthClientId },
      fetchImpl,
    );
  } catch (error) {
    if (error instanceof SaturationError && error.status === 401) {
      await prisma.tenantIntegration.update({
        where: { id: row.id },
        data: { status: "error", lastError: error.message },
      });
    }
    throw error;
  }
  const updated = await prisma.tenantIntegration.update({
    where: { id: row.id },
    data: {
      encryptedCredentials: encryptCredentials({
        ...stored,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? stored.refreshToken,
      }),
      metadata: toJson({ ...metadata, tokenExpiresAt: tokens.expiresAt.toISOString() }),
    },
  });
  return { row: updated, accessToken: tokens.accessToken };
}

export async function saturationClient(fetchImpl?: FetchLike) {
  const { row, accessToken } = await saturationAccessToken(fetchImpl);
  return { row, client: new SaturationClient(accessToken, fetchImpl) };
}

/** The last update from Saturation for this project, if one has run. */
export async function saturationLastUpdateFor(projectId: string) {
  const row = await findSaturationConnection();
  if (!row) return null;
  const metadata = readMetadata(row.metadata);
  const sourceId = Object.entries(metadata.importedProjects ?? {}).find(([, peId]) => peId === projectId)?.[0];
  return (sourceId && metadata.lastUpdates?.[sourceId]) || null;
}

/** The Saturation project a PE project was imported from, or null. */
export async function saturationSourceFor(projectId: string): Promise<string | null> {
  const row = await findSaturationConnection();
  if (!row) return null;
  const imported = readMetadata(row.metadata).importedProjects ?? {};
  return Object.entries(imported).find(([, peId]) => peId === projectId)?.[0] ?? null;
}

/** Saturation's active projects, each marked with the PE project it became. */
export async function listSaturationProjects(fetchImpl?: FetchLike) {
  const { row, client } = await saturationClient(fetchImpl);
  const imported = await liveImports(readMetadata(row.metadata).importedProjects ?? {});
  const projects = await client.projects();
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    projectType: project.projectType ?? null,
    updatedAt: project.updatedAt,
    importedProjectId: imported[project.id] ?? null,
  }));
}

/** Drops map entries whose PE project was deleted, so they can be imported again. */
async function liveImports(map: Record<string, string>) {
  const ids = Object.values(map);
  if (ids.length === 0) return {};
  const live = new Set(
    (
      await prisma.project.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: { id: true },
      })
    ).map((project) => project.id),
  );
  return Object.fromEntries(Object.entries(map).filter(([, projectId]) => live.has(projectId)));
}

export type SaturationImportResult =
  | { status: "already_imported"; projectId: string }
  | {
      status: "imported";
      projectId: string;
      lineCount: number;
      skippedEmpty: number;
      /** Lines no keyword placed, filed under AICP "I" for the producer to re-file. */
      uncategorized: number;
      estimateTotalCents: number;
      actualTotalCents: number | null;
      /** Saturation's own estimate total, for the mismatch check. */
      saturationTotalCents: number | null;
    };

export async function importSaturationProject(
  saturationProjectId: string,
  fetchImpl?: FetchLike,
): Promise<SaturationImportResult> {
  const { tenantId } = requireTenant();
  const { row, client } = await saturationClient(fetchImpl);
  const metadata = readMetadata(row.metadata);
  const imported = await liveImports(metadata.importedProjects ?? {});
  if (imported[saturationProjectId]) {
    return { status: "already_imported", projectId: imported[saturationProjectId] };
  }

  const [project, phases, lines, totals] = await Promise.all([
    client.project(saturationProjectId),
    client.phases(saturationProjectId),
    client.budgetLines(saturationProjectId),
    client.budgetTotals(saturationProjectId),
  ]);
  const mapping = mapSaturationBudget(lines, phases);
  const saturationTotal = totals.totals[mapping.estimatePhaseId]?.amount;
  const saturationTotalCents = saturationTotal == null ? null : saturationCents(saturationTotal);

  const { id: clientId } = await ensureUnassignedClient();
  await assertActiveProjectAvailable(tenantId);

  const projectId = await prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: {
        tenantId,
        clientId,
        name: project.name.trim() || "Saturation import",
        status: ProjectStatus.pre_production,
        projectType: project.projectType?.trim() || null,
        description: project.summary?.trim() || null,
        notes: `Imported from Saturation on ${new Date().toISOString().slice(0, 10)}.`,
        boards: { create: { tenantId, title: project.name.trim() || "Saturation import" } },
      },
      select: { id: true },
    });
    const budget = await tx.projectBudget.create({
      data: { tenantId, projectId: created.id },
      select: { id: true },
    });
    // Ids are chosen here so each Saturation line's PE line is known without
    // a read-back, which "Update from Saturation" needs.
    const lineIds: Record<string, string> = {};
    for (const line of mapping.lines) lineIds[line.sourceId] = randomUUID();
    if (mapping.lines.length > 0) {
      await tx.budgetLineItem.createMany({
        data: mapping.lines.map((line) => ({
          id: lineIds[line.sourceId],
          tenantId,
          budgetId: budget.id,
          category: line.category,
          description: line.description,
          unitRateCents: line.unitRateCents,
          rateType: "FLAT" as const,
          quantity: 1,
          days: 1,
          actualCents: line.actualCents,
          notes: line.notes,
          sortOrder: line.sortOrder,
        })),
      });
    }
    await patchMetadata(tx, row.id, (current) => ({
      ...current,
      importedProjects: { ...current.importedProjects, [saturationProjectId]: created.id },
      importedLines: { ...current.importedLines, [saturationProjectId]: lineIds },
      lastActivityAt: new Date().toISOString(),
    }));
    return created.id;
  });

  return {
    status: "imported",
    projectId,
    lineCount: mapping.lines.length,
    skippedEmpty: mapping.skippedEmpty,
    uncategorized: mapping.uncategorized,
    estimateTotalCents: mapping.estimateTotalCents,
    actualTotalCents: mapping.actualTotalCents,
    saturationTotalCents,
  };
}

export type SaturationUpdateResult = {
  projectId: string;
  /** Lines whose actual changed and was rewritten from Saturation. */
  actualsUpdated: number;
  /** Saturation lines new since the import (or since they had money), added. */
  linesAdded: number;
  /** New Saturation lines not added because the accepted budget baseline is locked. */
  linesHeld: number;
  /** Lines whose PE estimate differs from Saturation's. Left alone: the producer may have edited them. */
  estimatesDiffer: number;
  actualTotalCents: number | null;
};

/** Legacy imports have no line map; their lines are recognized by description and note. */
function lineKey(line: { description: string; notes: string | null }) {
  return `${line.description}\u0000${line.notes ?? ""}`;
}

/**
 * Brings an imported project up to date from Saturation: actuals are
 * rewritten from Saturation's ledger and lines added in Saturation since the
 * import are added here. Estimates, categories and anything else the producer
 * may have changed in Production Engine are left as they are; lines whose
 * estimate no longer matches are counted so the card can say so.
 */
export async function updateSaturationProject(
  saturationProjectId: string,
  fetchImpl?: FetchLike,
): Promise<SaturationUpdateResult & { at: string }> {
  const { tenantId } = requireTenant();
  const { row, client } = await saturationClient(fetchImpl);
  const metadata = readMetadata(row.metadata);
  const imported = await liveImports(metadata.importedProjects ?? {});
  const projectId = imported[saturationProjectId];
  if (!projectId) throw new SaturationError("Import this Saturation project first.", 409);

  const [phases, lines] = await Promise.all([
    client.phases(saturationProjectId),
    client.budgetLines(saturationProjectId),
  ]);
  const mapping = mapSaturationBudget(lines, phases);

  const budget = await prisma.projectBudget.findFirst({
    where: { projectId },
    select: { id: true, acceptedEstimateId: true, baselineLockedAt: true, lineItems: true },
  });
  if (!budget) throw new SaturationError("That project no longer has a budget to update.", 409);
  // A locked baseline takes actuals but no new lines, as on the Budget tab.
  const locked = budgetBaselineIsLocked(budget);

  const byId = new Map(budget.lineItems.map((line) => [line.id, line]));
  const lineMap: Record<string, string> = {};
  for (const [sourceId, lineId] of Object.entries(metadata.importedLines?.[saturationProjectId] ?? {})) {
    if (byId.has(lineId)) lineMap[sourceId] = lineId;
  }
  // Recognize unmapped PE lines by description and note, only when unambiguous.
  const claimed = new Set(Object.values(lineMap));
  const byKey = new Map<string, string[]>();
  for (const line of budget.lineItems) {
    if (claimed.has(line.id)) continue;
    const key = lineKey(line);
    byKey.set(key, [...(byKey.get(key) ?? []), line.id]);
  }
  for (const line of mapping.lines) {
    if (lineMap[line.sourceId]) continue;
    const candidates = byKey.get(lineKey(line));
    if (candidates?.length === 1) {
      lineMap[line.sourceId] = candidates[0]!;
      byKey.delete(lineKey(line));
    }
  }

  let actualsUpdated = 0;
  let estimatesDiffer = 0;
  const updates: Array<{ id: string; actualCents: number | null }> = [];
  const additions: typeof mapping.lines = [];
  for (const line of mapping.lines) {
    const existing = lineMap[line.sourceId] ? byId.get(lineMap[line.sourceId]!) : undefined;
    if (!existing) {
      additions.push(line);
      continue;
    }
    if (existing.actualCents !== line.actualCents) {
      updates.push({ id: existing.id, actualCents: line.actualCents });
      actualsUpdated += 1;
    }
    const peEstimate = Math.round(
      existing.unitRateCents * Number(existing.quantity) * Number(existing.days),
    );
    if (peEstimate !== line.unitRateCents) estimatesDiffer += 1;
  }

  const result: SaturationUpdateResult = {
    projectId,
    actualsUpdated,
    linesAdded: locked ? 0 : additions.length,
    linesHeld: locked ? additions.length : 0,
    estimatesDiffer,
    actualTotalCents: mapping.actualTotalCents,
  };
  const at = new Date().toISOString();

  const nextSort = budget.lineItems.reduce((max, line) => Math.max(max, line.sortOrder), -1) + 1;
  await prisma.$transaction(async (tx) => {
    for (const update of updates) {
      await tx.budgetLineItem.update({
        where: { id: update.id },
        data: { actualCents: update.actualCents },
      });
    }
    if (additions.length > 0 && !locked) {
      const data = additions.map((line, index) => {
        const id = randomUUID();
        lineMap[line.sourceId] = id;
        return {
          id,
          tenantId,
          budgetId: budget.id,
          category: line.category,
          description: line.description,
          unitRateCents: line.unitRateCents,
          rateType: "FLAT" as const,
          quantity: 1,
          days: 1,
          actualCents: line.actualCents,
          notes: line.notes,
          sortOrder: nextSort + index,
        };
      });
      await tx.budgetLineItem.createMany({ data });
    }
    await patchMetadata(tx, row.id, (current) => ({
      ...current,
      importedLines: { ...current.importedLines, [saturationProjectId]: lineMap },
      lastUpdates: { ...current.lastUpdates, [saturationProjectId]: { ...result, at } },
      lastActivityAt: at,
    }));
  });

  return { ...result, at };
}

/**
 * Update every live imported project in this workspace, for the nightly
 * cron. One project failing (deleted in Saturation, a phase removed) does
 * not stop the rest; its error is counted and the others still update.
 */
export async function updateAllSaturationProjects(fetchImpl?: FetchLike) {
  const row = await findSaturationConnection();
  if (!row) return { updated: 0, failed: 0 };
  const imported = await liveImports(readMetadata(row.metadata).importedProjects ?? {});
  let updated = 0;
  let failed = 0;
  for (const saturationProjectId of Object.keys(imported)) {
    try {
      await updateSaturationProject(saturationProjectId, fetchImpl);
      updated += 1;
    } catch (error) {
      // A lapsed sign-in fails every project the same way; stop there.
      if (error instanceof SaturationError && error.status === 401) throw error;
      failed += 1;
    }
  }
  if (updated > 0) {
    // Re-read: each update rewrote the line map in this same metadata.
    const fresh = await findSaturationConnection();
    await prisma.tenantIntegration.update({
      where: { id: row.id },
      data: { metadata: toJson({ ...readMetadata(fresh?.metadata), lastSyncedAt: new Date().toISOString() }) },
    });
  }
  return { updated, failed };
}

function mapTransaction(
  transaction: SaturationTransaction,
  lineMap: Record<string, string>,
) {
  return {
    id: transaction.id,
    saturationProjectId: transaction.projectId ?? null,
    date: transaction.timestamp ?? null,
    merchant: transaction.merchant ?? transaction.description ?? null,
    amountCents: saturationTransactionCents(transaction.amount?.amount),
    currency: transaction.amount?.currency ?? null,
    status: transaction.status ?? null,
    source: transaction.source ?? null,
    saturationLineId: transaction.budgetLineId ?? null,
    budgetLineItemId: transaction.budgetLineId ? (lineMap[transaction.budgetLineId] ?? null) : null,
  };
}

/** Saturation's own server failed (a 5xx), as opposed to refusing the request. */
function upstreamFailure(error: unknown) {
  return error instanceof SaturationError && /\(5\d\d\)/.test(error.message);
}

/**
 * The Saturation transactions behind an imported project's actuals, each
 * pointed at the PE budget line its Saturation line became (null when the
 * transaction is uncoded or its line was not imported). Read-only.
 *
 * Saturation accepts a project id or slug in the projectId filter. Its
 * server has answered 500 to the id for a live project, so a 5xx on the id
 * is retried once with the slug; `matchedBy` says which one answered.
 */
export async function listSaturationTransactions(projectId: string, fetchImpl?: FetchLike) {
  const source = await saturationSourceFor(projectId);
  if (!source) throw new SaturationError("This project was not imported from Saturation.", 404);
  const { row, client } = await saturationClient(fetchImpl);
  const lineMap = readMetadata(row.metadata).importedLines?.[source] ?? {};
  let matchedBy: "id" | "slug" = "id";
  let transactions: SaturationTransaction[];
  try {
    transactions = await client.transactions(source);
  } catch (error) {
    if (!upstreamFailure(error)) throw error;
    const { slug } = await client.project(source);
    if (!slug || slug === source) throw error;
    transactions = await client.transactions(slug);
    matchedBy = "slug";
  }
  return { matchedBy, transactions: transactions.map((transaction) => mapTransaction(transaction, lineMap)) };
}

/** The workspace's newest Saturation transactions across every project, one page. */
export async function recentSaturationTransactions(fetchImpl?: FetchLike) {
  const { row, client } = await saturationClient(fetchImpl);
  const imported = readMetadata(row.metadata).importedLines ?? {};
  const lineMap = Object.assign({}, ...Object.values(imported)) as Record<string, string>;
  return (await client.recentTransactions()).map((transaction) => mapTransaction(transaction, lineMap));
}
