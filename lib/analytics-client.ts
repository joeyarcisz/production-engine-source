/**
 * The one place the browser initialises PostHog.
 *
 * instrumentation-client.ts calls ensureBrowserAnalytics() before any React
 * code runs, choosing the mode from the URL. GrowthAnalytics and
 * ProductAnalytics call it again and get the same client back.
 *
 * posthog-js is the largest script the public site would load (about 220 KB
 * before compression), so nothing on a public page imports it statically. This
 * module fetches it with a dynamic import, at a time that depends on the mode:
 *
 *   product    Immediately. Signed-in pages also import the SDK statically
 *              through ProductAnalytics, which hands it to adoptBrowserClient()
 *              as its module loads, so init runs before React hydrates and
 *              coarse analytics start before hydration.
 *   marketing  After the load event, when the main thread is idle, so the
 *              download and evaluation never compete with hydration on a
 *              phone. Calls made before then wait in a queue and replay in
 *              order, with their original timestamps.
 *
 * A marketing event can still be queued when the visitor leaves: a CTA click
 * can navigate before the SDK arrives. beaconQueuedCaptures() sends those on
 * pagehide with navigator.sendBeacon, the transport posthog-js itself uses
 * for its unload flush, so the click is not lost.
 *
 * State lives on `window`, not in module state, because instrumentation-client
 * is its own bundle entry and a module-level flag could exist twice.
 *
 * Gate order is deliberate and tested: the deployment check runs before the
 * key is read, before the SDK is downloaded and before init is reached, so a
 * developer machine or a preview deployment never writes into the live
 * project and never fetches the SDK.
 */
import { nativeAnalyticsId, sanitizeAnalyticsEvent } from "./analytics-content-policy";
import type { PostHog } from "posthog-js";
import { shouldEmitClientAnalytics } from "./analytics-environment";
import {
  browserAnalyticsConfig,
  type BrowserAnalyticsMode,
} from "./analytics-client-config";

type EventProperties = Record<string, unknown>;

/** A capture that has not reached posthog-js yet, kept as data for the beacon. */
interface QueuedCapture {
  event: string;
  properties: EventProperties;
  timestamp: Date;
}

interface QueuedCall {
  run: (client: PostHog) => void;
  capture?: QueuedCapture;
}

interface BrowserAnalytics {
  mode: BrowserAnalyticsMode;
  key: string;
  client: PostHog | null;
  loading: boolean;
  queue: QueuedCall[];
}

declare global {
  interface Window {
    __peAnalytics?: BrowserAnalytics;
  }
}

export function ensureBrowserAnalytics(mode: BrowserAnalyticsMode): boolean {
  if (typeof window === "undefined") return false;
  if (
    !shouldEmitClientAnalytics({
      hostname: window.location.hostname,
      vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
    })
  ) {
    return false;
  }

  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return false;

  const state = window.__peAnalytics;
  if (!state) {
    window.__peAnalytics = { mode, key, client: null, loading: false, queue: [] };
    if (mode === "product") {
      loadClient();
    } else {
      afterPageSettles(loadClient);
      window.addEventListener("pagehide", beaconQueuedCaptures);
    }
    return true;
  }

  // A client-side navigation between the public site and the signed-in
  // product without a full page load. Sign-in and signup both hard-navigate,
  // so this is the rare path, and it is best effort. A client that has not
  // loaded yet picks up the new mode when it initialises.
  if (state.mode !== mode) {
    state.mode = mode;
    if (state.client) {
      state.client.set_config(browserAnalyticsConfig(mode));
      state.client.stopSessionRecording();
    } else if (mode === "product") {
      loadClient();
    }
  }
  return true;
}

function loadClient(): void {
  const state = window.__peAnalytics;
  if (!state || state.loading || state.client) return;
  state.loading = true;
  import("posthog-js").then(
    ({ default: posthog }) => startClient(posthog),
    () => {
      // The chunk did not download (offline, or a deploy retired it). The
      // page carries on without analytics; queued captures still leave on
      // pagehide.
    },
  );
}

/**
 * ProductAnalytics imports posthog-js statically and passes it here as its
 * module is evaluated. On a signed-in page that is always before React
 * hydrates, which is where init ran when instrumentation-client imported the
 * SDK directly. The dynamic import usually resolves before hydration too, but
 * nothing orders the two. Before the deployment gate has passed there is no
 * state, and nothing starts.
 */
export function adoptBrowserClient(posthog: PostHog): void {
  startClient(posthog);
}

