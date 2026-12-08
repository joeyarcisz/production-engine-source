import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MARKETING_INDEXABLE, marketingRobots } from "@/lib/seo";

const landing = readFileSync(
  new URL("../../app/page.tsx", import.meta.url),
  "utf8",
);
const requestAccessRoute = readFileSync(
  new URL("../../app/api/marketing/request-access/route.ts", import.meta.url),
  "utf8",
);
const requestAccessForm = readFileSync(
  new URL("../../app/request-access/RequestAccessForm.tsx", import.meta.url),
  "utf8",
);
const pricing = readFileSync(
  new URL("../../app/pricing/page.tsx", import.meta.url),
  "utf8",
);
const robots = readFileSync(
  new URL("../../app/robots.ts", import.meta.url),
  "utf8",
);
const layout = readFileSync(
  new URL("../../app/layout.tsx", import.meta.url),
  "utf8",
);

test("landing page kills every mailto CTA in favor of the estimator and request-access", () => {
  assert.doesNotMatch(landing, /mailto:/);
  assert.match(landing, /href="\/estimator"/);
  assert.match(landing, /href="\/request-access"/);
});

test("pricing routes guided onboarding through the persisted intake instead of email", () => {
  assert.doesNotMatch(pricing, /mailto:/);
  assert.match(
    pricing,
    /href="\/request-access\?from=pricing&intent=demo&topic=guided%20implementation"/,
  );
});

test("request access separates demo and paid onboarding booking paths", () => {
  assert.match(requestAccessForm, /value="demo"/);
  assert.match(requestAccessForm, /value="onboarding"/);
  assert.match(
    requestAccessForm,
    /Paid onboarding is reserved for active Studio and Company\s+workspaces/,
  );
  assert.match(requestAccessForm, /booking_cta_clicked/);
  assert.match(requestAccessRoute, /marketingBookingUrl/);
  assert.match(requestAccessRoute, /bookingIntent/);
  assert.match(requestAccessRoute, /onboardingPlan/);
  assert.match(requestAccessRoute, /paidOnboardingWorkspace/);
  assert.match(requestAccessRoute, /Promise\.allSettled/);
  assert.match(requestAccessRoute, /confirmationEmailAccepted/);
  assert.match(requestAccessRoute, /bookingUrl: data\.bookingIntent === "demo"/);
});

test("request-access API is public (no tenant gate), rate-limited, and honeypot-guarded", () => {
  assert.match(requestAccessRoute, /rateLimitGuard/);
  assert.match(requestAccessRoute, /website/);
  assert.doesNotMatch(requestAccessRoute, /withTenantRoute/);
});

test("robots stays fully disallowed until the deliberate Gate-1 flip", () => {
  assert.match(robots, /disallow/i);
});

test("root layout metadata follows the marketing-indexability switch", () => {
  // app/layout.tsx no longer hardcodes { index: false }: it reads the
  // shared marketingRobots() switch in lib/seo.ts (see
  // tests/platform/public-page-metadata.test.ts for the wiring check).
  // Asserting a pinned branch here made this test a lie on the other side
  // of the launch flip (the trap tests/growth-distribution.test.mjs
  // documents), so it asserts the wiring both ways instead: layout reads
  // the switch, and the switch and the resolved robots value agree.
  assert.match(layout, /marketingRobots\(\)/);
  assert.equal(marketingRobots().index, MARKETING_INDEXABLE);
});
