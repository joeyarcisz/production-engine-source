import assert from "node:assert/strict";
import test from "node:test";

/**
 * Public pages fetch posthog-js only after the page has loaded and gone idle,
 * so a visitor can click a CTA and navigate away before the SDK exists. That
 * click used to be safe because the SDK was already there to flush it on
 * pagehide. These run the real module against a stubbed browser to show the
 * click still leaves: queued, then sent by beacon when the page is hidden.
 *
 * Nothing here lets the stubbed page reach its load event, so the SDK import
 * itself is never started.
 */

const KEY = "phx_queue_test";

type Listener = () => void;

interface StubBrowser {
  listeners: Map<string, Listener[]>;
  timers: number[];
  beacons: Array<{ url: string; body: Blob }>;
  window: Record<string, unknown>;
  fire(type: string): void;
  restore(): void;
}

function installBrowser(url: string): StubBrowser {
  const parsed = new URL(url);
  const globals = globalThis as Record<string, unknown>;
  const previous = {
    window: globals.window,
    document: globals.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    key: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
  };

  const listeners = new Map<string, Listener[]>();
  const timers: number[] = [];
  const beacons: Array<{ url: string; body: Blob }> = [];
  const window: Record<string, unknown> = {
    location: { hostname: parsed.hostname, href: parsed.href, pathname: parsed.pathname },
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    setTimeout: (_run: Listener, ms: number) => {
      timers.push(ms);
      return timers.length;
    },
  };
  globals.window = window;
  globals.document = { readyState: "loading", referrer: "https://www.linkedin.com/feed/" };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      sendBeacon: (beaconUrl: string, body: Blob) => {
        beacons.push({ url: beaconUrl, body });
        return true;
      },
    },
  });
  process.env.NEXT_PUBLIC_POSTHOG_KEY = KEY;
  delete process.env.NEXT_PUBLIC_VERCEL_ENV;

  return {
    listeners,
    timers,
    beacons,
    window,
    fire: (type) => {
      for (const listener of listeners.get(type) ?? []) listener();
    },
    restore: () => {
      globals.window = previous.window;
      globals.document = previous.document;
      if (previous.navigator) Object.defineProperty(globalThis, "navigator", previous.navigator);
      if (previous.key === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
      else process.env.NEXT_PUBLIC_POSTHOG_KEY = previous.key;
      if (previous.vercelEnv !== undefined) process.env.NEXT_PUBLIC_VERCEL_ENV = previous.vercelEnv;
    },
  };
}

function analyticsState(browser: StubBrowser) {
  return browser.window.__peAnalytics as
    | { mode: string; loading: boolean; client: unknown; queue: unknown[] }
    | undefined;
}

