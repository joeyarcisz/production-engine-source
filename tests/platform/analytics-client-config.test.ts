/**
 * The two browser analytics shapes, asserted as data. Marketing stays the
 * privacy-hardened profile; product retains only coarse event counting.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  isProductSurface,
  marketingAnalyticsConfig,
  modeForPathname,
  productAnalyticsConfig,
} from "../../lib/analytics-client-config";
import { routePattern } from "../../lib/server-analytics";

test("signed-in surfaces are product mode, everything else is marketing", () => {
  for (const path of ["/app", "/app/getting-started", "/platform", "/platform/tenants/x"]) {
    assert.equal(isProductSurface(path), true, path);
    assert.equal(modeForPathname(path), "product", path);
  }
  for (const path of ["/", "/estimator", "/sign-in", "/signup/verify/abc", "/application", null, undefined, ""]) {
    assert.equal(isProductSurface(path), false, String(path));
    assert.equal(modeForPathname(path), "marketing", String(path));
  }
});

test("marketing config records nothing that persists or replays", () => {
  const config = marketingAnalyticsConfig();
  assert.equal(config.api_host, "/ingest");
  assert.equal(config.autocapture, false);
  assert.equal(config.capture_pageview, false);
  assert.equal(config.capture_pageleave, false);
  assert.equal(config.disable_persistence, true);
  assert.equal(config.disable_session_recording, true);
  assert.equal(config.disable_surveys, true);
  assert.equal(config.person_profiles, "never");
});

test("both modes disable all automatic content channels", () => {
  for (const config of [marketingAnalyticsConfig(), productAnalyticsConfig()]) {
    for (const key of ["autocapture", "rageclick", "capture_dead_clicks", "capture_heatmaps", "capture_exceptions", "capture_performance", "enable_recording_console_log"] as const) {
      assert.equal(config[key], false, key);
    }
    assert.equal(config.disable_session_recording, true);
    assert.equal(config.disable_surveys, true);
    assert.equal(config.disable_external_dependency_loading, true);
    assert.equal(config.mask_all_text, true);
    assert.equal(typeof config.before_send, "function");
  }
  const config = productAnalyticsConfig();
  assert.equal(config.person_profiles, "identified_only");
  assert.equal(config.disable_persistence, false);
  assert.equal(config.persistence, "localStorage+cookie");
  assert.equal(config.capture_pageview, "history_change");
  assert.equal(config.capture_pageleave, true);
});

test("routePattern collapses ids so one route is one value", () => {
  assert.equal(
    routePattern("/api/projects/cmtmiszfg0001jx04eetcew57/call-sheets/42"),
    "/api/projects/:id/call-sheets/:id",
  );
  assert.equal(
    routePattern("/api/estimates/0b3f5c1a-1234-4abc-9def-0123456789ab/send"),
    "/api/estimates/:id/send",
  );
  assert.equal(
    routePattern("/api/auth/invites/_-QSlrTSSPRX4oRtzwQiXGexgbm1hHGV5dmjVUhip4c/accept"),
    "/api/auth/invites/:id/accept",
  );
  assert.equal(routePattern("/api/app/onboarding"), "/api/app/onboarding");
});
