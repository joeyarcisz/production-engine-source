/**
 * The unconfigured path, which is the one that actually ships today.
 *
 * The owner has not provisioned a monitoring account, CI has no DSN, and local
 * dev must stay silent. A monitoring integration that crashes, spams, or
 * blocks when unconfigured is worse than having none, so "no DSN" is not a
 * degraded mode to be tolerated: it is the default the product runs in and it
 * has to be provably inert.
 *
 * These tests deliberately never import the SDK, which is also the point: with
 * no DSN, production never imports it either.
 */
import { strict as assert } from "node:assert";
import test, { afterEach, beforeEach } from "node:test";

import {
  clientMonitoringEnabled,
  emissionAllowed,
  serverMonitoringEnabled,
} from "../../lib/observability/config";
import {
  monitoringActive,
  registerCapture,
  reportError,
  resetCapture,
} from "../../lib/observability/monitoring";
import { logError, logInfo, logWarn } from "../../lib/logger";

const SAVED = {
  SENTRY_DSN: process.env.SENTRY_DSN,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  PE_MONITORING_FORCE: process.env.PE_MONITORING_FORCE,
  NODE_ENV: process.env.NODE_ENV,
};

beforeEach(() => {
  delete process.env.SENTRY_DSN;
  delete process.env.NEXT_PUBLIC_SENTRY_DSN;
  delete process.env.PE_MONITORING_FORCE;
  resetCapture();
});

afterEach(() => {
  for (const [key, value] of Object.entries(SAVED)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetCapture();
});

/** Swallows the JSON log line the logger writes, and hands back what it wrote. */
function captureConsole(fn: () => void): string[] {
  const written: string[] = [];
  const saved = { error: console.error, warn: console.warn, log: console.log };
  console.error = (line: string) => written.push(line);
  console.warn = (line: string) => written.push(line);
  console.log = (line: string) => written.push(line);
  try {
    fn();
  } finally {
    Object.assign(console, saved);
  }
  return written;
}

test("with no DSN, monitoring is off on both server and client", () => {
  assert.equal(serverMonitoringEnabled(), false);
  assert.equal(clientMonitoringEnabled(), false);
});

test("a DSN alone does not start emitting outside a deployment", () => {
  // next dev must stay silent even if a DSN reaches .env.local.
  // NODE_ENV is typed read-only, hence the indexed write.
  const env = process.env as Record<string, string | undefined>;
  process.env.SENTRY_DSN = "https://key@example.invalid/1";
  env.NODE_ENV = "development";
  try {
    assert.equal(emissionAllowed(), false);
    assert.equal(serverMonitoringEnabled(), false);
  } finally {
    env.NODE_ENV = SAVED.NODE_ENV;
  }
});

test("the capture seam stays unarmed until something registers", () => {
  assert.equal(monitoringActive(), false);
  assert.equal(
    reportError(new Error("nobody is listening")),
    undefined,
    "reportError must be a no-op, not a throw and not a queue",
  );
});

test("logError still writes a structured line with no DSN configured", () => {
  const written = captureConsole(() => {
    logError({ route: "GET /api/x", method: "GET" }, new Error("boom"));
  });

  assert.equal(written.length, 1);
  const entry = JSON.parse(written[0]);
  assert.equal(entry.level, "error");
  assert.equal(entry.route, "GET /api/x");
  assert.equal(entry.error.message, "boom");
  assert.ok(typeof entry.error.stack === "string");
});

test("logWarn and logInfo are unaffected and never report", () => {
  let reported = 0;
  registerCapture(() => {
    reported += 1;
    return "evt";
  });

  const written = captureConsole(() => {
    logWarn({ route: "GET /api/x" }, "slow");
    logInfo({ route: "GET /api/x" }, "done");
  });

  assert.equal(written.length, 2);
  assert.equal(JSON.parse(written[0]).level, "warn");
  assert.equal(JSON.parse(written[1]).level, "info");
  assert.equal(reported, 0, "only errors are worth an alert");
});

test("a monitor that throws cannot escalate the error it was reporting", () => {
  // The realistic failure: the transport is misconfigured or the SDK is in a
  // bad state. A 500 that was going to be handled must not become an unhandled
  // exception because the reporting of it failed.
  registerCapture(() => {
    throw new Error("monitoring backend exploded");
  });

  const written = captureConsole(() => {
    assert.doesNotThrow(() => {
      logError({ route: "GET /api/x" }, new Error("original failure"));
    });
  });

  assert.equal(JSON.parse(written[0]).error.message, "original failure");
});

test("outside a request seam the correlation id is absent, not invented", () => {
  const written = captureConsole(() => {
    logError({ route: "scripts/backfill" }, new Error("boom"));
  });
  const entry = JSON.parse(written[0]);
  assert.equal(
    entry.requestId,
    undefined,
    "a fabricated id would make an untraceable line look traceable",
  );
});
