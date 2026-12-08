/**
 * The seam between this codebase and whatever error monitor is configured.
 *
 * Nothing outside instrumentation.ts imports the Sentry SDK. instrumentation.ts
 * loads it only when a DSN exists and then calls `registerCapture`; until that
 * happens `reportError` is a no-op that costs one null check. That is what
 * makes an absent DSN genuinely free rather than merely quiet: with no DSN the
 * package is never imported, no transport is constructed, no queue exists, and
 * nothing can fail.
 *
 * The indirection also keeps the SDK out of the 344 modules that call
 * logError, so swapping monitors later touches one file.
 */
import { currentRequestSignal, currentTenantSignal } from "./ambient";
import { redactPath } from "./redact";

export interface CaptureContext {
  /** Route or operation name, e.g. "POST /api/estimates". */
  route?: string;
  level?: "error" | "warning";
  tags?: Record<string, string>;
}

export type CaptureFn = (
  error: unknown,
  context: CaptureContext & { tags: Record<string, string>; userId?: string },
) => string | undefined;

let capture: CaptureFn | null = null;

/** Called by instrumentation.ts once the SDK is initialised. */
export function registerCapture(fn: CaptureFn): void {
  capture = fn;
}

/** Test seam. Also used to prove the unconfigured path stays unconfigured. */
export function resetCapture(): void {
  capture = null;
}

export function monitoringActive(): boolean {
  return capture !== null;
}

/**
 * The identity attached to every event.
 *
 * Tenant travels as an OPAQUE ID and never as a name. A tenant name is the
 * customer's company name, which is the one field a third-party monitoring
 * account has no business holding. The id resolves to a name only inside this
 * product's own database.
 */
export function currentTags(route?: string): Record<string, string> {
  const tags: Record<string, string> = {};
  const request = currentRequestSignal();
  const tenant = currentTenantSignal();

  if (request?.requestId) tags.request_id = request.requestId;
  const resolvedRoute = route ?? request?.route;
  if (resolvedRoute) {
    tags.route = resolvedRoute.startsWith("/")
      ? redactPath(resolvedRoute)
      : resolvedRoute;
  }
  if (tenant?.tenantId) tags.tenant_id = tenant.tenantId;
  if (tenant?.role) tags.role = tenant.role;

  return tags;
}

/**
 * Forwards an error to the configured monitor. Returns the monitor's event id
 * when one was produced, so a caller can surface it as a support reference.
 *
 * Never throws. A monitoring failure must not turn a handled 500 into an
 * unhandled one.
 */
export function reportError(error: unknown, context: CaptureContext = {}): string | undefined {
  if (!capture) return undefined;
  try {
    return capture(error, {
      ...context,
      tags: { ...currentTags(context.route), ...(context.tags ?? {}) },
      userId: currentTenantSignal()?.userId,
    });
  } catch {
    return undefined;
  }
}
