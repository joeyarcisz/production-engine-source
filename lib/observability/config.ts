/**
 * The DSN gate.
 *
 * Error monitoring is entirely optional in this product. No account is
 * provisioned, CI has no DSN, and `next dev` must stay silent. Everything
 * downstream asks this module whether to do anything at all, and when the
 * answer is no the SDK is never even imported: see instrumentation.ts, which
 * only reaches `await import("@sentry/nextjs")` inside the gate.
 *
 * Pure and SDK-free so tests can prove the no-DSN path without the package
 * installed or configured.
 */
import { scrubEvent, type ScrubbableEvent } from "./scrub";

/** Server-side DSN. Never exposed to the browser. */
export function serverDsn(): string | undefined {
  return process.env.SENTRY_DSN || undefined;
}

/**
 * Browser DSN. Separate variable on purpose: a DSN inlined into the client
 * bundle is public, so turning on server monitoring must not silently start
 * shipping a browser SDK to every visitor.
 */
export function clientDsn(): string | undefined {
  return process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;
}

/**
 * Emitting is opt-in twice over: a DSN must exist, and the process must be a
 * real deployment. `next dev` therefore stays silent even if a DSN leaks into
 * .env.local. PE_MONITORING_FORCE exists so the transport can be proven in a
 * test against a local sink without a deployment.
 */
export function emissionAllowed(): boolean {
  if (process.env.PE_MONITORING_FORCE === "1") return true;
  return process.env.NODE_ENV === "production";
}

export function serverMonitoringEnabled(): boolean {
  return Boolean(serverDsn()) && emissionAllowed();
}

export function clientMonitoringEnabled(): boolean {
  return Boolean(clientDsn()) && emissionAllowed();
}

/** Build identity, so an event points at the commit that produced it. */
export function release(): string | undefined {
  return (
    process.env.SENTRY_RELEASE ||
    process.env.NEXT_PUBLIC_SENTRY_RELEASE ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
    undefined
  );
}

export function environment(): string {
  return (
    process.env.SENTRY_ENVIRONMENT ||
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ||
    process.env.VERCEL_ENV ||
    process.env.NODE_ENV ||
    "development"
  );
}

/**
 * Options every runtime shares.
 *
 * `tracesSampleRate: 0` is a data decision, not a cost one. Performance spans
 * carry full URLs with query strings and, on the server, database statements.
 * None of that survives the scrubber anyway, so collecting it would only move
 * customer data closer to the wire. Errors are the signal this product needs.
 */
export function baseOptions(dsn: string) {
  return {
    dsn,
    release: release(),
    environment: environment(),
    /** Never let the SDK attach IPs, cookies, or request bodies on its own. */
    sendDefaultPii: false,
    tracesSampleRate: 0,
    profilesSampleRate: 0,
    /** Bounded so a huge error string cannot smuggle a payload out. */
    maxValueLength: 2048,
    maxBreadcrumbs: 20,
    /**
     * The last line of defence, applied to every event and every runtime.
     * Generic so it preserves whichever event type the SDK hands it, which is
     * what lets a scrubber that imports no SDK types sit in `beforeSend`.
     */
    beforeSend: <T extends ScrubbableEvent>(event: T): T | null => scrubEvent(event),
    /** No transactions are produced at sample rate 0; drop any that appear. */
    beforeSendTransaction: () => null,
  };
}
