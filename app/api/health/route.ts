/**
 * Public health endpoint for external uptime monitoring.
 *
 * The product's other failure signals are pull: someone has to open Vercel
 * Logs, or an error has to happen while a user is watching. This is the push
 * signal a monitor can poll, and it catches the failure error reporting cannot
 * see at all, which is the app being unable to reach its database while nobody
 * is using it.
 *
 * The response contract, and the reasoning about what it may not say, lives in
 * lib/observability/health.ts. This file is plumbing: two queries, then that.
 */
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { expectedMigrationCount } from "@/lib/observability/migration-manifest";
import {
  buildHealthReport,
  classifyMigrations,
  type DatabaseState,
  type MigrationState,
} from "@/lib/observability/health";

// Never cached, never prerendered: a cached health check is not a health check.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const ROUTE = "GET /api/health";

interface MigrationRow {
  applied: bigint | number;
  broken: bigint | number;
}

/**
 * Reads Prisma's own bookkeeping table.
 *
 * `$queryRaw` is not a model operation, so the tenant-scoping extension in
 * lib/prisma.ts does not intercept it and this needs no tenant scope. That is
 * also why this route can use the scoped client rather than the unscoped one,
 * which scripts/check-tenancy.mjs forbids outside its allowlist.
 */
async function readMigrationState(): Promise<MigrationState> {
  const rows = await prisma.$queryRaw<MigrationRow[]>`
    SELECT
      COUNT(*) FILTER (
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
      ) AS applied,
      COUNT(*) FILTER (
        WHERE rolled_back_at IS NOT NULL OR finished_at IS NULL
      ) AS broken
    FROM _prisma_migrations
  `;

  const row = rows[0];
  if (!row) return "unknown";

  return classifyMigrations(
    Number(row.applied),
    Number(row.broken),
    expectedMigrationCount(),
  );
}

export async function GET() {
  let database: DatabaseState = "ok";
  let migrations: MigrationState = "unknown";

  try {
    migrations = await readMigrationState();
  } catch (error) {
    // If the migrations table cannot be read, the useful next question is
    // whether the database answers at all.
    try {
      await prisma.$queryRaw`SELECT 1`;
      // Reachable, but its migration bookkeeping is not. Either the table is
      // absent (never migrated) or the role cannot see it. Not an outage.
      migrations = "unknown";
    } catch {
      database = "unreachable";
    }
    logError({ route: ROUTE, phase: "database" }, error);
  }

  const { report, httpStatus } = buildHealthReport(database, migrations);

  return Response.json(report, {
    status: httpStatus,
    headers: { "cache-control": "no-store, max-age=0" },
  });
}
