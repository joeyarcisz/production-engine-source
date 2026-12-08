/**
 * Authenticated pages must report the truth in their status line.
 *
 * This is an observability contract, not a UX one. Error monitoring exists as
 * of 2026-07-31 (instrumentation.ts) but is optional and off without a
 * SENTRY_DSN, which is CI's configuration and the owner's current state, so an
 * HTTP status is still the only signal a monitor can always act on. A tenancy
 * bug on /app/settings once reached production and survived an audit while
 * silently dropping its QuickBooks and Billing sections, because the response
 * said 200 the whole time.
 *
 * The cause was a Suspense boundary above the authenticated tree
 * (app/app/loading.tsx and fifteen segment-level siblings): Next flushes the
 * shell, and the status with it, before any page body runs, so a later throw
 * or notFound() can no longer change the answer. Those files are gone.
 * tests/platform/authenticated-status-honesty.test.ts keeps them gone and
 * carries the measurements; this spec proves the behaviour over real HTTP.
 *
 * Every case here answered 200 before the fix, except the healthy one, which
 * must keep answering 200 after it.
 */
import { expect, test } from "@playwright/test";
import { requireEnv, seedFixture, signIn, skipUnless } from "./helpers/env";

/**
 * The probe route (app/app/system/status-probe/page.tsx) is the only way to
 * make an authenticated page fail on demand; every real route either succeeds
 * or notFound()s. It is gated on PE_STATUS_PROBE, which playwright.config.mjs
 * sets for the server it starts. This deliberately fails rather than skips
 * when the gate is off: a quietly-skipped status test is the same class of
 * false green that scripts/assert-e2e-honest.mjs exists to prevent.
 */
const PROBE = "/app/system/status-probe";

async function statusOf(page: import("@playwright/test").Page, path: string): Promise<number> {
  const response = await page.goto(path, {
    waitUntil: "domcontentloaded",
    timeout: 120_000,
  });
  expect(response, `${path} must produce a response`).toBeTruthy();
  return response!.status();
}

