/**
 * An in-page <Suspense> must not do what a route-level loading.tsx did.
 *
 * /app/settings and /app/financials stream their slow sections behind a
 * boundary that lives INSIDE the page body. That recovers the first paint the
 * deleted skeletons used to provide, and it is only safe because of the
 * property asserted here: everything awaited BEFORE the boundary still decides
 * the HTTP status. A route-level loading.tsx flushed the shell before any page
 * code ran at all, so nothing could.
 *
 * The third case is the limit of the guarantee, asserted rather than hidden: a
 * failure BELOW the boundary answers 200, because the status line is long gone
 * by the time it happens. That is the whole reason the two pages keep their
 * session check, their tenant-scope entry and their existence reads above the
 * boundary. Anything that decides whether a page exists, who may see it, or
 * whether its tenant scope works belongs above it, never below.
 *
 * This spec ADDS to tests/e2e/authenticated-status-codes.spec.ts. That file is
 * the contract for the route-level boundary and is unchanged.
 */
import { expect, test } from "@playwright/test";
import { requireEnv, signIn, skipUnless } from "./helpers/env";

const PROBE = "/app/system/status-probe";

async function statusOf(page: import("@playwright/test").Page, path: string): Promise<number> {
  const response = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 });
  expect(response, `${path} must produce a response`).toBeTruthy();
  return response!.status();
}

test.describe("in-page Suspense keeps the status honest", () => {
  test.beforeEach(async ({ page }) => {
    skipUnless("tenantA");
    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
  });

  test("a page with an in-page boundary still streams and still answers 200", async ({ page }) => {
    const status = await statusOf(page, `${PROBE}?mode=suspense-ok`);
    expect(
      status,
      `${PROBE} answered ${status}. The probe route is gated on PE_STATUS_PROBE=1; ` +
        "playwright.config.mjs sets it for the server it starts."
    ).toBe(200);
    // Proves the boundary is real: the shell and the streamed child both land.
    await expect(page.getByTestId("status-probe-shell")).toBeVisible();
    await expect(page.getByTestId("status-probe-streamed")).toBeVisible();
  });

  test("a throw ABOVE the boundary still refuses to report success", async ({ page }) => {
    const status = await statusOf(page, `${PROBE}?mode=suspense-throw-above`);
    expect(
      status,
      "A render that threw above an in-page Suspense answered 2xx. The boundary " +
        "has been hoisted above the page's own awaits and is now doing exactly " +
        "what the deleted loading.tsx files did."
    ).toBeGreaterThanOrEqual(500);
  });

  test("a notFound() ABOVE the boundary still answers 404", async ({ page }) => {
    expect(await statusOf(page, `${PROBE}?mode=suspense-notfound-above`)).toBe(404);
  });

  test("DOCUMENTED LIMIT: a failure BELOW the boundary answers 200", async ({ page }) => {
    // Not an endorsement. This is why /app/settings and /app/financials await
    // their session, tenant scope and existence checks above the boundary and
    // stream only presentation. If this ever needs to change, the fix is to
    // move the check above the boundary, not to widen what streams.
    expect(await statusOf(page, `${PROBE}?mode=suspense-throw-below`)).toBe(200);
  });
});
