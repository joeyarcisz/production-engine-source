// Rate limiting for the MARKETING estimator stack (app/api/estimates/ai).
// That stack is structurally banned from the tenant-scoped Prisma client
// (tests/platform/marketing-estimator-isolation.test.ts), so this helper
// mirrors lib/rate-limit.ts semantics against the same "ApiRateLimit" table
// over the sanctioned raw pg.Pool path (the lib/estimator-kb pattern).
// Fail-open by design: a rate-limit outage must never take generation down.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { headers } from "next/headers";
import { assertLocalDevelopmentDatabase } from "@/lib/development-database";
import { logError } from "@/lib/logger";

let pool: pg.Pool | null = null;

function getPool(): pg.Pool {
  if (!pool) {
    const url = process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("No POSTGRES_URL found");
    assertLocalDevelopmentDatabase();
    pool = new pg.Pool({ connectionString: url, max: 3 });
  }
  return pool;
}

// Same trust rationale as lib/rate-limit.ts getClientIp: on Vercel,
// x-real-ip / the first XFF value are normalized and trustworthy.
async function getClientIp(): Promise<string> {
  const headerStore = await headers();
  return (
    headerStore.get("x-real-ip") ||
    headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export interface MarketingRateLimit {
  action: string;
  windowMs: number;
  maxRequests: number;
}

/**
 * Per-IP limit over the shared ApiRateLimit ledger. Returns a 429 Response
 * when over the limit, null when the request may proceed (including on any
 * infrastructure error: fail-open).
 */
export async function marketingRateLimitGuard(
  config: MarketingRateLimit,
  message: string,
): Promise<Response | null> {
  try {
    const ip = await getClientIp();
    const db = getPool();
    const windowStart = new Date(Date.now() - config.windowMs);
    const counted = await db.query(
      'SELECT COUNT(*)::int AS n FROM "ApiRateLimit" WHERE "ip" = $1 AND "action" = $2 AND "createdAt" >= $3',
      [ip, config.action, windowStart],
    );
    const n: number = counted.rows[0]?.n ?? 0;
    if (n >= config.maxRequests) {
      return new Response(message, {
        status: 429,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Retry-After": String(Math.ceil(config.windowMs / 1000)),
        },
      });
    }
    await db.query(
      'INSERT INTO "ApiRateLimit" ("id", "ip", "action", "createdAt") VALUES ($1, $2, $3, NOW())',
      [randomUUID(), ip, config.action],
    );
    return null;
  } catch (error) {
    logError({ route: "lib/marketing-rate-limit.guard" }, error);
    return null;
  }
}

/**
 * Count of ledger rows for an action since UTC midnight, across ALL IPs
 * (the global daily budget). Returns 0 on any error: fail-open.
 */
export async function marketingGlobalDailyCount(action: string): Promise<number> {
  try {
    const db = getPool();
    const now = new Date();
    const utcMidnight = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const counted = await db.query(
      'SELECT COUNT(*)::int AS n FROM "ApiRateLimit" WHERE "action" = $1 AND "createdAt" >= $2',
      [action, utcMidnight],
    );
    return counted.rows[0]?.n ?? 0;
  } catch (error) {
    logError({ route: "lib/marketing-rate-limit.globalCount" }, error);
    return 0;
  }
}
