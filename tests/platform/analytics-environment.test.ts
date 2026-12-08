/**
 * Local traffic must never reach the production PostHog project.
 *
 * Measured, not hypothetical. Project 399034 received `growth_landing_view`
 * events from `localhost:3222` and `localhost:54359` on 2026-08-06, counted
 * as genuine landing-page traffic in every insight built on that project.
 *
 * There was no environment gate on any of the three emitters. The growth path
 * is the one that leaked and the one that needed no configuration to do it:
 * `GrowthAnalytics` falls back to a hardcoded production project key, so
 * `npm run dev` with an empty environment still reached the live project.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  isLocalAnalyticsHost,
  shouldEmitClientAnalytics,
  shouldEmitServerAnalytics,
} from "../../lib/analytics-environment";
import { trackServerEvent } from "../../lib/server-analytics";

test("loopback hostnames are never production", () => {
  for (const host of ["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]) {
    assert.equal(isLocalAnalyticsHost(host), true, host);
  }
});

test("LAN addresses used when testing from a phone are never production", () => {
  for (const host of ["192.168.1.42", "10.0.0.7", "172.16.0.3", "172.31.255.254"]) {
    assert.equal(isLocalAnalyticsHost(host), true, host);
  }
});

test("public addresses that merely start with 172 are not treated as private", () => {
  assert.equal(isLocalAnalyticsHost("172.32.0.1"), false);
  assert.equal(isLocalAnalyticsHost("172.15.0.1"), false);
});

test("preview deployments and Bonjour aliases are never production", () => {
  assert.equal(
    isLocalAnalyticsHost("production-engine-k2i09liht-joeyarcisz.vercel.app"),
    true,
  );
  assert.equal(isLocalAnalyticsHost("joeys-mac.local"), true);
});

test("the live hostnames are production", () => {
  assert.equal(isLocalAnalyticsHost("production-engine.com"), false);
  assert.equal(isLocalAnalyticsHost("www.production-engine.com"), false);
});

test("a missing hostname fails closed", () => {
  assert.equal(isLocalAnalyticsHost(null), true);
  assert.equal(isLocalAnalyticsHost(undefined), true);
  assert.equal(isLocalAnalyticsHost("   "), true);
});

/**
 * The exact regression: a landing-page view served from `npm run dev`, with
 * no environment variables set at all, which is how the observed localhost
 * events were produced.
 */
test("a local dev landing page emits nothing, even with no env configured", () => {
  assert.equal(
    shouldEmitClientAnalytics({ hostname: "localhost", vercelEnv: undefined }),
    false,
  );
  assert.equal(
    shouldEmitClientAnalytics({ hostname: "127.0.0.1", vercelEnv: undefined }),
    false,
  );
});

test("a preview deployment emits nothing, by hostname or by declared env", () => {
  assert.equal(
    shouldEmitClientAnalytics({
      hostname: "production-engine-abc123.vercel.app",
      vercelEnv: "preview",
    }),
    false,
  );
  // A preview served from a custom domain: the hostname looks fine, so the
  // declared environment is the only thing that catches it.
  assert.equal(
    shouldEmitClientAnalytics({
      hostname: "staging.production-engine.com",
      vercelEnv: "preview",
    }),
    false,
  );
});

/**
 * NEXT_PUBLIC_VERCEL_ENV only exists when the project exposes system
 * environment variables. Requiring it would silently kill live analytics on a
 * project with that setting off, so an absent value must still emit from a
 * production hostname.
 */
test("production still emits when NEXT_PUBLIC_VERCEL_ENV is not exposed", () => {
  assert.equal(
    shouldEmitClientAnalytics({
      hostname: "production-engine.com",
      vercelEnv: undefined,
    }),
    true,
  );
  assert.equal(
    shouldEmitClientAnalytics({
      hostname: "www.production-engine.com",
      vercelEnv: "production",
    }),
    true,
  );
});

/**
 * A dashboard filtering `environment = "production"` drops any event that
 * carries no such property, so an untagged server event is invisible rather
 * than merely unlabelled. posthog-js registers it as a super-property and
 * gets it for free; this shim posts to the capture API directly.
 */
test("server events carry the deployment environment", async () => {
  const originalEnv = process.env.VERCEL_ENV;
  const originalKey = process.env.POSTHOG_KEY;
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];

  process.env.VERCEL_ENV = "production";
  process.env.POSTHOG_KEY = "phc_test";
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    calls.push(String(init.body));
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch;

  try {
    trackServerEvent("api_mutation", { distinctId: "user_1" });
    // capture() is fire-and-forget; the fetch call itself is synchronous.
    assert.equal(calls.length, 1);
    const payload = JSON.parse(calls[0]);
    assert.equal(payload.properties.environment, "production");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv;
    if (originalKey === undefined) delete process.env.POSTHOG_KEY;
    else process.env.POSTHOG_KEY = originalKey;
  }
});

test("the stamped environment is authoritative over a caller property", async () => {
  const originalEnv = process.env.VERCEL_ENV;
  const originalKey = process.env.POSTHOG_KEY;
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];

  process.env.VERCEL_ENV = "production";
  process.env.POSTHOG_KEY = "phc_test";
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    calls.push(String(init.body));
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch;

  try {
    trackServerEvent("api_mutation", { distinctId: "user_1" }, {
      environment: "staging",
    });
    const payload = JSON.parse(calls[0]);
    assert.equal(payload.properties.environment, "production");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv;
    if (originalKey === undefined) delete process.env.POSTHOG_KEY;
    else process.env.POSTHOG_KEY = originalKey;
  }
});

test("the server gate emits only on a production deployment", () => {
  assert.equal(shouldEmitServerAnalytics("production"), true);
  assert.equal(shouldEmitServerAnalytics("preview"), false);
  assert.equal(shouldEmitServerAnalytics("development"), false);
  // A developer machine, where VERCEL_ENV is unset.
  assert.equal(shouldEmitServerAnalytics(undefined), false);
  assert.equal(shouldEmitServerAnalytics(""), false);
  assert.equal(shouldEmitServerAnalytics("Production"), false);
});
