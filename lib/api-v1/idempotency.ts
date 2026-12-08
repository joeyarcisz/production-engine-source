/**
 * Idempotency keys for POST on /api/v1 (spec FR-009).
 *
 * A client that sends `Idempotency-Key` with a POST can retry it safely:
 *
 *  - The first request claims the key by inserting an `in_progress` row
 *    before it runs. The insert commits on its own, outside the write, so a
 *    concurrent copy of the request sees it. The insert is ON CONFLICT DO
 *    NOTHING (createMany with skipDuplicates) rather than a caught unique
 *    violation, so a losing copy never raises a database error.
 *  - A copy that finds the row in progress gets 409 idempotency_in_progress.
 *    A row whose claim is older than 60 seconds is abandoned (a v1 write runs
 *    for at most 30), and the next copy takes it over with a compare-and-set
 *    on `lockedAt`, so only one copy ever wins it.
 *  - When the request succeeds, the row stores the status and body, with any
 *    `secret` removed, and a retry replays them. When it fails, the row is
 *    deleted, so a corrected retry with the same key runs.
 *  - The same key with a different method, path or body is 409
 *    idempotency_mismatch.
 *  - A key lasts 24 hours from its claim. After that the same key is a new
 *    request. Expired rows are pruned for the credential whenever it claims a
 *    key, so the table stays at about one day of keys per token.
 *
 * Keys belong to one credential in one workspace. Runs inside the token's
 * tenant scope, through the tenant-scoped client.
 */
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { ApiV1Error } from "@/lib/api-v1/errors";

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_ABANDONED_MS = 60 * 1000;
export const IDEMPOTENCY_KEY_MAX = 255;

const IN_PROGRESS = "in_progress";
const COMPLETED = "completed";

/** JSON with object keys sorted, so key order in a retried body does not matter. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** SHA-256 of the method, path and canonical JSON body. */
export function requestHash(method: string, path: string, body: unknown): string {
  return createHash("sha256")
    .update(`${method.toUpperCase()} ${path}\n${JSON.stringify(canonical(body ?? null))}`)
    .digest("hex");
}

/** A copy of a response body with every `secret` key removed, at any depth. */
export function stripSecrets<T>(body: T): T {
  if (Array.isArray(body)) return body.map(stripSecrets) as T;
  if (body && typeof body === "object") {
    return Object.fromEntries(
      Object.entries(body as Record<string, unknown>)
        .filter(([key]) => !/(^|_)secret$/i.test(key))
        .map(([key, value]) => [key, stripSecrets(value)]),
    ) as T;
  }
  return body;
}

/** Checks the header value: 1 to 255 visible ASCII characters. */
export function parseIdempotencyKey(raw: string | null): string | null {
  if (raw === null) return null;
  if (raw.length < 1 || raw.length > IDEMPOTENCY_KEY_MAX || !/^[\x21-\x7e]+$/.test(raw)) {
    throw new ApiV1Error(
      "invalid_request",
      "invalid_idempotency_key",
      422,
      `Idempotency-Key must be 1 to ${IDEMPOTENCY_KEY_MAX} visible ASCII characters, with no spaces.`,
      "Idempotency-Key",
    );
  }
  return raw;
}

export type IdempotencyClaim =
  | { kind: "run"; rowId: string }
  | { kind: "replay"; status: number; body: unknown };

/**
 * Claims `key` for this request, or returns the stored response to replay.
 * Throws 409 when the key is in use by a running request or a different one.
 */
export async function claimIdempotencyKey(input: { credentialId: string; key: string; hash: string; now?: Date }): Promise<IdempotencyClaim> {
  const { tenantId } = requireTenant();
  const { credentialId, key, hash } = input;
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + IDEMPOTENCY_TTL_MS);

  await prisma.apiIdempotencyKey.deleteMany({ where: { credentialId, expiresAt: { lt: now }, NOT: { key } } });

  // Two passes at most: a row that expired or was abandoned is retaken once.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const inserted = await prisma.apiIdempotencyKey.createMany({
      data: [{ tenantId, credentialId, key, requestHash: hash, state: IN_PROGRESS, lockedAt: now, expiresAt }],
      skipDuplicates: true,
    });
    const row = await prisma.apiIdempotencyKey.findFirst({ where: { credentialId, key } });
    if (!row) continue; // Deleted between the insert and the read: try again.
    if (inserted.count === 1 && row.requestHash === hash && row.state === IN_PROGRESS && row.lockedAt.getTime() === now.getTime()) {
      return { kind: "run", rowId: row.id };
    }

    const expired = row.expiresAt.getTime() <= now.getTime();
    if (!expired && row.requestHash !== hash) {
      throw new ApiV1Error(
        "conflict",
        "idempotency_mismatch",
        409,
        "This Idempotency-Key was already used for a different request. Use a new key for a new request.",
        "Idempotency-Key",
      );
    }
    if (!expired && row.state === COMPLETED && row.responseStatus !== null) {
      return { kind: "replay", status: row.responseStatus, body: row.responseBody };
    }
    const abandoned = row.state === IN_PROGRESS && now.getTime() - row.lockedAt.getTime() > IDEMPOTENCY_ABANDONED_MS;
    if (!expired && !abandoned) {
      throw new ApiV1Error(
        "conflict",
        "idempotency_in_progress",
        409,
        "A request with this Idempotency-Key is still running. Retry after it finishes.",
        "Idempotency-Key",
      );
    }

    // Expired, or abandoned by a request that never finished: take it over.
    // The compare-and-set on lockedAt lets exactly one copy win.
    const taken = await prisma.apiIdempotencyKey.updateMany({
      where: { id: row.id, lockedAt: row.lockedAt, state: row.state },
      data: {
        requestHash: hash,
        state: IN_PROGRESS,
        lockedAt: now,
        expiresAt: expired ? expiresAt : row.expiresAt,
        responseStatus: null,
        responseBody: Prisma.DbNull,
      },
    });
    if (taken.count === 1) return { kind: "run", rowId: row.id };
    throw new ApiV1Error(
      "conflict",
      "idempotency_in_progress",
      409,
      "A request with this Idempotency-Key is still running. Retry after it finishes.",
      "Idempotency-Key",
    );
  }
  throw new ApiV1Error(
    "conflict",
    "idempotency_in_progress",
    409,
    "A request with this Idempotency-Key is still running. Retry after it finishes.",
    "Idempotency-Key",
  );
}

/** Stores the finished response on the claimed row, without secrets. */
export async function completeIdempotencyKey(rowId: string, status: number, body: unknown): Promise<void> {
  await prisma.apiIdempotencyKey.updateMany({
    where: { id: rowId, state: IN_PROGRESS },
    data: { state: COMPLETED, responseStatus: status, responseBody: stripSecrets(body) as Prisma.InputJsonValue },
  });
}

/** Frees the key after a failed request, so a corrected retry can run. */
export async function releaseIdempotencyKey(rowId: string): Promise<void> {
  await prisma.apiIdempotencyKey.deleteMany({ where: { id: rowId, state: IN_PROGRESS } });
}
