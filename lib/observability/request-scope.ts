/**
 * Enters the correlation-id scope at a request seam.
 *
 * Kept apart from request-context.ts because this module imports
 * `next/headers`, which only resolves inside a Next request. The seams
 * (lib/route-tenant.ts, lib/page-tenant.ts) call this; unit tests import the
 * storage directly and never pay for the framework.
 */
import { headers } from "next/headers";
import {
  getRequestContext,
  runWithRequestContext,
} from "./request-context";
import {
  REQUEST_ID_HEADER,
  newRequestId,
  normalizeRequestId,
} from "./request-id";

/**
 * Runs `fn` with the request's correlation id in scope.
 *
 * Reuses the id proxy.ts minted, which is also the one echoed on the
 * x-request-id response header, so what a user quotes matches what the logs
 * and the monitoring event carry.
 *
 * Re-entrant: a page that resolves its tenant context and then runs a nested
 * scope keeps the id it already has. Falls back to a fresh id when the header
 * is missing (a route outside the proxy matcher, or a unit test), which still
 * ties that request's own log lines together.
 *
 * Never throws. This wraps the auth seam of 470 API routes, so a failure here
 * would be a product outage in exchange for a log field.
 */
export async function withRequestScope<T>(fn: () => T | Promise<T>): Promise<T> {
  if (getRequestContext()) return fn();

  let requestId: string | null = null;
  try {
    requestId = normalizeRequestId((await headers()).get(REQUEST_ID_HEADER));
  } catch {
    requestId = null;
  }

  return runWithRequestContext({ requestId: requestId ?? newRequestId() }, fn);
}
