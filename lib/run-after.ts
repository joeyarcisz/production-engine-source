import { after } from "next/server";
import { logError } from "@/lib/logger";

/**
 * Wrap `after()` so it falls back to direct execution when invoked
 * outside a request scope (test runners, scripts, scheduled tasks).
 *
 * In production paths called from a Route Handler, this behaves
 * identically to `after()`: work runs out-of-band, response returns
 * immediately. In tests where the route handler is invoked directly
 * without a request scope, `after` throws; the catch block then runs
 * the work inline so behavior + side effects are still observable.
 *
 * Errors from the work itself are caught and logged via the
 * structured logger so a failed background task doesn't cascade into
 * a failed primary response, but the failure is still searchable in
 * Vercel Logs instead of being silently dropped.
 */
export function runAfter(work: () => Promise<unknown>): void {
  try {
    after(async () => {
      await work().catch((e) => logError({ route: "runAfter" }, e));
    });
  } catch {
    // Outside a request scope: run inline. Don't await; let it run
    // detached. Errors are caught below.
    void work().catch((e) => logError({ route: "runAfter" }, e));
  }
}
