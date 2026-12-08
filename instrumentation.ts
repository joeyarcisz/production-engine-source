/**
 * Server-side error monitoring. The ONLY module in this codebase that imports
 * the Sentry SDK.
 *
 * Everything is behind the DSN gate (lib/observability/config.ts). With
 * SENTRY_DSN unset, `register()` reaches no import, the package is never
 * loaded, no transport is constructed, and `reportError` stays the null check
 * it is at module load. That is CI's configuration and the owner's current
 * state, so it is the path that has to be boring.
 *
 * DELIBERATELY NOT USING `withSentryConfig` in next.config.ts. The build
 * plugin buys source-map upload, a tunnel route, and release creation, all of
 * which need an org, a project, and an auth token the owner does not have yet.
 * It would also make the build with a DSN structurally different from the
 * build without one, so CI (no DSN) would never exercise the path production
 * runs. Capture does not need it: Next calls `onRequestError` for every
 * server-side error, which is the documented hook the SDK's own
 * `captureRequestError` is built for. When the owner provisions an account and
 * wants readable stack traces, adding the plugin is a separate, reviewable
 * change.
 */
import type { Instrumentation } from "next";
import { logError } from "./lib/logger";
import { baseOptions, serverDsn, serverMonitoringEnabled } from "./lib/observability/config";
import { currentTags, registerCapture } from "./lib/observability/monitoring";
import { getRequestId } from "./lib/observability/request-context";
import { newRequestId, requestIdFromHeaders } from "./lib/observability/request-id";

type SentryModule = typeof import("@sentry/nextjs");

let sentry: SentryModule | null = null;

/**
 * `@sentry/nextjs` resolves to a CommonJS build under the `node` condition.
 * How many of its exports survive as named ESM bindings depends on the loader:
 * Next's bundler exposes all of them, while raw Node ESM relies on static
 * analysis and misses some, leaving them only on `default`. Picking whichever
 * object actually carries `captureException` makes this work under both, which
 * is what lets tests/platform/observability-capture.test.ts exercise the real
 * wiring instead of a mock of it.
 */
function resolveSentry(mod: SentryModule): SentryModule {
  const namespace = mod as unknown as Record<string, unknown> & { default?: unknown };
  if (typeof namespace.captureException === "function") return mod;
  const fallback = namespace.default as Record<string, unknown> | undefined;
  if (fallback && typeof fallback.captureException === "function") {
    return fallback as unknown as SentryModule;
  }
  return mod;
}

export async function register(): Promise<void> {
  // FIRST, and deliberately above every early return below. This installs the
  // metered AI provider that enforces the AI spend gate
  // (lib/ai/provider.ts). It has to happen here rather than in a shared import
  // because the AI call sites do not share one: they each call the AI SDK
  // with a bare model id and rely on the SDK's default provider, so setting
  // that provider once at boot is what makes the ceiling unbypassable.
  //
  // If this sat after the Sentry gates it would never run without a DSN, which
  // is CI's configuration and the owner's current state: the ceiling would be
  // armed only on a monitored deployment. Node runtime only: the spend guard
  // reaches Prisma, which cannot load on the Edge runtime.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { installMeteredAiProvider } = await import("./lib/ai/provider");
    installMeteredAiProvider();
  }

  if (!serverMonitoringEnabled()) return;

  const dsn = serverDsn();
  if (!dsn) return;

  const runtime = process.env.NEXT_RUNTIME;
  if (runtime !== "nodejs" && runtime !== "edge") return;

  const Sentry: SentryModule = resolveSentry(await import("@sentry/nextjs"));

  Sentry.init({
    ...baseOptions(dsn),
    integrations: (defaults) =>
      defaults.filter(
        (integration) =>
          // Console breadcrumbs would re-capture the structured log lines,
          // which is how a redacted message gets a second, unredacted copy
          // attached to the same event.
          integration.name !== "Console" &&
          integration.name !== "Breadcrumbs" &&
          // Local variables are the request's own data by definition.
          integration.name !== "LocalVariables" &&
          // Release health. It sends a "session" envelope per process on top
          // of every error, which is telemetry the owner did not ask for and
          // a second data flow to reason about. Errors are the signal here.
          integration.name !== "ProcessSession",
      ),
  });

  sentry = Sentry;

  registerCapture((error, context) => {
    return Sentry.withScope((scope) => {
      scope.setLevel(context.level === "warning" ? "warning" : "error");
      for (const [key, value] of Object.entries(context.tags)) {
        scope.setTag(key, value);
      }
      // The one identity field: our own opaque user id. The scrubber drops
      // email, username, and IP even if something else sets them.
      if (context.userId) scope.setUser({ id: context.userId });
      return Sentry.captureException(error);
    });
  });
}

/**
 * Next calls this for every uncaught server-side error: RSC renders, route
 * handlers, and the proxy. Route handlers that catch their own error and
 * return a 500 body never reach here, which is why lib/logger.ts reports too.
 *
 * `error.digest` is the reference the user sees on an error page (Next
 * generates it and passes it to error.tsx). Tagging the event with it is what
 * lets the owner paste a digest from a support email into the monitor's search
 * and land on the event.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest?: unknown }).digest ?? "")
      : "";

  // The header first, and it is not a nicety. onRequestError does NOT reliably
  // run inside the request's AsyncLocalStorage scope: a page that throws before
  // it reaches a tenant seam never entered one. Measured on 2026-07-31, every
  // failure on /app/system/status-probe logged a freshly minted id while the
  // response carried the proxy's, so the id a caller could quote matched
  // nothing. proxy.ts writes the same value to the request headers and the
  // response, so reading it here makes the two agree by construction. The scope
  // lookup stays as the fallback for anything the proxy matcher skips.
  const requestId =
    requestIdFromHeaders(request.headers) ?? getRequestId() ?? newRequestId();

  logError(
    {
      route: context.routePath || request.path || "unknown",
      method: request.method,
      requestId,
      routeType: context.routeType,
      routerKind: context.routerKind,
      ...(digest ? { digest } : {}),
    },
    error,
    // This hook forwards to the monitor itself, below, with the route
    // metadata and digest attached. Letting logError report too would send
    // every uncaught error twice.
    { report: false },
  );

  if (!sentry) return;

  try {
    sentry.withScope((scope) => {
      const tags = currentTags(context.routePath);
      for (const [key, value] of Object.entries(tags)) scope.setTag(key, value);
      scope.setTag("request_id", requestId);
      if (digest) scope.setTag("digest", digest);
      scope.setTag("route_type", context.routeType);
      return sentry?.captureRequestError(error, request, context);
    });
  } catch {
    // A monitoring failure must never escalate the request's own failure.
  }
};
