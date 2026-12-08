/**
 * Analytics wiring guard (Gate 0, lane D). Asserts the PostHog seams stay
 * lit: the server shim talks to PostHog and never throws, every browser entry
 * initialises through lib/analytics-client.ts (which gates on the deployment
 * and proxies through /ingest), the Next rewrite/redirect config carries the
 * PostHog proxy requirements, and the funnel events are wired at their call
 * sites.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

test("lib/server-analytics.ts talks to PostHog and never throws", () => {
  // Delivery lives in the tenant-free lib/analytics-capture.ts.
  const source = read("lib/server-analytics.ts") + read("lib/analytics-capture.ts");
  assert.match(source, /catch/);
  assert.match(source, /POSTHOG_KEY/);
  assert.doesNotMatch(source, /throw new/);
});

test("every browser entry initialises PostHog through the shared client module", () => {
  const instrumentation = read("instrumentation-client.ts");
  const growth = read("components/growth/GrowthAnalytics.tsx");
  const product = read("components/app/ProductAnalytics.tsx");
  const client = read("lib/analytics-client.ts");
  const config = read("lib/analytics-client-config.ts");

  // One init site. The entries ask the module; none of them call init.
  for (const source of [instrumentation, growth, product]) {
    assert.doesNotMatch(source, /posthog\.init\(/);
  }
  assert.match(instrumentation, /ensureBrowserAnalytics\(/);
  assert.match(growth, /ensureBrowserAnalytics\(/);
  assert.match(product, /identifyProductUser\(/);
  assert.match(client, /NEXT_PUBLIC_POSTHOG_KEY/);
  assert.match(client, /posthog\.init\(/);
  assert.match(config, /"\/ingest"/);

  // The GLM website key used to be compiled in as a fallback, so Production
  // Engine reported into another product's project. It must stay gone.
  for (const source of [instrumentation, growth, product, client, config]) {
    assert.doesNotMatch(source, /phc_/);
  }
});

/**
 * posthog-js is about 220 KB of script. A static value import anywhere a
 * public page can reach puts it back in that page's first download, so the
 * client module may only import it dynamically, and the one static import
 * left must stay inside the signed-in layout.
 */
