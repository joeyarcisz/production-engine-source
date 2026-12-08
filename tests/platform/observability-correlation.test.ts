/**
 * The correlation id, end to end through the pieces that carry it.
 *
 * A reported error is only useful if it can be traced back to the request that
 * produced it. That chain is: proxy.ts mints an id and puts it on the request
 * and response headers, the request seams read it into AsyncLocalStorage,
 * every log line carries it, and the monitoring event carries the same value
 * as its `request_id` tag. Break any link and a monitoring event becomes a
 * message with nowhere to go.
 */
import { strict as assert } from "node:assert";
import test from "node:test";

import {
  getRequestId,
  newRequestId,
  normalizeRequestId,
  runWithRequestContext,
} from "../../lib/observability/request-context";
import { requestIdFromHeaders } from "../../lib/observability/request-id";
import { currentTags, resetCapture } from "../../lib/observability/monitoring";
import { runWithTenant } from "../../lib/tenant-context";
import { logError, logInfo } from "../../lib/logger";

function captureConsole(fn: () => void | Promise<void>): Promise<string[]> {
  const written: string[] = [];
  const saved = { error: console.error, warn: console.warn, log: console.log };
  console.error = (line: string) => written.push(line);
  console.warn = (line: string) => written.push(line);
  console.log = (line: string) => written.push(line);
  return Promise.resolve(fn())
    .then(() => written)
    .finally(() => Object.assign(console, saved));
}

test("every log line inside one request shares one correlation id", async () => {
  resetCapture();
  const written = await captureConsole(() =>
    runWithRequestContext({ requestId: "req-abc" }, async () => {
      logInfo({ route: "GET /app/clients" }, "start");
      await Promise.resolve();
      // After an await, which is where a naive enterWith implementation loses
      // the context.
      logError({ route: "GET /app/clients" }, new Error("boom"));
    }),
  );

  assert.equal(written.length, 2);
  const ids = written.map((line) => JSON.parse(line).requestId);
  assert.deepEqual(ids, ["req-abc", "req-abc"]);
});

test("the tenant id lands on the log line without the call site passing it", async () => {
  resetCapture();
  const written = await captureConsole(() =>
    runWithRequestContext({ requestId: "req-abc" }, () =>
      runWithTenant({ tenantId: "tn_77", userId: "usr_1" }, () => {
        logError({ route: "GET /app/clients" }, new Error("boom"));
      }),
    ),
  );

  const entry = JSON.parse(written[0]);
  assert.equal(entry.tenantId, "tn_77");
  assert.equal(entry.requestId, "req-abc");
});

test("the monitoring tags carry the same id the log line carries", async () => {
  await runWithRequestContext({ requestId: "req-abc", route: "/app/clients/[id]" }, () =>
    runWithTenant({ tenantId: "tn_77", userId: "usr_1", role: "OWNER" }, () => {
      assert.deepEqual(currentTags(), {
        request_id: "req-abc",
        route: "/app/clients/[id]",
        tenant_id: "tn_77",
        role: "OWNER",
      });
    }),
  );
});

test("a route carrying a public token is redacted before it becomes a tag", async () => {
  await runWithRequestContext(
    { requestId: "req-abc", route: "/d/9f8e7d6c5b4a39281716253443526170" },
    () => {
      assert.equal(currentTags().route, "/d/[redacted]");
    },
  );
});

test("the scope is re-entrant so a nested seam keeps the outer id", async () => {
  await runWithRequestContext({ requestId: "outer" }, async () => {
    // Pages resolve tenant context and then run nested scopes; the id must not
    // change underneath them.
    assert.equal(getRequestId(), "outer");
    await runWithTenant({ tenantId: "tn_77" }, async () => {
      assert.equal(getRequestId(), "outer");
    });
  });
});

test("an inbound request id is accepted only when it cannot poison a log line", () => {
  assert.equal(normalizeRequestId("abc-123_XYZ.4"), "abc-123_XYZ.4");
  assert.equal(normalizeRequestId(newRequestId())?.length, 36);

  // A log line is JSON on one line. A newline or a quote in a client-supplied
  // header would let a caller forge log entries.
  assert.equal(normalizeRequestId('a"b'), null);
  assert.equal(normalizeRequestId("a\nb"), null);
  assert.equal(normalizeRequestId("x".repeat(65)), null, "unbounded growth");
  assert.equal(normalizeRequestId(""), null);
  assert.equal(normalizeRequestId(null), null);
  assert.equal(normalizeRequestId(undefined), null);
});

