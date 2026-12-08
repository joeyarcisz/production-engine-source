/**
 * What the health endpoint is allowed to say, as pure functions.
 *
 * Separated from app/api/health/route.ts so the contract can be asserted by
 * value in tests/platform/health-endpoint.test.ts rather than by grepping the
 * route's source. The route is then only plumbing: run two queries, call these.
 */

export type DatabaseState = "ok" | "unreachable";
export type MigrationState = "ok" | "pending" | "failed" | "unknown";

/**
 * The entire public response. Every field is a closed enum or a timestamp.
 *
 * Deliberately absent: hostname, connection string, driver error text, table
 * or column names, migration names, row counts, and version numbers. An
 * unauthenticated caller learns whether the service is up, and nothing that
 * helps them attack it. The underlying error goes to the server log with the
 * request id, where the owner can read it.
 */
export interface HealthReport {
  status: "ok" | "degraded";
  database: DatabaseState;
  migrations: MigrationState;
  checkedAt: string;
}

/**
 * `broken` counts migration rows that were rolled back or that started and
 * never finished. That is a half-applied schema: the deploy reported success
 * and the database disagrees, which is the state worth waking someone for.
 *
 * Fewer applied than the build expects means the code is ahead of the schema,
 * so `prisma migrate deploy` did not run or ran against another database.
 * MORE applied is normal mid-rollout while an older instance is still serving,
 * and is not an alert.
 */
export function classifyMigrations(
  applied: number,
  broken: number,
  expected: number | null,
): MigrationState {
  if (!Number.isFinite(applied) || !Number.isFinite(broken)) return "unknown";
  // "failed" does not need the expected count, so a build that could not
  // supply one still reports the state worth waking someone for.
  if (broken > 0) return "failed";
  if (expected === null) return "ok";
  if (applied < expected) return "pending";
  return "ok";
}

/**
 * `unknown` is not a failure. It means the migration bookkeeping could not be
 * read while the database itself answered, which is true of a fresh database
 * and of a role without visibility on the table. Neither is an outage, and
 * paging on it would train the owner to ignore the endpoint.
 */
export function buildHealthReport(
  database: DatabaseState,
  migrations: MigrationState,
  now: Date = new Date(),
): { report: HealthReport; httpStatus: number } {
  const healthy =
    database === "ok" && migrations !== "failed" && migrations !== "pending";

  return {
    report: {
      status: healthy ? "ok" : "degraded",
      database,
      migrations,
      checkedAt: now.toISOString(),
    },
    // Monitors that only read the status line get the same answer.
    httpStatus: healthy ? 200 : 503,
  };
}
