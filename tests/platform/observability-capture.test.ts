/**
 * End-to-end proof that a production error reaches a monitoring destination,
 * and proof of exactly what arrives.
 *
 * This does not mock the SDK. It stands up a local HTTP server, points a real
 * DSN at it, runs the real wiring (instrumentation.ts register() then a real
 * logError call inside a real tenant scope), and asserts on the bytes that
 * came off the socket. Nothing is sent to any external service, and no account
 * is needed: the sink is a node:http server on an ephemeral loopback port.
 *
 * The chain under test is the one production uses:
 *   logError -> reportError -> registered capture -> Sentry.captureException
 *   -> beforeSend (the scrubber) -> transport -> the wire
 */
import { strict as assert } from "node:assert";
import { createServer, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import { AddressInfo } from "node:net";
import test from "node:test";

import { runWithTenant } from "../../lib/tenant-context";
import { runWithRequestContext } from "../../lib/observability/request-context";

interface Envelope {
  header: Record<string, unknown>;
  items: Array<Record<string, unknown>>;
}

const received: Envelope[] = [];
let server: Server;
let port: number;

function parseEnvelope(body: string): Envelope {
  const lines = body.split("\n").filter((line) => line.trim().length > 0);
  const [header, ...rest] = lines;
  const items: Array<Record<string, unknown>> = [];
  // Item header line, then item payload line, repeating.
  for (let i = 1; i < rest.length; i += 2) {
    items.push(JSON.parse(rest[i]));
  }
  return { header: JSON.parse(header), items };
}

async function startSink(): Promise<void> {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      let raw = Buffer.concat(chunks);
      if (req.headers["content-encoding"] === "gzip") raw = gunzipSync(raw);
      received.push(parseEnvelope(raw.toString("utf8")));
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
}

test("a server error reaches the monitoring destination with a usable payload", async (t) => {
  await startSink();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  // The exact configuration a deployed instance has once the owner pastes a
  // DSN, pointed at the loopback sink instead of sentry.io.
  process.env.SENTRY_DSN = `http://publickey@127.0.0.1:${port}/42`;
  process.env.SENTRY_RELEASE = "test-release-9f2c1a";
  process.env.SENTRY_ENVIRONMENT = "production";
  process.env.NEXT_RUNTIME = "nodejs";
  process.env.PE_MONITORING_FORCE = "1";

  const { register } = await import("../../instrumentation");
  const { monitoringActive } = await import("../../lib/observability/monitoring");
  const { logError } = await import("../../lib/logger");

  await register();
  assert.equal(monitoringActive(), true, "a DSN must arm the capture seam");

  // A realistic failure: a route catches its own error and returns a 500, so
  // Next's onRequestError never sees it and logError is the only reporter.
  // The error message quotes a client email and a public token, the way a
  // Prisma error would.
  const thrown = new Error(
    "Client sync failed for cfo@acme.com token " +
      "3f8a9c2b1d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8",
  );

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    await runWithRequestContext({ requestId: "3f1c9a2e-7b40-4d18-9c21-8ab5e6f70d33" }, async () => {
      await runWithTenant(
        { tenantId: "tn_9182", userId: "usr_4410", role: "OWNER" },
        async () => {
          logError({ route: "POST /api/clients", method: "POST" }, thrown);
        },
      );
    });
  } finally {
    console.error = originalConsoleError;
  }

  // Same CJS interop dance instrumentation.ts documents: under raw Node ESM
  // some of the SDK's exports live only on `default`.
  const mod = await import("@sentry/nextjs");
  const sdk = (typeof (mod as { flush?: unknown }).flush === "function"
    ? mod
    : (mod as unknown as { default: typeof mod }).default) as {
    flush: (timeout: number) => Promise<boolean>;
  };
  await sdk.flush(5000);

  assert.equal(received.length, 1, "exactly one envelope should have been sent");

  const item = received[0].items[0];
  const serialized = JSON.stringify(item);

  // --- What the owner GETS -------------------------------------------------
  assert.equal(item.release, "test-release-9f2c1a", "the event names the build");
  assert.equal(item.environment, "production");
  assert.equal(item.level, "error");

  const tags = item.tags as Record<string, string>;
  assert.equal(tags.tenant_id, "tn_9182", "tenant travels as an opaque id");
  assert.equal(tags.request_id, "3f1c9a2e-7b40-4d18-9c21-8ab5e6f70d33", "the correlation id ties event to logs");
  assert.ok(!tags.request_id.includes("redacted"), "the correlation id must survive intact");
  assert.equal(tags.route, "POST /api/clients", "the event names the route");
  assert.equal(tags.role, "OWNER");

  assert.deepEqual(item.user, { id: "usr_4410" }, "identity is an opaque user id only");

  const values = (item.exception as { values: Array<Record<string, unknown>> }).values;
  assert.equal(values[0].type, "Error");
  assert.ok(
    String(values[0].value).startsWith("Client sync failed for"),
    "the diagnostic part of the message survives",
  );
  assert.ok(
    Array.isArray((values[0].stacktrace as { frames: unknown[] }).frames),
    "a stack trace survives",
  );

  // --- What the third party NEVER gets -------------------------------------
  assert.ok(!serialized.includes("cfo@acme.com"), "client email went over the wire");
  assert.ok(
    !serialized.includes("3f8a9c2b1d4e5f60718293a4b5c6d7e8"),
    "a public-link token went over the wire",
  );
  assert.equal(item.server_name, undefined, "hostname went over the wire");
  assert.equal(item.extra, undefined, "uncontrolled extra went over the wire");
  assert.equal(
    (item as Record<string, unknown>).modules,
    undefined,
    "dependency inventory went over the wire",
  );
  assert.equal(
    (item.contexts as Record<string, unknown> | undefined)?.culture,
    undefined,
    "locale data went over the wire",
  );

  // Frames must not carry captured locals, which would hold the request data.
  for (const frame of (values[0].stacktrace as { frames: Array<Record<string, unknown>> })
    .frames) {
    assert.equal(frame.vars, undefined, "a stack frame carried local variables");
    assert.equal(frame.pre_context, undefined, "a stack frame carried source lines");
  }
});
