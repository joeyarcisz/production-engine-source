/**
 * How many migrations THIS build expects the database to have.
 *
 * Computed in next.config.ts by counting prisma/migrations at build time and
 * inlined as PE_EXPECTED_MIGRATIONS. Neither a runtime directory read nor a
 * checked-in constant works here:
 *
 *   - prisma/migrations is not traced into the serverless bundle, so readdir
 *     throws on Vercel and the health check would report "unknown" in exactly
 *     the environment it exists to watch.
 *   - A hand-maintained constant drifts. It was one, and main added two
 *     migrations while this branch was open, so CI failed on a number rather
 *     than on a defect. With several agents landing migrations in parallel it
 *     would be a standing merge conflict and a standing false alarm.
 *
 * Deriving it at build time makes the number correct by construction: it is
 * whatever the build itself shipped, with nothing to remember and nothing to
 * keep in sync.
 */

/**
 * Returns null when the count is unavailable, which is the case in unit tests
 * and any process that did not go through next build. Callers treat null as
 * "cannot judge pending" rather than guessing, so an unknown never reads as a
 * failure.
 */
export function expectedMigrationCount(): number | null {
  const raw = Number(process.env.PE_EXPECTED_MIGRATIONS);
  return Number.isInteger(raw) && raw > 0 ? raw : null;
}