function startClient(posthog: PostHog): void {
  const state = typeof window === "undefined" ? undefined : window.__peAnalytics;
  if (!state || state.client) return;
  posthog.init(state.key, browserAnalyticsConfig(state.mode));
  state.client = posthog;
  for (const call of state.queue.splice(0)) call.run(posthog);
}

/**
 * Waits for the load event and then an idle moment. A browser without
 * requestIdleCallback gets the next task after load instead. The cap covers a
 * page whose load event is held open by a slow third-party frame.
 */
function afterPageSettles(run: () => void): void {
  const whenIdle = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(run, { timeout: 2000 });
    } else {
      window.setTimeout(run, 0);
    }
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
  window.setTimeout(run, 8000);
}

function withClient(run: (client: PostHog) => void): void {
  const state = typeof window === "undefined" ? undefined : window.__peAnalytics;
  if (!state) return;
  if (state.client) run(state.client);
  else state.queue.push({ run });
}

/**
 * Sends one event now, or once posthog-js has loaded.
 *
 * A live capture takes the SDK's ordinary batched path, which flushes by
 * beacon on pagehide. Only a queued capture passes options, to keep the time
 * it happened, and posthog-js sends any capture that has options on its own
 * rather than in the batch; that is limited to the few events replayed when
 * the SDK arrives.
 */
export function captureBrowserEvent(event: string, properties: EventProperties = {}): void {
  const state = typeof window === "undefined" ? undefined : window.__peAnalytics;
  if (!state) return;
  const safe = sanitizeAnalyticsEvent(event, properties);
  if (!safe) return;
  if (state.client) {
    state.client.capture(safe.event, safe.properties);
    return;
  }
  const timestamp = new Date();
  state.queue.push({
    run: (client) => client.capture(safe.event, safe.properties, { timestamp }),
    capture: { ...safe, timestamp },
  });
}

export function captureBrowserException(error: unknown): void {
  void error; // Exception messages and stacks never enter analytics.
  captureBrowserEvent("browser_error", { errorCount: 1 });
}

/**
 * Marketing captures still queued when the page is hidden, sent in the shape
 * posthog-js sends an uncompressed batch. Only the anonymous marketing mode
 * does this: nothing here is tied to a person, and no profile is created.
 * The same content policy applies here and at the final SDK send boundary.
 * pe_delivery distinguishes this transport.
 */
function beaconQueuedCaptures(): void {
  const state = window.__peAnalytics;
  if (!state || state.client || state.mode !== "marketing") return;
  const captures = state.queue.flatMap((call) => (call.capture ? [call.capture] : []));
  if (captures.length === 0 || typeof navigator.sendBeacon !== "function") return;
  // Dropped whether or not the beacon is accepted, so a page restored from
  // the back-forward cache cannot send the same events a second time.
  state.queue = state.queue.filter((call) => !call.capture);

  const distinctId = anonymousId();
  const batch = captures.flatMap(({ event, properties, timestamp }) => {
    const safe = sanitizeAnalyticsEvent(event, properties);
    return safe ? [{
      ...safe,
      timestamp: timestamp.toISOString(),
      properties: {
        ...safe.properties,
        token: state.key,
        distinct_id: distinctId,
        $process_person_profile: false,
        pe_delivery: "unload_beacon",
        product: "production-engine",
        surface: "web",
        environment: "production",
      },
    }] : [];
  });
  navigator.sendBeacon(
    "/ingest/e/",
    new Blob([JSON.stringify(batch)], { type: "application/json" }),
  );
}

/** Marketing mode keeps no id between page loads, so a fresh one matches it. */
function anonymousId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export interface ProductIdentity {
  userId: string;
  email: string;
  userName: string;
  role: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  tenantStatus: string;
  planTier: string;
}

/** Attribute usage to opaque native IDs only. No person or workspace profile data. */
export function identifyProductUser(identity: ProductIdentity): void {
  if (!ensureBrowserAnalytics("product")) return;
  const userId = nativeAnalyticsId(identity.userId);
  const tenantId = nativeAnalyticsId(identity.tenantId);
  withClient((client) => {
    if (userId) client.identify(userId);
    else client.reset();
    client.register({ tenant_id: tenantId ?? null });
  });
}

/**
 * Forget the person on sign-out so the next visitor in this browser is not
 * attributed to the previous member.
 */
export function resetBrowserAnalytics(): void {
  withClient((client) => client.reset());
}
