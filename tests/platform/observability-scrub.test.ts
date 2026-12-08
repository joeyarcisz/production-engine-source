/**
 * What a captured error event is allowed to contain.
 *
 * Production Engine holds client contacts, crew rates, vendor invoices, and
 * public links that are themselves credentials. Error monitoring means a third
 * party receives a copy of whatever the SDK decided to attach, so the payload
 * is a product decision, not an SDK default. These tests are that decision,
 * written down and enforced.
 *
 * The scrubber works by REBUILDING the event from an allowlist rather than
 * deleting known-bad fields, so the "unknown field" test below is the one that
 * matters most: an SDK upgrade that starts attaching something new cannot
 * widen the payload without failing here first.
 */
import { strict as assert } from "node:assert";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { scrubEvent } from "../../lib/observability/scrub";
import {
  REDACTED,
  TOKEN_PATH_PREFIXES,
  redactPath,
  redactText,
  redactUrl,
} from "../../lib/observability/redact";

// Assembled at runtime so the source never holds a string shaped like a real
// Stripe live key, which secret scanners on a public repository would report.
const FAKE_STRIPE_LIVE_KEY = ["sk", "live", "fixture0000000000"].join("_");

/**
 * A realistic event: what the Sentry Node SDK would hand `beforeSend` for a
 * failed authenticated request, with every field populated the way the SDK
 * populates it.
 */