test("a public page does not start the SDK download before the page has loaded", async () => {
  const { ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const browser = installBrowser("https://production-engine.com/");
  try {
    assert.equal(ensureBrowserAnalytics("marketing"), true);
    const state = analyticsState(browser);
    assert.equal(state?.mode, "marketing");
    assert.equal(state?.loading, false);
    assert.equal(state?.client, null);
    assert.equal(browser.listeners.get("load")?.length, 1);
    assert.equal(browser.listeners.get("pagehide")?.length, 1);
    // A cap, so a page whose load event never fires still gets analytics.
    assert.deepEqual(browser.timers, [8000]);
  } finally {
    browser.restore();
  }
});

test("a CTA click before the SDK arrives is sent by beacon when the page is hidden", async () => {
  const { captureBrowserEvent, ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const browser = installBrowser("https://production-engine.com/?utm_source=linkedin");
  try {
    ensureBrowserAnalytics("marketing");
    captureBrowserEvent("growth_cta_click", { cta_id: "home_hero_trial", page_path: "/" });
    captureBrowserEvent("trial_signup_handoff", { cta_id: "home_hero_trial", page_path: "/" });
    assert.equal(analyticsState(browser)?.queue.length, 2);
    assert.equal(browser.beacons.length, 0);

    browser.fire("pagehide");

    assert.equal(browser.beacons.length, 1);
    const [{ url, body }] = browser.beacons;
    assert.equal(url, "/ingest/e/");
    assert.equal(body.type, "application/json");
    const batch = JSON.parse(await body.text()) as Array<{
      event: string;
      timestamp: string;
      properties: Record<string, unknown>;
    }>;
    assert.deepEqual(
      batch.map((event) => event.event),
      ["growth_cta_click", "trial_signup_handoff"],
    );
    for (const event of batch) {
      assert.ok(!Number.isNaN(Date.parse(event.timestamp)));
      assert.equal(event.properties.token, KEY);
      assert.equal(event.properties.cta_id, undefined);
      assert.equal(event.properties.$current_url, undefined);
      assert.equal(event.properties.$pathname, undefined);
      assert.equal(event.properties.$referring_domain, undefined);
      assert.equal(event.properties.$process_person_profile, false);
      assert.equal(event.properties.pe_delivery, "unload_beacon");
    }
    // One anonymous id for the page, as the SDK would have used.
    assert.equal(batch[0].properties.distinct_id, batch[1].properties.distinct_id);

    // A page restored from the back-forward cache must not send them twice.
    assert.equal(analyticsState(browser)?.queue.length, 0);
    browser.fire("pagehide");
    assert.equal(browser.beacons.length, 1);
  } finally {
    browser.restore();
  }
});

test("an event property cannot override the token or opt a visitor into a profile", async () => {
  const { captureBrowserEvent, ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const browser = installBrowser("https://production-engine.com/pricing");
  try {
    ensureBrowserAnalytics("marketing");
    captureBrowserEvent("booking_cta_clicked", {
      token: "someone-else",
      $process_person_profile: true,
    });
    browser.fire("pagehide");
    const [event] = JSON.parse(await browser.beacons[0].body.text()) as Array<{
      properties: Record<string, unknown>;
    }>;
    assert.equal(event.properties.token, KEY);
    assert.equal(event.properties.$process_person_profile, false);
  } finally {
    browser.restore();
  }
});

/** Records what the client module asks of posthog-js, in order. */
function fakeSdk() {
  const calls: string[] = [];
  const sdk = {
    init: (key: string) => calls.push(`init ${key}`),
    capture: (event: string) => calls.push(`capture ${event}`),
    captureException: () => calls.push("captureException"),
  };
  return { calls, sdk: sdk as unknown as import("posthog-js").PostHog };
}

test("a signed-in page initialises the SDK it imports as soon as it is handed over", async () => {
  const { adoptBrowserClient, captureBrowserException, ensureBrowserAnalytics } = await import(
    "../../lib/analytics-client"
  );
  const browser = installBrowser("https://production-engine.com/app/estimates");
  try {
    ensureBrowserAnalytics("product");
    captureBrowserException(new Error("before the SDK"));
    const { calls, sdk } = fakeSdk();

    // Synchronous: nothing awaited between the hand-off and init.
    adoptBrowserClient(sdk);
    assert.deepEqual(calls, [`init ${KEY}`, "capture browser_error"]);
    assert.equal(analyticsState(browser)?.client, sdk);
    assert.equal(analyticsState(browser)?.queue.length, 0);

    // A second hand-off (the dynamic import resolving) does not init twice.
    adoptBrowserClient(sdk);
    assert.equal(calls.filter((call) => call.startsWith("init")).length, 1);
  } finally {
    browser.restore();
  }
});

test("the hand-off starts nothing where the deployment gate is closed", async () => {
  const { adoptBrowserClient, ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const browser = installBrowser("http://localhost:3000/app/estimates");
  try {
    assert.equal(ensureBrowserAnalytics("product"), false);
    const { calls, sdk } = fakeSdk();
    adoptBrowserClient(sdk);
    assert.deepEqual(calls, []);
    assert.equal(analyticsState(browser), undefined);
  } finally {
    browser.restore();
  }
});

test("a developer machine queues nothing and sends nothing", async () => {
  const { captureBrowserEvent, ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const browser = installBrowser("http://localhost:3000/");
  try {
    assert.equal(ensureBrowserAnalytics("marketing"), false);
    captureBrowserEvent("growth_cta_click", { cta_id: "home_hero_trial" });
    assert.equal(analyticsState(browser), undefined);
    assert.equal(browser.listeners.size, 0);
    assert.deepEqual(browser.timers, []);
  } finally {
    browser.restore();
  }
});

test("queued beacon excludes synthetic Google content and retains numeric usage", async () => {
  const { captureBrowserEvent, ensureBrowserAnalytics } = await import("../../lib/analytics-client");
  const marker = "SYNTHETIC_GOOGLE_CONTENT_BEACON";
  const browser = installBrowser(`https://production-engine.com/${marker}?q=${marker}`);
  try {
    ensureBrowserAnalytics("marketing");
    captureBrowserEvent("assistant_run_completed", {
      latencyMs: 37, output: { text: marker }, error: marker, email: `${marker}@example.test`,
      $current_url: marker, $set: { name: marker }, arbitrary: 42,
    });
    captureBrowserEvent(marker, { latencyMs: 1 });
    browser.fire("pagehide");
    const body = await browser.beacons[0].body.text();
    assert.ok(!body.includes(marker));
    const batch = JSON.parse(body);
    assert.equal(batch.length, 1);
    assert.equal(batch[0].event, "assistant_run_completed");
    assert.equal(batch[0].properties.latencyMs, 37);
    assert.equal(batch[0].properties.arbitrary, undefined);
  } finally { browser.restore(); }
});

test("mode transitions never restart recording and identity excludes imported fields", async () => {
  const { adoptBrowserClient, ensureBrowserAnalytics, identifyProductUser, captureBrowserException } = await import("../../lib/analytics-client");
  const browser = installBrowser("https://production-engine.com/");
  const marker = "SYNTHETIC_GOOGLE_IDENTITY";
  const calls: unknown[][] = [];
  const sdk = {
    init: () => {}, set_config: () => {},
    startSessionRecording: () => calls.push(["start"]), stopSessionRecording: () => calls.push(["stop"]),
    identify: (...args: unknown[]) => calls.push(["identify", ...args]),
    register: (...args: unknown[]) => calls.push(["register", ...args]),
    capture: (...args: unknown[]) => calls.push(["capture", ...args]),
    captureException: (...args: unknown[]) => calls.push(["rawException", ...args]),
    reset: () => calls.push(["reset"]),
  };
  try {
    ensureBrowserAnalytics("marketing");
    adoptBrowserClient(sdk as unknown as import("posthog-js").PostHog);
    ensureBrowserAnalytics("product");
    ensureBrowserAnalytics("marketing");
    identifyProductUser({ userId: "cm00000000000000000000002", tenantId: "cm00000000000000000000001",
      email: marker, userName: marker, role: marker, tenantSlug: marker, tenantName: marker, tenantStatus: marker, planTier: marker });
    captureBrowserException(new Error(marker));
    assert.equal(calls.filter(([call]) => call === "start").length, 0);
    assert.equal(calls.filter(([call]) => call === "stop").length, 3);
    assert.ok(!JSON.stringify(calls).includes(marker));
    assert.deepEqual(calls.find(([call]) => call === "identify"), ["identify", "cm00000000000000000000002"]);
    assert.deepEqual(calls.find(([call]) => call === "capture"), ["capture", "browser_error", { errorCount: 1 }]);
    assert.equal(calls.filter(([call]) => call === "rawException").length, 0);
  } finally { browser.restore(); }
});
