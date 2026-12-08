/**
 * Structured server-side logger. The single logging pattern in this codebase:
 * 344 modules import it, and nothing else writes application logs.
 *
 * Outputs one JSON object per line to stdout/stderr so Vercel Logs captures
 * route, method, timestamp, and error details in a searchable format.
 *
 * Two fields every line carries, added 2026-07-31 alongside error monitoring:
 *
 *   requestId  the per-request correlation id minted at the edge (proxy.ts)
 *              and echoed on the x-request-id response header. It is the same
 *              value the monitoring event carries as its `request_id` tag, so
 *              a reported error resolves to the exact log lines of the request
 *              that produced it. Absent (rather than invented) when the call
 *              site is outside a request seam, because a fabricated id would
 *              make an untraceable line look traceable.
 *   tenantId   from the ambient tenant scope, so a customer-specific failure
 *              is filterable without reading the message.
 *
 * logError also forwards to the configured error monitor. It has to: most API
 * routes CATCH their error and return a 500 body, so Next's onRequestError
 * hook never sees them and the catch block is the only place that knows.
 */
import { currentRequestSignal, currentTenantSignal } from "./observability/ambient";
import { reportError } from "./observability/monitoring";

interface LogContext {
  route: string;
  method?: string;
  userId?: string;
  [key: string]: unknown;
}

function formatError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack };
  }
  return { message: String(error) };
}

/**
 * Correlation fields, resolved per call.
 *
 * Both come through lib/observability/ambient.ts rather than by importing the
 * modules that hold them. That module explains why: this logger must reach
 * neither the tenant machinery (the public marketing estimator imports it and
 * has to stay structurally unable to reach tenant scope) nor
 * `node:async_hooks` (lib modules shared between API routes and client
 * components get merged into one chunk, and a Node built-in there fails the
 * client build).
 *
 * Never throws: a log line is often the last thing a failing request does, and
 * a logger that throws inside a catch block replaces a diagnosable 500 with an
 * undiagnosable one.
 */
function ambient(): { requestId?: string; tenantId?: string } {
  try {
    return {
      requestId: currentRequestSignal()?.requestId,
      tenantId: currentTenantSignal()?.tenantId,
    };
  } catch {
    return {};
  }
}

export interface LogErrorOptions {
  /**
   * Set false when the caller reports the error to the monitor itself.
   * instrumentation.ts is the only such caller: Next's onRequestError hook
   * already forwards the error with its route metadata and digest, and the
   * event would otherwise arrive twice.
   */
  report?: boolean;
}

export function logError(
  context: LogContext,
  error: unknown,
  options: LogErrorOptions = {},
) {
  const { requestId, tenantId } = ambient();
  const entry = {
    level: "error",
    ts: new Date().toISOString(),
    ...(requestId ? { requestId } : {}),
    ...(tenantId ? { tenantId } : {}),
    ...context,
    error: formatError(error),
  };
  console.error(JSON.stringify(entry));

  // Vercel Logs is only read when someone already suspects a problem. This is
  // the part that reaches out. No-op until a DSN is configured.
  if (options.report !== false) {
    reportError(error, { route: context.route, level: "error" });
  }
}

export function logWarn(context: LogContext, message: string) {
  const { requestId, tenantId } = ambient();
  const entry = {
    level: "warn",
    ts: new Date().toISOString(),
    ...(requestId ? { requestId } : {}),
    ...(tenantId ? { tenantId } : {}),
    ...context,
    message,
  };
  console.warn(JSON.stringify(entry));
}

export function logInfo(context: LogContext, message: string) {
  const { requestId, tenantId } = ambient();
  const entry = {
    level: "info",
    ts: new Date().toISOString(),
    ...(requestId ? { requestId } : {}),
    ...(tenantId ? { tenantId } : {}),
    ...context,
    message,
  };
  console.log(JSON.stringify(entry));
}

/**
 * The correlation id to hand a user when a request fails, or undefined outside
 * a request seam. Rendered as a support reference; the owner greps the same
 * value in Vercel Logs or searches `request_id` in the monitor.
 *
 * Resolved through ambient rather than re-exported from the module that owns
 * the storage, for the same reason the fields above are: a re-export is an
 * import edge, and that edge put `node:async_hooks` in the browser bundle.
 */
export function supportReference(): string | undefined {
  return currentRequestSignal()?.requestId;
}