test("the uncaught-error hook takes its id from the header, not from a scope that may not exist", async () => {
  // MEASURED DEFECT, 2026-07-31. onRequestError originally read the id from
  // AsyncLocalStorage. That hook does not reliably run inside the request's
  // scope: a page that throws before reaching a tenant seam never entered one,
  // so every failure on /app/system/status-probe logged a freshly minted id
  // while the response header carried the proxy's. The id printed on the error
  // page matched nothing in the logs, which is the entire point of having one.
  //
  // proxy.ts writes the same value to the forwarded request headers and to the
  // response, so reading the header makes them agree without a scope.
  const id = newRequestId();
  assert.equal(requestIdFromHeaders({ "x-request-id": id }), id);
  // Next types the bag as string | string[] | undefined.
  assert.equal(requestIdFromHeaders({ "x-request-id": [id, "second"] }), id);
  assert.equal(requestIdFromHeaders({}), null, "absent header must not invent an id");
  assert.equal(requestIdFromHeaders(undefined), null);
  // Same poisoning guard as the inbound path: this value reaches a log line.
  assert.equal(requestIdFromHeaders({ "x-request-id": 'a"b' }), null);

  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../instrumentation.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /requestIdFromHeaders\(request\.headers\) \?\? getRequestId\(\)/,
    "onRequestError must prefer the header. Falling back to the scope first " +
      "reintroduces the mismatch: a page that fails before a tenant seam has " +
      "no scope, so it mints an id the caller never saw.",
  );
});

test("the logger reads ambient state without importing a Node built-in", async () => {
  // lib/logger.ts is reachable from the BROWSER bundle (client components that
  // log through it), so nothing in its import graph may touch node:async_hooks.
  // It also may not
  // reach the tenant module, which marketing-estimator-isolation.test.ts
  // enforces separately. lib/observability/ambient.ts satisfies both by having
  // no imports at all; this test is what stops one being added back.
  const { readFileSync, existsSync } = await import("node:fs");
  const path = await import("node:path");
  const root = process.cwd();

  const resolveSpec = (fromRel: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith("@/")) base = spec.slice(2);
    else if (spec.startsWith(".")) base = path.join(path.dirname(fromRel), spec);
    else return spec.startsWith("node:") ? spec : null;
    base = path.normalize(base).split(path.sep).join("/");
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (existsSync(path.join(root, c)) && /\.tsx?$/.test(c)) return c;
    }
    return null;
  };

  const importRe =
    /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
  const seen = new Set<string>();
  const queue = ["lib/logger.ts"];
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    if (seen.has(rel) || rel.startsWith("node:")) continue;
    seen.add(rel);
    const abs = path.join(root, rel);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, "utf8");
    for (let m = importRe.exec(src); m; m = importRe.exec(src)) {
      const resolved = resolveSpec(rel, m[1] ?? m[2] ?? m[3]);
      if (resolved) {
        if (resolved.startsWith("node:")) seen.add(resolved);
        else queue.push(resolved);
      }
    }
  }

  const nodeBuiltins = [...seen].filter((f) => f.startsWith("node:"));
  assert.deepEqual(
    nodeBuiltins,
    [],
    "lib/logger.ts reaches a Node built-in, which fails the browser build " +
      "(Turbopack scope-hoists shared modules with their importers). Read " +
      "state through lib/observability/ambient.ts instead of importing the " +
      `module that holds it. Reached: ${nodeBuiltins.join(", ")}`,
  );
});

test("the ambient slot names still match the modules that publish them", async () => {
  // ambient.ts duplicates these names rather than importing the holders, which
  // is the whole reason the browser build works. A rename on one side only
  // would silently stop stamping every log line and every event.
  const { readFileSync } = await import("node:fs");
  const { TENANT_STORAGE_SLOT, REQUEST_STORAGE_SLOT } = await import(
    "../../lib/observability/ambient"
  );

  const tenantSource = readFileSync(
    new URL("../../lib/tenant-context.ts", import.meta.url),
    "utf8",
  );
  const requestSource = readFileSync(
    new URL("../../lib/observability/request-context.ts", import.meta.url),
    "utf8",
  );

  assert.ok(
    tenantSource.includes(`${TENANT_STORAGE_SLOT}?: AsyncLocalStorage`),
    `lib/tenant-context.ts no longer publishes globalThis.${TENANT_STORAGE_SLOT}`,
  );
  assert.ok(
    requestSource.includes(`${REQUEST_STORAGE_SLOT}?: AsyncLocalStorage`),
    `lib/observability/request-context.ts no longer publishes globalThis.${REQUEST_STORAGE_SLOT}`,
  );
});

test("proxy.ts mints and echoes the correlation id on every request", async () => {
  // The proxy is the only layer every request passes through, so it is the
  // only place an id can be assigned exactly once. Read as source rather than
  // executed, because running it needs the Next edge runtime.
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");

  assert.match(
    source,
    /REQUEST_ID_HEADER/,
    "proxy.ts must mint the correlation id: it is the only layer every request passes through",
  );
  // Each of the four exits has to set the header, including the 401 and the
  // sign-in redirect. An unauthenticated failure is still worth tracing.
  const echoes = source.match(/headers\.set\(REQUEST_ID_HEADER/g) ?? [];
  assert.ok(
    echoes.length >= 4,
    `every response path must echo x-request-id; found ${echoes.length} of 4 ` +
      "(proceed, 401, sign-in redirect, and the forwarded request header)",
  );
});
