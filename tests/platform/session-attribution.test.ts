import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The campaign that brought a visitor has to survive the two clicks between
 * the landing and the signup.
 *
 * `captureGrowthEvent` read `window.location.search` at the moment of each
 * event, so `growth_landing_view` on `/?utm_source=linkedin` carried the
 * campaign and `trial_signup_handoff` on `/signup` carried nothing. Campaign
 * landings were countable and campaign conversions were not, which is the
 * measurement paid acquisition is bought on.
 *
 * These run the real module against a stubbed browser rather than asserting on
 * its source, so the freeze-once behaviour is exercised the way a session
 * exercises it.
 */

type StoreState = { store: Map<string, string>; throwOnWrite?: boolean };

function installBrowser(
  url: string,
  referrer: string,
  state: StoreState,
): () => void {
  const parsed = new URL(url);
  const globals = globalThis as Record<string, unknown>;
  const previous = { window: globals.window, document: globals.document };

  globals.window = {
    location: { search: parsed.search, pathname: parsed.pathname },
    sessionStorage: {
      getItem: (key: string) => state.store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (state.throwOnWrite) throw new Error("storage blocked");
        state.store.set(key, value);
      },
    },
  };
  globals.document = { referrer };

  return () => {
    globals.window = previous.window;
    globals.document = previous.document;
  };
}

async function loadModule() {
  // Fresh import each time is unnecessary: the module keeps no state of its
  // own, which is itself the contract (the session does, in sessionStorage).
  return import("../../lib/analytics-utm");
}

test("a conversion two pages later still carries the landing campaign", async () => {
  const state: StoreState = { store: new Map() };
  const { captureSessionAttribution } = await loadModule();

  let restore = installBrowser(
    "https://production-engine.com/?utm_source=linkedin&utm_campaign=launch",
    "https://www.linkedin.com/feed/",
    state,
  );
  const landing = captureSessionAttribution();
  restore();

  assert.equal(landing?.utm_source, "linkedin");
  assert.equal(landing?.utm_campaign, "launch");
  assert.equal(landing?.landing_path, "/");
  assert.equal(landing?.referrer_host, "www.linkedin.com");

  // Two clicks later, on a URL with no campaign on it at all.
  restore = installBrowser(
    "https://production-engine.com/signup",
    "https://production-engine.com/pricing",
    state,
  );
  const conversion = captureSessionAttribution();
  restore();

  assert.equal(
    conversion?.utm_source,
    "linkedin",
    "the signup event is the one that has to name the campaign",
  );
  assert.equal(conversion?.utm_campaign, "launch");
  assert.equal(
    conversion?.landing_path,
    "/",
    "the landing path is where the session started, not where it ended",
  );
  assert.equal(
    conversion?.referrer_host,
    "www.linkedin.com",
    "an internal page must not overwrite the referrer with our own host",
  );
});

test("ad-platform click ids are captured, not just utm labels", async () => {
  const state: StoreState = { store: new Map() };
  const { captureSessionAttribution } = await loadModule();
  const restore = installBrowser(
    "https://production-engine.com/?gclid=abc123&fbclid=xyz789",
    "",
    state,
  );
  const snapshot = captureSessionAttribution();
  restore();

  assert.equal(snapshot?.gclid, "abc123");
  assert.equal(snapshot?.fbclid, "xyz789");
  assert.equal(
    snapshot?.referrer_host,
    "direct",
    "no referrer is direct, not empty",
  );
});

test("a direct visit records no campaign rather than an empty one", async () => {
  const state: StoreState = { store: new Map() };
  const { captureSessionAttribution } = await loadModule();
  const restore = installBrowser("https://production-engine.com/pricing", "", state);
  const snapshot = captureSessionAttribution();
  restore();

  assert.equal(snapshot?.utm_source, undefined);
  assert.equal(snapshot?.gclid, undefined);
  assert.equal(snapshot?.landing_path, "/pricing");
});

test("blocked storage still attributes the event in hand", async () => {
  const state: StoreState = { store: new Map(), throwOnWrite: true };
  const { captureSessionAttribution } = await loadModule();
  const restore = installBrowser(
    "https://production-engine.com/?utm_source=newsletter",
    "",
    state,
  );
  const snapshot = captureSessionAttribution();
  restore();

  assert.equal(
    snapshot?.utm_source,
    "newsletter",
    "a browser that refuses sessionStorage must not drop the event outright",
  );
});

test("reading outside a browser is null, not a crash", async () => {
  const { readSessionAttribution, captureSessionAttribution } = await loadModule();
  const globals = globalThis as Record<string, unknown>;
  const previous = globals.window;
  globals.window = undefined;
  assert.equal(readSessionAttribution(), null);
  assert.equal(captureSessionAttribution(), null);
  globals.window = previous;
});

test("the growth component no longer reads the current URL for attribution", () => {
  const code = readFileSync(
    new URL("../../components/growth/GrowthAnalytics.tsx", import.meta.url),
    "utf8",
  );
  assert.match(code, /captureSessionAttribution\(\)/);
  assert.doesNotMatch(
    code,
    /readUtmAttribution\(window\.location\.search\)/,
    "reading the live URL is what left every conversion unattributed",
  );
  assert.doesNotMatch(
    code,
    /referrer_host:/,
    "the landing effect reruns on every public path change, so computing referrer_host there overwrites the real referrer with our own host",
  );
});
