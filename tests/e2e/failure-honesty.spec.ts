/**
 * A failed load must not render as an empty workspace.
 *
 * This is the behavioural half of the failure-honesty change. The structural
 * half is tests/platform/failure-honesty.test.ts, which proves no handler
 * swallows a request failure without a written reason; it cannot prove that
 * what replaced the silence is visibly different from the empty state. That
 * needs a browser, a real 500, and the two renders side by side.
 *
 * The site under test used to read, verbatim:
 *
 *     } catch {
 *       // Silently fail: table stays empty
 *     }
 *
 * so a 500 and a brand-new tenant both rendered "No talent call sheets found."
 * Each test below asserts BOTH directions: the failure copy present and the
 * empty copy absent, then the reverse. A one-directional assertion would pass
 * on a page that rendered both at once, which is the mistake that made the
 * original bug survive review.
 */
import { expect, test, type Page } from "@playwright/test";

import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

const LIST_ROUTE = "**/api/production/talent-callsheets*";
const PAGE = "/app/production/talent-callsheets";

/** Copy owned by components/app/LoadFailureNotice.tsx. */
const FAILURE_LABEL = "Not Loaded";

/**
 * The notice, addressed by its accessible name. A bare getByRole("alert") is
 * ambiguous: Next renders its own always-present route announcer with
 * role="alert", and strict mode refuses to choose between them.
 */
const failureNotice = (page: Page) =>
  page.getByRole("alert", { name: FAILURE_LABEL });
const FAILURE_DISTINCTION = "not an empty workspace";
/** Copy owned by the page's own empty state, which this change did not touch. */
const EMPTY_COPY = "No talent call sheets found.";

test.describe("a failed load is not an empty workspace", () => {
  test("a 500 on the list API shows the failure state, not the empty state", async ({
    page,
  }) => {
    skipUnless("tenantA");
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    await page.route(LIST_ROUTE, (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Talent call sheets could not be loaded." }),
      }),
    );

    await gotoApp(page, PAGE);

    await expect(failureNotice(page)).toBeVisible();
    await expect(failureNotice(page)).toContainText(FAILURE_DISTINCTION);
    // The whole defect in one assertion: the empty state must be gone.
    await expect(page.getByText(EMPTY_COPY)).toHaveCount(0);
    // And the recovery path has to exist, not just the diagnosis.
    await expect(
      page.getByRole("button", { name: /load talent call sheets again/i }),
    ).toBeVisible();

    await page.screenshot({
      path: "test-results/failure-honesty-failed-load.png",
      fullPage: true,
    });
  });

  test("a dropped connection shows the failure state too", async ({ page }) => {
    skipUnless("tenantA");
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    // The original catch only ever ran for this case, and still said nothing.
    await page.route(LIST_ROUTE, (route) => route.abort("connectionfailed"));

    await gotoApp(page, PAGE);

    await expect(failureNotice(page)).toBeVisible();
    await expect(page.getByText(EMPTY_COPY)).toHaveCount(0);
  });

  test("the retry button actually reloads, and recovery clears the notice", async ({
    page,
  }) => {
    skipUnless("tenantA");
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    // Fail once, then succeed. Offering a retry that does not retry, or one
    // that retries but leaves the notice up, would be its own dishonesty:
    // the producer is told to act and gets no signal that the action worked.
    let attempt = 0;
    await page.route(LIST_ROUTE, (route) => {
      attempt += 1;
      if (attempt === 1) {
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Talent call sheets could not be loaded." }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "[]",
      });
    });

    await gotoApp(page, PAGE);
    await expect(failureNotice(page)).toBeVisible();

    await page
      .getByRole("button", { name: /load talent call sheets again/i })
      .click();

    // The request was actually made again, not just re-rendered.
    await expect.poll(() => attempt).toBeGreaterThan(1);
    // And the page now tells the truth about the new state: empty, not failed.
    await expect(failureNotice(page)).toHaveCount(0);
    await expect(page.getByText(EMPTY_COPY)).toBeVisible();
  });

  test("a genuinely empty list still shows the onboarding empty state", async ({
    page,
  }) => {
    skipUnless("tenantA");
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    await page.route(LIST_ROUTE, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "[]",
      }),
    );

    await gotoApp(page, PAGE);

    // The empty state is load-bearing onboarding copy and this change left it
    // alone. If it regressed, the failure state is not a fix, it is a swap.
    await expect(page.getByText(EMPTY_COPY)).toBeVisible();
    await expect(page.getByText(FAILURE_LABEL, { exact: false })).toHaveCount(0);

    await page.screenshot({
      path: "test-results/failure-honesty-genuinely-empty.png",
      fullPage: true,
    });
  });
});