function realisticEvent() {
  return {
    event_id: "abc123",
    timestamp: 1_753_900_000,
    platform: "node",
    level: "error",
    environment: "production",
    release: "9f2c1a",
    server_name: "iad1-prod-worker-7",
    transaction: "GET /app/clients/clv3x9k2p0001qzab",
    message: "Failed to load client",
    tags: { tenant_id: "tn_9182", request_id: "req-1", route: "/app/clients/[id]" },
    user: {
      id: "usr_4410",
      email: "producer@bigagency.com",
      username: "producer",
      ip_address: "203.0.113.44",
      geo: { city: "Chicago", country_code: "US" },
    },
    request: {
      url: "https://production-engine.com/app/clients/clv3x9k2p0001qzab?q=Acme+Studios&rate=1250",
      method: "POST",
      query_string: "q=Acme+Studios&rate=1250",
      cookies: { pe_session: "eyJhbGciOi.PAYLOAD.SIGNATURE" },
      data: { contactEmail: "cfo@acme.com", dayRate: 125000, notes: "Client hates the bid" },
      headers: {
        "content-type": "application/json",
        cookie: "pe_session=eyJhbGciOi.PAYLOAD.SIGNATURE",
        authorization: `Bearer ${FAKE_STRIPE_LIVE_KEY}`,
        "x-forwarded-for": "203.0.113.44",
        referer: "https://production-engine.com/app/estimates?client=Acme+Studios",
        "user-agent": "Mozilla/5.0",
      },
      env: { REMOTE_ADDR: "203.0.113.44", SERVER_NAME: "iad1" },
    },
    exception: {
      values: [
        {
          type: "PrismaClientKnownRequestError",
          value:
            "Unique constraint failed. Contact cfo@acme.com already exists for token 3f8a9c2b1d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8",
          mechanism: { type: "instrument", handled: false, data: { function: "fetch" } },
          stacktrace: {
            frames: [
              {
                filename: "/var/task/app/api/clients/route.ts",
                function: "POST",
                lineno: 42,
                colno: 7,
                in_app: true,
                vars: { email: "cfo@acme.com", rate: 125000 },
                pre_context: ["const client = await prisma.client.create({"],
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      {
        type: "http",
        category: "fetch",
        level: "info",
        timestamp: 1_753_899_999,
        data: {
          url: "https://production-engine.com/api/clients?email=cfo%40acme.com",
          method: "GET",
          status_code: 500,
          request_body_size: 412,
        },
      },
      {
        category: "console",
        level: "log",
        message: "loaded contact cfo@acme.com",
      },
    ],
    contexts: {
      runtime: { name: "node", version: "v22.11.0" },
      os: { name: "Linux" },
      device: { name: "joeys-macbook-pro", arch: "arm64" },
      response: { status_code: 500, headers: { "set-cookie": "pe_session=abc" } },
      trace: { trace_id: "t1", span_id: "s1" },
    },
    extra: { rawBody: '{"contactEmail":"cfo@acme.com"}', tenantName: "Acme Studios" },
    modules: { "@prisma/client": "6.19.3" },
    sdk: { name: "sentry.javascript.nextjs", version: "10.69.0" },
  };
}

test("a captured event carries the identity fields the owner needs", () => {
  const event = scrubEvent(realisticEvent());
  assert.ok(event);

  // Route and release, so an error points at a place and a build.
  assert.equal(event.release, "9f2c1a");
  assert.equal(event.environment, "production");
  assert.equal(event.level, "error");

  // Tenant as an OPAQUE ID. Never a tenant name.
  assert.deepEqual(event.tags, {
    tenant_id: "tn_9182",
    request_id: "req-1",
    route: "/app/clients/[id]",
  });

  // The correlation id is what ties the event to the server log lines.
  assert.equal((event.tags as Record<string, string>).request_id, "req-1");

  // Our own opaque user id survives so a report can be attributed.
  assert.deepEqual(event.user, { id: "usr_4410" });

  // Enough of the exception to debug: type, redacted message, and frames.
  const values = (event.exception as { values: Array<Record<string, unknown>> }).values;
  assert.equal(values[0].type, "PrismaClientKnownRequestError");
  const frames = (values[0].stacktrace as { frames: Array<Record<string, unknown>> }).frames;
  assert.equal(frames[0].filename, "/var/task/app/api/clients/route.ts");
  assert.equal(frames[0].lineno, 42);
});

test("no personal or secret field survives, field by field", () => {
  const event = scrubEvent(realisticEvent());
  assert.ok(event);

  const user = event.user as Record<string, unknown>;
  assert.equal(user.email, undefined, "user email must not leave the server");
  assert.equal(user.username, undefined, "username must not leave the server");
  assert.equal(user.ip_address, undefined, "IP is personal data under GDPR");
  assert.equal(user.geo, undefined, "geo location must not leave the server");
  assert.deepEqual(Object.keys(user), ["id"], "user carries an opaque id and nothing else");

  const request = event.request as Record<string, unknown>;
  assert.equal(request.data, undefined, "request bodies carry contacts and rates");
  assert.equal(request.query_string, undefined, "query strings carry client names");
  assert.equal(request.cookies, undefined, "cookies carry the session credential");
  assert.equal(request.env, undefined, "env carries REMOTE_ADDR");

  // Only content-type survives. cookie, authorization, x-forwarded-for, and
  // referer are all dropped; referer matters because it leaks the previous
  // URL's query string.
  assert.deepEqual(request.headers, { "content-type": "application/json" });

  // The URL keeps its path and loses its search params.
  assert.equal(request.url, "/app/clients/clv3x9k2p0001qzab");

  assert.equal(event.server_name, undefined, "infrastructure hostname is not needed");
  assert.equal(event.extra, undefined, "extra is unbounded and uncontrolled");
  assert.equal(
    (event as Record<string, unknown>).modules,
    undefined,
    "dependency inventory is an attacker's shopping list",
  );

  const values = (event.exception as { values: Array<Record<string, unknown>> }).values;
  const frames = (values[0].stacktrace as { frames: Array<Record<string, unknown>> }).frames;
  assert.equal(frames[0].vars, undefined, "captured locals hold whatever the request held");
  assert.equal(frames[0].pre_context, undefined, "source context is not shipped");

  const contexts = event.contexts as Record<string, Record<string, unknown>>;
  assert.equal(contexts.device.name, undefined, "a device name identifies a person's machine");
  assert.deepEqual(contexts.response, { status_code: 500 }, "response headers carry Set-Cookie");
});

test("secrets inside free text are redacted wherever they appear", () => {
  const event = scrubEvent(realisticEvent());
  assert.ok(event);

  const serialized = JSON.stringify(event);

  // The exception message quoted an email and a 64-hex public token. Both are
  // gone even though neither was in a field anyone would think to strip.
  assert.ok(!serialized.includes("cfo@acme.com"), "email leaked in serialized event");
  assert.ok(
    !serialized.includes("3f8a9c2b1d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8"),
    "public token leaked in serialized event",
  );
  assert.ok(!serialized.includes("sk_live_"), "Stripe key leaked in serialized event");
  assert.ok(!serialized.includes("Acme Studios"), "client name leaked in serialized event");
  assert.ok(!serialized.includes("203.0.113.44"), "IP leaked in serialized event");
  assert.ok(!serialized.includes("producer@bigagency.com"), "user email leaked");
  assert.ok(!serialized.includes("Client hates the bid"), "request body leaked");
  assert.ok(!serialized.includes("eyJhbGciOi"), "session cookie leaked");

  const values = (event.exception as { values: Array<{ value: string }> }).values;
  assert.ok(values[0].value.includes(REDACTED), "the message should show it was redacted");
  assert.ok(
    values[0].value.startsWith("Unique constraint failed."),
    "redaction must leave the diagnostic part of the message intact",
  );
});

test("breadcrumb urls lose their query strings and console text is redacted", () => {
  const event = scrubEvent(realisticEvent());
  assert.ok(event);

  const crumbs = event.breadcrumbs as Array<Record<string, unknown>>;
  const fetchCrumb = crumbs[0].data as Record<string, unknown>;
  assert.equal(fetchCrumb.url, "/api/clients", "breadcrumb urls carry query strings");
  assert.equal(fetchCrumb.status_code, 500, "status code is useful and impersonal");
  assert.equal(fetchCrumb.request_body_size, undefined, "unallowlisted crumb data is dropped");
  assert.equal(crumbs[1].message, `loaded contact ${REDACTED}`);
});

test("an unknown field a future SDK adds is dropped, not forwarded", () => {
  // This is the property that makes the allowlist an allowlist. If the
  // scrubber ever becomes a blocklist, this test is what notices.
  const event = scrubEvent({
    ...realisticEvent(),
    somethingTheSdkStartedSendingLater: { email: "cfo@acme.com" },
  } as never) as Record<string, unknown> | null;

  assert.ok(event);
  assert.equal(event.somethingTheSdkStartedSendingLater, undefined);
  assert.ok(!JSON.stringify(event).includes("cfo@acme.com"));
});

test("the fields the event is navigated by survive the redactor verbatim", () => {
  // A correlation id is a UUID and a Next error digest is a hex string, so
  // both match the high-entropy secret shapes. An earlier build shipped them
  // as "[redacted]", which left the event impossible to tie back to a log line
  // or to the reference printed on the user's error page. The whole point of
  // capturing an error is being able to find it again.
  const event = scrubEvent({
    tags: {
      request_id: "3f1c9a2e-7b40-4d18-9c21-8ab5e6f70d33",
      digest: "1a2b3c4d5e6f70819a2b3c4d5e6f7081",
      tenant_id: "tn_9182",
      role: "OWNER",
      route_type: "route",
    },
  });
  assert.ok(event);
  assert.deepEqual(event.tags, {
    request_id: "3f1c9a2e-7b40-4d18-9c21-8ab5e6f70d33",
    digest: "1a2b3c4d5e6f70819a2b3c4d5e6f7081",
    tenant_id: "tn_9182",
    role: "OWNER",
    route_type: "route",
  });
});

test("a tag key nobody vetted still gets its value redacted", () => {
  const event = scrubEvent({
    tags: { some_future_tag: "contact cfo@acme.com", request_id: "req-1" },
  });
  assert.ok(event);
  assert.deepEqual(event.tags, {
    some_future_tag: `contact ${REDACTED}`,
    request_id: "req-1",
  });
});

test("device context is reduced to impersonal hardware facts", () => {
  // On a browser this context describes the visitor's machine. A device name
  // and a screen resolution are fingerprinting material.
  const event = scrubEvent({
    contexts: {
      device: {
        name: "joeys-macbook-pro",
        arch: "arm64",
        family: "Mac",
        cpu_description: "Apple M5 Max",
        boot_time: "2026-07-03T19:35:19.363Z",
        screen_resolution: "3456x2234",
        memory_size: 137438953472,
      },
    },
  });
  assert.ok(event);
  assert.deepEqual((event.contexts as Record<string, unknown>).device, {
    arch: "arm64",
    family: "Mac",
    memory_size: 137438953472,
  });
});

test("scrubEvent passes null straight through", () => {
  assert.equal(scrubEvent(null), null);
  assert.equal(scrubEvent(undefined), null);
});

test("record ids survive so an error is still traceable to a row", () => {
  // A Prisma cuid matches no secret shape. Losing it would cost real
  // debugging ability for no privacy gain: it means nothing outside this
  // product's own database.
  assert.equal(
    redactPath("/app/production/projects/clv3x9k2p0001qzab/wrap"),
    "/app/production/projects/clv3x9k2p0001qzab/wrap",
  );
});

test("public-link tokens are removed from paths", () => {
  assert.equal(redactPath("/d/9f8e7d6c5b4a39281716253443526170"), `/d/${REDACTED}`);
  assert.equal(
    redactPath("/estimate/options/3f8a9c2b1d4e5f60718293a4b5c6d7e8/approve"),
    `/estimate/options/${REDACTED}/approve`,
    "the longer prefix must win over /estimate",
  );
  assert.equal(
    redactPath("/api/w9/6f1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d/upload"),
    `/api/w9/${REDACTED}/upload`,
  );
  assert.equal(
    redactUrl("https://production-engine.com/sl/abcdefghij?utm=x#frag"),
    `/sl/${REDACTED}`,
  );
});

test("connection strings and bearer tokens are redacted from text", () => {
  assert.equal(
    redactText("connect failed: postgresql://user:hunter2@ep-cool-db.neon.tech/main"),
    `connect failed: ${REDACTED}`,
  );
  assert.equal(redactText("header was Bearer abcdef1234567890"), `header was ${REDACTED}`);
});

/**
 * Self-arming coverage: a new public-token route that the redactor does not
 * know about would ship its token to the monitoring destination. Rather than
 * trusting the list to be maintained, walk the real app directory and fail
 * when a `[token]`-shaped route exists that no prefix covers.
 */
function tokenRoutePrefixes(): string[] {
  const appDir = join(process.cwd(), "app");
  const found = new Set<string>();

  const walk = (dir: string, urlPath: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const name = entry.name;
      // Route groups like (platform-admin) do not appear in the URL.
      const isGroup = name.startsWith("(") && name.endsWith(")");
      const nextUrl = isGroup ? urlPath : `${urlPath}/${name}`;
      if (/^\[(token|code)\]$/.test(name)) {
        found.add(urlPath === "" ? "/" : urlPath);
      }
      walk(join(dir, name), nextUrl);
    }
  };

  walk(appDir, "");
  return [...found];
}

test("every [token] route in app/ is covered by the path redactor", () => {
  const uncovered = tokenRoutePrefixes().filter(
    (prefix) => !TOKEN_PATH_PREFIXES.includes(prefix),
  );

  assert.deepEqual(
    uncovered,
    [],
    "These routes take an unguessable public token in the URL, and the token " +
      "is a bearer credential: whoever holds it can read the estimate, sign " +
      "the document, or set the password. Nothing here redacts it, so it " +
      "would be sent to the error monitor verbatim. Add each prefix to " +
      "TOKEN_PATH_PREFIXES in lib/observability/redact.ts:\n  " +
      uncovered.join("\n  "),
  );
});
