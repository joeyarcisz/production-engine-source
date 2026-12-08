/**
 * No-Dashboard-Theater on the empty state (05-VERIFICATION-MATRIX section
 * 4.7 + G3 rules 1, 3, 5): empty sections collapse to compact strips, no
 * future-phase copy renders in the default view, no zero-value tiles unless
 * zero is operationally meaningful. A screenshot artifact is captured for
 * every sparse surface ("artifact or it did not happen").
 *
 * The public surfaces (marketing estimator, decision-link empty state,
 * landing page) run today with zero infrastructure; the tenant dashboard
 * sparse state is capability-gated.
 */
import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

/** G3 rule 2/6: copy that describes a future phase must never render. */
const FUTURE_PHASE_COPY = /coming soon|future (phase|release)|on the roadmap|not yet available|will be available/i;

/** G3 rule 3: a zero-value tile ($0 / $0.00) on a sparse surface is theater. */
const ZERO_VALUE_TILE = /\$0(?:\.0{1,2})?\b/;

async function attachScreenshot(page: import("@playwright/test").Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
}

test.describe("public sparse surfaces (run today)", () => {
  test("estimator shows finished samples, never a form that refuses visitors", async ({ page }) => {
    await page.goto("/estimator");

    // A visitor cannot run a live estimate, so the page carries no input to
    // type into: a brief box that answered "paid plans only" would be a dead
    // control. What it shows instead is a real estimate, already finished.
    await expect(page.locator("textarea")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Generate Estimate" })).toHaveCount(0);
    await expect(page.getByText("The brief", { exact: true })).toBeVisible();
    await expect(page.getByText(/Right Total/)).toBeVisible();

    const bodyText = await page.locator("body").innerText();
    // Rule 3: every dollar figure is a real line or total, never a $0 tile.
    expect(bodyText).not.toMatch(ZERO_VALUE_TILE);
    // Rules 2/6: no future-phase self-description in the default view.
    expect(bodyText).not.toMatch(FUTURE_PHASE_COPY);

    await attachScreenshot(page, "estimator-samples");
  });

  test("decision-link empty state is one designed strip, never empty scenario cards", async ({
    page,
  }) => {
    await page.goto("/estimate/options/definitely-not-a-real-token");

    // Rule 1/5: the unresolvable-token state collapses to a single notice +
    // one next action; zero placeholder scenario cards render.
    await expect(page.getByText("This estimate link is unavailable.")).toBeVisible();
    expect(await page.locator("article").count(), "no empty scenario cards").toBe(0);

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(ZERO_VALUE_TILE);
    expect(bodyText).not.toMatch(FUTURE_PHASE_COPY);

    await attachScreenshot(page, "decision-link-sparse");
  });

  test("landing page carries no zero-value tiles or future-phase copy", async ({ page }) => {
    await page.goto("/");

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(ZERO_VALUE_TILE);
    expect(bodyText).not.toMatch(FUTURE_PHASE_COPY);

    await attachScreenshot(page, "landing-default");
  });
});

test.describe("tenant dashboard sparse state (capability-gated)", () => {
  test("empty workspace collapses to a one-line strip with a single next action", async ({
    page,
  }) => {
    skipUnless("tenantA", "testDb");

    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
    await gotoApp(page, "/app");

    const bodyText = await page.locator("body").innerText();
    // Rule 3 holds populated or sparse: never a $0.00 tile.
    expect(bodyText).not.toMatch(ZERO_VALUE_TILE);
    // Rules 2/6: no future-phase self-description on the shell.
    expect(bodyText).not.toMatch(FUTURE_PHASE_COPY);

    // When the workspace is empty, the estimates section is a single
    // sentence with one action (app/app/page.tsx), not placeholder cards.
    const emptyStrip = page.getByText(/No estimates yet\./);
    if (await emptyStrip.isVisible().catch(() => false)) {
      await expect(page.getByRole("link", { name: /Generate your first/ })).toBeVisible();
      expect(await page.locator("article").count(), "no placeholder cards").toBe(0);
    }

    await attachScreenshot(page, "dashboard-sparse");
  });
});