test.describe("authenticated status codes (seeded tenants A and B)", () => {
  test.beforeEach(async ({ page }) => {
    skipUnless("tenantA");
    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  });

  test("a healthy authenticated page still answers 200", async ({ page }) => {
    expect(await statusOf(page, "/app/people")).toBe(200);

    // Paired positive: a 200 on a page that rendered nothing would prove
    // nothing. "Logout" only renders inside the authenticated shell, so it
    // proves the session took and the page body actually came up.
    await expect(page.locator("body")).toContainText(/logout/i);
    expect(new URL(page.url()).pathname, "must not have bounced to sign-in").toMatch(/^\/app/);
  });

  test("a page that THROWS does not report success", async ({ page }) => {
    const ok = await statusOf(page, `${PROBE}?mode=ok`);
    expect(
      ok,
      `${PROBE} answered ${ok}. The probe route is gated on PE_STATUS_PROBE=1; ` +
        "playwright.config.mjs sets it for the server it starts. Set it on the " +
        "server under test when pointing PLAYWRIGHT_BASE_URL at your own."
    ).toBe(200);

    const status = await statusOf(page, `${PROBE}?mode=throw`);
    expect(
      status,
      "A server render that threw answered a 2xx. This is the exact failure " +
        "that hid the /app/settings tenancy bug: status-code monitoring can " +
        "never catch a page that reports success while failing."
    ).toBeGreaterThanOrEqual(500);
  });

  /**
   * app/app/error.tsx is the shared fallback for every authenticated section
   * that has no nearer boundary. Two separate claims, both easy to get wrong:
   *
   * 1. It must not soften the status. A route-level loading.tsx flushes a 200
   *    before the page body runs, which is why none exist. An error.tsx is a
   *    different mechanism, a React error boundary rather than a Suspense
   *    boundary, so nothing is flushed early and the throw still decides the
   *    response. Asserted here rather than assumed, on the same probe route
   *    that answered 500 before the boundary was added.
   * 2. It must show the reference. error.digest is the only correlation key a
   *    producer can read off the screen and quote, and it is the same value
   *    the server log line and the monitoring event carry. Next serves the
   *    initial HTML for a thrown page empty and renders the boundary after
   *    hydration, so this waits for the text rather than reading the response
   *    body.
   */
  test("the shared /app error boundary keeps the 500 and prints the reference", async ({ page }) => {
    const status = await statusOf(page, `${PROBE}?mode=throw`);
    expect(
      status,
      "Adding app/app/error.tsx softened the status of a throwing page. That " +
        "would repeat the loading.tsx failure: an error caught above the " +
        "transport leaves status-code monitoring blind."
    ).toBeGreaterThanOrEqual(500);

    await expect(
      page.locator("body"),
      "The shared boundary did not render. The section fell through to Next's " +
        "built-in error page, which sits outside the app shell and offers no " +
        "way back."
    ).toContainText(/this section could not be loaded/i);
    await expect(
      page.locator("body"),
      "The boundary rendered without an error id. Without it a support " +
        "message says only that the app broke, and nothing ties it to the " +
        "server log line or the monitoring event."
    ).toContainText(/error id:\s*\S+/i);
  });

  test("a page that calls notFound() answers 404", async ({ page }) => {
    expect(await statusOf(page, `${PROBE}?mode=notfound`)).toBe(404);
  });

  test("a detail route with an unknown id answers 404", async ({ page }) => {
    expect(await statusOf(page, "/app/clients/definitely-not-a-real-client-id")).toBe(404);
    expect(await statusOf(page, "/app/people/definitely-not-a-real-person-id")).toBe(404);
  });

  test("a detail route holding ANOTHER tenant's real id answers 404", async ({ page }) => {
    skipUnless("seedFixture");
    const foreign = seedFixture().b;

    // Nothing cross-tenant renders either way (tests/e2e/two-tenant-isolation.spec.ts
    // proves that). What is asserted here is that the transport agrees.
    expect(await statusOf(page, `/app/people/${foreign.personId}`)).toBe(404);
    expect(await statusOf(page, `/app/clients/${foreign.clientId}`)).toBe(404);
  });

  /**
   * Four detail routes that did not answer honestly.
   *
   * /app/vendors/[id] was the dead end. Its tenant-scope callback returned
   * null for "no such vendor", and runPageInTenantScope already uses null for
   * "no session", so the page could not tell the two apart and sent a
   * perfectly valid signed-in producer to /sign-in (a real 307, measured).
   * Its own notFound() line sat below that guard, unreachable.
   *
   * The other three resolved nothing on the server at all: the page handed
   * the id to a client component that fetched it later, so a stale bookmark
   * rendered a full shell around no record and reported 200.
   *
   * Every case below is paired: a bogus id and ANOTHER tenant's real id must
   * produce the same 404. A distinguishable "exists, but not yours" would
   * confirm the existence of another workspace's record.
   */
  const DETAIL_ROUTES = [
    { name: "vendors", base: "/app/vendors", key: "vendorId" },
    { name: "estimates", base: "/app/estimates", key: "estimateId" },
    { name: "documents", base: "/app/documents", key: "documentId" },
    { name: "cast", base: "/app/production/cast", key: "castMemberId" },
  ] as const;

  for (const route of DETAIL_ROUTES) {
    test(`${route.base}/[id] answers 404 for an id that does not exist`, async ({ page }) => {
      const status = await statusOf(page, `${route.base}/definitely-not-a-real-${route.name}-id`);
      // Checked BEFORE the status, because page.goto follows redirects: the
      // vendors bug answered a 307 to /sign-in, and by the time Playwright
      // reports a status it is the sign-in page's own 200. The landing path is
      // what exposes it.
      expect(
        new URL(page.url()).pathname,
        `${route.base} bounced a signed-in user to ${new URL(page.url()).pathname} ` +
          "for a missing record. The page confused 'no such record' with 'no " +
          "session': it logged the producer out instead of saying the record " +
          "is gone."
      ).toMatch(/^\/app/);
      expect(
        status,
        `${route.base} answered ${status} for a missing record. 200 means it ` +
          "rendered a shell around nothing, which is a dead end for a producer " +
          "following a stale link from an old email."
      ).toBe(404);
    });

    test(`${route.base}/[id] answers 404 for ANOTHER tenant's real id`, async ({ page }) => {
      skipUnless("seedFixture");
      const foreign = seedFixture().b[route.key];
      const status = await statusOf(page, `${route.base}/${foreign}`);
      expect(
        status,
        `${route.base} answered ${status} for tenant B's real id. It must match ` +
          "the missing-record answer (404) exactly; anything else tells the " +
          "caller that id exists in some other workspace."
      ).toBe(404);
    });

    test(`${route.base}/[id] still renders this tenant's own record`, async ({ page }) => {
      skipUnless("seedFixture");
      const own = seedFixture().a[route.key];
      // The paired positive. Without it, "everything 404s" would pass the two
      // tests above while having broken the route for real users.
      expect(await statusOf(page, `${route.base}/${own}`)).toBe(200);
      expect(new URL(page.url()).pathname, "must not have bounced to sign-in").toMatch(/^\/app/);
    });
  }

  test("the /app 404 page says something a human can act on", async ({ page }) => {
    // A technically-correct 404 that renders a blank page is still a dead end.
    expect(await statusOf(page, "/app/vendors/definitely-not-a-real-vendor-id")).toBe(404);
    await expect(page.locator("body")).toContainText(/this record is gone/i);
    await expect(page.getByRole("link", { name: /back to the workspace/i })).toBeVisible();
  });

  test("a path outside the authenticated tree still answers 404", async ({ page }) => {
    expect(await statusOf(page, "/app/no-such-page-at-all")).toBe(404);
  });
});