test("public pages never import posthog-js statically", () => {
  const STATIC_IMPORT = /^\s*import\s+(?!type\b)[^;]*?["']posthog-js["']/m;
  const EAGER_ALLOWED = "components/app/ProductAnalytics.tsx";
  const files = execFileSync(
    "git",
    ["ls-files", "--", "app", "components", "lib", "instrumentation-client.ts"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => /\.(ts|tsx|js|jsx|mjs)$/.test(file));

  const staticImporters = files.filter((file) => STATIC_IMPORT.test(read(file)));
  assert.deepEqual(staticImporters, [EAGER_ALLOWED]);

  const client = read("lib/analytics-client.ts");
  assert.match(client, /import\("posthog-js"\)/);

  // The eager import is only eager where the signed-in layout mounts it.
  const productImporters = files.filter(
    (file) => file !== EAGER_ALLOWED && /components\/app\/ProductAnalytics["']/.test(read(file)),
  );
  assert.ok(productImporters.length > 0, "expected the signed-in layout to mount ProductAnalytics");
  for (const file of productImporters) {
    assert.ok(file.startsWith("app/app/"), `${file} mounts ProductAnalytics outside the signed-in app`);
  }
  // It hands the SDK over as the module loads, not in an effect, so init
  // still runs before hydration on a signed-in page.
  assert.match(
    read(EAGER_ALLOWED),
    /^if \(typeof window !== "undefined"\) adoptBrowserClient\(posthog\);$/m,
  );

  // Product pages start the download at once; public pages wait for the
  // page to settle.
  const ensure = client.slice(
    client.indexOf("export function ensureBrowserAnalytics"),
    client.indexOf("function loadClient"),
  );
  assert.match(ensure, /if \(mode === "product"\) \{\s*loadClient\(\);/);
  assert.match(ensure, /afterPageSettles\(loadClient\)/);
  assert.match(ensure, /addEventListener\("pagehide", beaconQueuedCaptures\)/);
});

test("both browser modes use the content policy and never restart recording", () => {
  const config = read("lib/analytics-client-config.ts");
  const client = read("lib/analytics-client.ts");
  assert.match(config, /disable_persistence:\s*true/);
  assert.match(config, /disable_session_recording:\s*true/);
  assert.match(config, /autocapture:\s*false/);
  assert.match(config, /before_send:/);
  assert.match(config, /sanitizeAnalyticsEvent\(payload.event, payload.properties \?\? \{\}\)/);
  assert.match(config, /\.\.\.marketingAnalyticsConfig\(\)/);
  assert.match(config, /capture_pageview:\s*"history_change"/);
  assert.doesNotMatch(client, /startSessionRecording/);
});

/**
 * A gate nothing calls is not a gate. These assert the wiring, because every
 * behavior test in analytics-environment.test.ts still passes while an
 * emitter ignores the helper entirely, which is the state this repo was in
 * when localhost events reached the live project.
 *
 * Each assertion matches a CALL, not the import. Matching the bare identifier
 * stays green when the guard is deleted and the import is left behind.
 */
test("both PostHog emitters are gated on the deployment environment", () => {
  const server = read("lib/server-analytics.ts");
  const delivery = read("lib/analytics-capture.ts");
  const client = read("lib/analytics-client.ts");

  // Server: every export funnels through capture(), capture() through
  // postCapture(), and the gate sits inside postCapture, not at call sites.
  const captureBody = server.slice(
    server.indexOf("function capture("),
    server.indexOf("export function getServerPostHogClient"),
  );
  assert.match(captureBody, /postCapture\(/);
  assert.match(
    delivery.slice(delivery.indexOf("export function postCapture(")),
    /shouldEmitServerAnalytics\(process\.env\.VERCEL_ENV\)/,
  );

  // Browser: the gate is evaluated before the key is read, before the SDK is
  // downloaded and before posthog.init runs, inside the single init module.
  const gateIndex = client.indexOf("shouldEmitClientAnalytics({");
  assert.ok(gateIndex > -1, "expected a shouldEmitClientAnalytics call");
  assert.ok(
    gateIndex < client.indexOf("process.env.NEXT_PUBLIC_POSTHOG_KEY"),
    "the gate must run before the key is read",
  );
  assert.ok(
    gateIndex < client.indexOf('import("posthog-js")'),
    "the gate must be evaluated before the SDK is downloaded",
  );
  assert.ok(
    gateIndex < client.indexOf("posthog.init("),
    "the gate must be evaluated before posthog.init",
  );
});

test("signing out forgets the person before the session is dropped", () => {
  const source = read("components/app/SignOutButton.tsx");
  assert.ok(
    source.indexOf("resetBrowserAnalytics()") < source.indexOf('fetch("/api/auth/logout"'),
    "reset must run before the logout request",
  );
});

test("every tenant write request emits one api_mutation server event", () => {
  const source = read("lib/route-tenant.ts");
  assert.match(source, /trackServerEvent\(\s*"api_mutation"/);
  assert.match(source, /routePattern\(pathname\)/);
  assert.doesNotMatch(source.slice(source.indexOf("function recordApiMutation")), /path:\s*pathname/);
});

test("next.config.ts carries the PostHog proxy rewrite and trailing-slash flag", () => {
  const source = read("next.config.ts");
  assert.match(source, /ingest\/:path\*/);
  assert.match(source, /skipTrailingSlashRedirect/);
});

test("Vercel collector cannot append persisted traits after our analytics policy", () => {
  const source = read("app/layout.tsx");
  assert.doesNotMatch(source, /@vercel\/analytics|<Analytics|PrivacySafeAnalytics/);
  // PostHog remains mounted for content-free page and usage counts.
  assert.match(source, /<GrowthAnalytics\s*\/>/);
});

test("stripe webhook fires checkout_completed and subscription_active", () => {
  const source = read("app/api/stripe/webhook/route.ts");
  assert.match(source, /trackServerEvent\("checkout_completed"/);
  assert.match(source, /subscription_active/);
});

test("estimates POST route fires workspace_estimate_created", () => {
  const source = read("app/api/estimates/route.ts");
  assert.match(source, /workspace_estimate_created/);
});

test("authenticated first estimate emits the exact activation event after persistence", () => {
  const events = read("lib/analytics-events.ts");
  const persistence = read("lib/estimator-persistence.ts");

  assert.match(
    events,
    /FIRST_ESTIMATE_IN_WORKSPACE:\s*"first_estimate_in_workspace"/,
  );
  assert.match(persistence, /trackServerEvent/);
  assert.match(persistence, /Events\.FIRST_ESTIMATE_IN_WORKSPACE/);

  const durableSave = persistence.indexOf("await createEstimateFromGeneration");
  const activationEvent = persistence.indexOf("Events.FIRST_ESTIMATE_IN_WORKSPACE");
  assert.ok(durableSave >= 0, "expected an awaited durable estimate save");
  assert.ok(
    activationEvent > durableSave,
    "activation event must follow the awaited durable estimate save",
  );

  const eventCall = persistence.slice(activationEvent, activationEvent + 500);
  assert.doesNotMatch(eventCall, /promptText|rawText|generated|lineItems|rate/i);
});
