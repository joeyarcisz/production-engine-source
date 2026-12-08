/**
 * Workspace API tokens for Production Engine's MCP server (app/api/mcp) and
 * its REST API (app/api/v1, which also reads a token's scopes and expiry).
 *
 * A token is `pe_` plus 32 random bytes in base64url. Only its SHA-256 is
 * stored (ApiToken.tokenHash); the token is shown once, when it is made, the
 * same way Saturation and every other developer API treat personal tokens.
 *
 * The token acts as the member who made it, and that member is checked again
 * on EVERY call: still an ACTIVE membership in the token's workspace, still an
 * owner or admin. Removing someone, suspending them, or lowering their role
 * kills their tokens at once without a sweep. A revoked token never answers.
 */

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import { resolveApiTokenHash, type ResolvedApiToken } from "@/lib/public-tokens";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { isWritable } from "@/lib/billing/enforcement";
import { planAllows, type PlanSubject } from "@/lib/billing/plan-features";
import { isV1Scope, type V1Scope } from "@/lib/api-v1/scopes";
import type { TenantStatus } from "@prisma/client";

const TOKEN_PREFIX = "pe_";
const DISPLAY_PREFIX_LENGTH = 10;
/** lastUsedAt is written at most this often, so a busy client is not a write per call. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
export const API_TOKEN_NAME_MAX = 80;
export const API_TOKENS_PER_WORKSPACE_MAX = 25;

export function hashApiToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function looksLikeApiToken(value: string): boolean {
  return value.startsWith(TOKEN_PREFIX) && value.length > TOKEN_PREFIX.length + 20;
}

export class ApiTokenLimitError extends Error {}

export type ApiTokenView = {
  id: string;
  name: string;
  tokenPrefix: string;
  access: string;
  /** REST API v1 scopes; empty for a token that only opens /api/mcp. */
  scopes: string[];
  /** ISO instant, or null for a token that never expires. */
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  createdByEmail: string | null;
};

/**
 * Makes a token for the signed-in member. The plaintext is returned once.
 * `scopes` opens the REST API at /api/v1 (unknown values are dropped by the
 * caller's validation, and again here); `expiresAt` null never expires.
 */
export async function createApiToken(input: {
  userId: string;
  name: string;
  scopes?: readonly string[];
  expiresAt?: Date | null;
}) {
  const { tenantId } = requireTenant();
  const live = await prisma.apiToken.count({ where: { revokedAt: null } });
  if (live >= API_TOKENS_PER_WORKSPACE_MAX) {
    throw new ApiTokenLimitError(
      `A workspace can hold ${API_TOKENS_PER_WORKSPACE_MAX} tokens. Revoke one you no longer use first.`,
    );
  }
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const row = await prisma.apiToken.create({
    data: {
      tenantId,
      userId: input.userId,
      name: input.name.trim().slice(0, API_TOKEN_NAME_MAX),
      tokenHash: hashApiToken(token),
      tokenPrefix: token.slice(0, DISPLAY_PREFIX_LENGTH),
      scopes: [...new Set((input.scopes ?? []).filter(isV1Scope))],
      expiresAt: input.expiresAt ?? null,
    },
  });
  return { token, id: row.id };
}

export async function listApiTokens(): Promise<ApiTokenView[]> {
  const rows = await prisma.apiToken.findMany({
    where: { revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  const members = await prisma.membership.findMany({
    where: { clerkUserId: { in: [...new Set(rows.map((row) => row.userId))] } },
    select: { clerkUserId: true, email: true },
  });
  const emailOf = new Map(members.map((member) => [member.clerkUserId, member.email]));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    access: row.access,
    scopes: row.scopes,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdByEmail: emailOf.get(row.userId) ?? null,
  }));
}

/**
 * Returns false when there was no live token with that id in this workspace.
 * The webhook endpoints the token made through /api/v1 are paused in the same
 * transaction, so Settings shows them stopped; lib/webhooks.ts also refuses to
 * queue for a revoked token's endpoint even if one is resumed.
 */
