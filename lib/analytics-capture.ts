/**
 * PostHog capture delivery with no workspace machinery, so tenant-free code
 * (the public estimator's JEV gate) can record events without reaching tenant
 * scope. lib/server-analytics.ts adds the ambient workspace facts and calls
 * this. With no key configured, or outside production, it is a silent no-op.
 */
import { analyticsDistinctId, sanitizeAnalyticsEvent } from "./analytics-content-policy";
import { after } from "next/server";
import { shouldEmitServerAnalytics } from "./analytics-environment";

function posthogApiKey(): string | undefined {
  return process.env.POSTHOG_KEY ?? process.env.NEXT_PUBLIC_POSTHOG_KEY;
}

function posthogHost(): string {
  return process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";
}

/**
 * Fire-and-forget capture POST. Never throws and never leaves a rejected
 * promise for the caller: network and serialization failures are swallowed
 * so analytics can never affect a request's outcome.
 */
export function postCapture(
  event: string,
  distinctId: string,
  properties: Record<string, unknown>,
): void {
  // A key in the shell used to be the whole gate, so any route exercised
  // under `npm run dev` wrote into the live project. VERCEL_ENV is undefined
  // on a developer machine and excludes preview deployments too.
  if (!shouldEmitServerAnalytics(process.env.VERCEL_ENV)) return;

  const apiKey = posthogApiKey();
  if (!apiKey) return;
  const safe = sanitizeAnalyticsEvent(event, properties);
  if (!safe) return;
  try {
    const delivery = fetch(`${posthogHost()}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        event,
        distinct_id: analyticsDistinctId(distinctId),
        properties: {
          ...safe.properties,
          product: "production-engine",
          surface: "server",
          // Stamped so a dashboard can filter `environment = "production"`
          // and still see server events. posthog-js registers this as a
          // super-property and gets it for free; this shim posts to the
          // capture API directly, so nothing adds it unless we do. Last in
          // the object so it stays authoritative over a caller property.
          environment: process.env.VERCEL_ENV ?? "unknown",
        },
        timestamp: new Date().toISOString(),
      }),
    }).catch(() => {
      // best-effort delivery, swallow network failures
    });
    // A serverless function is frozen the moment its response is sent, and a
    // fetch nobody waits for is frozen with it. Register the delivery with the
    // request so the runtime keeps the function alive until it lands; outside
    // a request scope (a script, a test) `after` throws and the fetch simply
    // proceeds on its own.
    try {
      after(delivery);
    } catch {
      // not inside a request: nothing to hand the promise to
    }
  } catch {
    // swallow synchronous failures too (never affect the caller's outcome)
  }
}