export async function revokeApiToken(id: string, revokedBy: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const result = await tx.apiToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), revokedBy },
    });
    if (result.count === 0) return false;
    await tx.webhookEndpoint.updateMany({
      where: { createdVia: "api", createdByCredentialId: id, enabled: true },
      data: { enabled: false },
    });
    return true;
  });
}

export type ApiTokenPrincipal = {
  tokenId: string;
  tenantId: string;
  tenantName: string;
  userId: string;
  email: string;
  role: string;
  access: string;
};

/**
 * The checks every token passes before it acts, shared by /api/mcp and
 * /api/v1 so the two cannot drift: the prefix, the hash lookup (which refuses
 * a revoked token), and the expiry. The tenant comes FROM the token row
 * (lib/public-tokens.ts), never from the request.
 */
async function lookupLiveApiToken(token: string, now: Date): Promise<ResolvedApiToken | null> {
  if (!looksLikeApiToken(token)) return null;
  const row = await resolveApiTokenHash(hashApiToken(token));
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;
  return row;
}

/**
 * The holder check, run inside the token's tenant: the maker is still an
 * ACTIVE member and still an owner or admin. Then the throttled lastUsedAt
 * touch.
 */
async function principalFor(row: ResolvedApiToken, now: Date): Promise<ApiTokenPrincipal | null> {
  return withTenant({ tenantId: row.tenantId }, async () => {
    const membership = await prisma.membership.findFirst({
      where: { clerkUserId: row.userId, status: "ACTIVE" },
      select: { role: true, email: true },
    });
    if (!membership || !holdsWorkspaceAdmin(membership.role)) return null;

    if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await prisma.apiToken
        .update({ where: { id: row.tokenId }, data: { lastUsedAt: now } })
        .catch(() => undefined);
    }

    return {
      tokenId: row.tokenId,
      tenantId: row.tenantId,
      tenantName: row.tenantName,
      userId: row.userId,
      email: membership.email,
      role: membership.role,
      access: row.access,
    };
  });
}

/**
 * Resolves a bearer token to the member it acts as, or null. Used by /api/mcp.
 */
export async function authenticateApiToken(
  token: string,
  now: Date = new Date(),
): Promise<ApiTokenPrincipal | null> {
  const row = await lookupLiveApiToken(token, now);
  if (!row) return null;
  // A suspended or canceled workspace keeps reading in the app, but connected
  // assistants are part of the paid service: the plan has to be in good
  // standing (lib/billing/enforcement.ts isWritable) for the token to work.
  if (!isWritable(row.tenantStatus)) return null;
  // Connected assistants come with the paid plan (lib/billing/plan-features.ts).
  if (!planAllows("connector", row.tenantPlan)) return null;
  return principalFor(row, now);
}

export type ApiV1TokenResolution = {
  principal: ApiTokenPrincipal;
  /** Reported rather than refused, so /api/v1 can answer 402 plan_inactive. */
  tenantStatus: TenantStatus;
  /** Reported for the same reason, so /api/v1 can answer 402 plan_required. */
  tenantPlan: PlanSubject;
  scopes: V1Scope[];
  expiresAt: Date | null;
  tokenName: string;
};

/**
 * The /api/v1 resolver: the same lookup and holder checks as
 * authenticateApiToken, without the plan short-circuit. /api/mcp answers 401
 * for a lapsed plan; v1 answers 402, so it needs the status reported.
 */
export async function resolveApiTokenForV1(
  token: string,
  now: Date = new Date(),
): Promise<ApiV1TokenResolution | null> {
  const row = await lookupLiveApiToken(token, now);
  if (!row) return null;
  const principal = await principalFor(row, now);
  if (!principal) return null;
  return {
    principal,
    tenantStatus: row.tenantStatus,
    tenantPlan: row.tenantPlan,
    scopes: row.scopes.filter(isV1Scope),
    expiresAt: row.expiresAt,
    tokenName: row.name,
  };
}
