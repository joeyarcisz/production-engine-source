/**
 * Golden path, the money-milestone loop (05-VERIFICATION-MATRIX section 4.7,
 * Rung 6): messy intake -> low/base/high scenarios -> decision link -> accept
 * -> project handoff. Promote must return a canonical href whose target is
 * routable (no success-then-404); budget is cents-exact.
 *
 * Capability-gated per phase 0: the full loop needs an authenticated seeded
 * tenant, a real Postgres, and a live model credential, none of which exist
 * in this environment today. The public floor below runs unauthenticated and
 * must pass now.
 */
import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

/** formatCents output: "$1,234.56", cents-exact means two decimals, always. */
const CENTS_EXACT = /^\$[\d,]+\.\d{2}$/;

const MESSY_BRIEF = [
  "ok so we need like a video for the product launch?? 2 days maybe 3,",
  "CEO interview plus b-roll at the Dallas office, some product shots on white,",
  "needs color + light motion gfx, deliver a 2 min hero and 3 social cuts,",
  "budget is 'whatever is reasonable' per the client email.",
].join(" ");

test.describe("golden path: public floor (runs unauthenticated today)", () => {
  test("landing page renders the marketing surface", async ({ page }) => {
    const response = await page.goto("/");
    expect(response, "landing page must respond").toBeTruthy();
    expect(response!.status(), "landing page must not error").toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/PRODUCTION ENGINE/i);
    await expect(page.getByRole("link", { name: "Production Engine home" })).toBeVisible();
  });

  test("marketing estimator shows sample estimates and switches between them", async ({ page }) => {
    const response = await page.goto("/estimator");
    expect(response!.status(), "/estimator must not error").toBeLessThan(400);

    await expect(page.getByRole("heading", { name: "AI Estimator" })).toBeVisible();

    // Visitors cannot run a live estimate (it needs a paid workspace), so the
    // page shows finished samples and never a form that would refuse them.
    await expect(page.getByRole("button", { name: "Generate Estimate" })).toHaveCount(0);
    await expect(page.locator("#aiestimate-panel-project-brief")).toHaveCount(0);

    // The first brief is selected, with its recommended path open.
    await expect(page.getByRole("radio", { name: /Founder story video/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("radio", { name: /Recommended/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Switching the brief swaps the estimate; switching the path swaps the total.
    await page.getByRole("radio", { name: /Leadership conference coverage/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: /Conference/i })).toBeVisible();
    await page.getByRole("radio", { name: /^Premium/ }).click();
    await expect(page.getByText("Premium Total")).toBeVisible();

    // The way in for a visitor's own briefs is the plans page.
    await expect(page.locator('a[href^="/pricing?from=estimator"]')).toHaveCount(1);
  });

  test("decision-link surface exists and is reachable (designed state, not a 404 shell)", async ({
    page,
  }) => {
    // The public decision surface must be routable even for garbage input:
    // the loop's send step can never mint a link that dead-ends.
    const response = await page.goto("/estimate/options/definitely-not-a-real-token");
    expect(response!.status(), "decision surface must fail safe, never 5xx").toBeLessThan(500);
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();
  });
});

test.describe("golden path: money-milestone loop (capability-gated)", () => {
  test("messy intake -> scenarios -> decision link -> accept -> routable handoff", async ({
    page,
  }) => {
    skipUnless("tenantA", "testDb", "aiModel");
    test.setTimeout(300_000); // live model call + build of the whole loop

    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));

    // 1. This seeded workspace has no priced estimator card. Generation stays
    // blocked until this producer explicitly records the configured market.
    await page.goto("/app/estimator");
    await expect(page.getByRole("heading", { name: "AI Estimator" })).toBeVisible();
    const sourceRequired = page.getByText(/Pick the rates to price on/);
    const sourceRecorded = page.getByText(/Priced on DFW rates/);
    await expect(sourceRequired.or(sourceRecorded)).toBeVisible();
    if (await sourceRequired.isVisible()) {
      await expect(page.locator("#aiestimate-panel-project-brief")).toHaveCount(0);
      await page.getByRole("button", { name: "Use DFW rates" }).click();
    }
    await expect(page.getByText(/Priced on DFW rates/)).toBeVisible();

    // 2. Messy intake can now run on the disclosed baseline source.
    await page.locator("#aiestimate-panel-project-brief").fill(MESSY_BRIEF);
    await page.getByRole("button", { name: "Generate Estimate" }).click();

    // 3. A computed, saved estimate renders (server math, not model prose).
    await expect(page.getByText("Total", { exact: true })).toBeVisible({ timeout: 240_000 });
    await expect(page.getByText(/Saved, with all three versions kept as options/)).toBeVisible();

    // 4. Create the client decision link. Phase-7 surface contract: the
    // workspace exposes an action that yields a public 64-hex options URL.
    const decisionLink = page.getByRole("link", { name: /decision link|send for approval/i }).first();
    await expect(decisionLink).toBeVisible();
    const decisionHref = await decisionLink.getAttribute("href");
    expect(decisionHref).toBeTruthy();
    expect(decisionHref!).toMatch(/\/estimate\/options\/[0-9a-f]{64}$/);

    // 5. The buyer surface shows the scenario paths with cents-exact totals.
    await page.goto(decisionHref!);
    await expect(page.getByRole("heading", { name: "Estimate Options" })).toBeVisible();
    const scenarioCards = page.locator("article");
    expect(await scenarioCards.count(), "low/base/high scenario paths").toBeGreaterThanOrEqual(3);
    for (const total of await scenarioCards
      .locator("p", { hasText: /^\$/ })
      .allInnerTexts()) {
      expect(total.trim(), "every rendered scenario total is cents-exact").toMatch(CENTS_EXACT);
    }

    // 6. Accept: pick a path, leave a note, submit.
    const firstCard = scenarioCards.first();
    await firstCard.locator('textarea[name="clientNote"]').fill("Approved via golden-path e2e.");
    await firstCard.getByRole("button", { name: /^Approve / }).click();

    // 7. Acceptance is confirmed on the same surface, not a dead end.
    await expect(page).toHaveURL(/approved=1/);
    await expect(
      page.getByText(/Approved\. The selected option is locked/)
    ).toBeVisible();

    // 8. Promote/handoff contract: the approved surface exposes a canonical
    // href to the created project, and that target is routable. This is the
    // "no success-then-404" clause of the validation-packet DoD.
    const projectLink = page.getByRole("link", { name: /project/i }).first();
    await expect(projectLink).toBeVisible();
    const projectHref = await projectLink.getAttribute("href");
    expect(projectHref, "promote must return a canonical href").toBeTruthy();
    const target = await page.request.get(projectHref!, { maxRedirects: 5 });
    expect(target.status(), "promote href must be routable, no success-then-404").toBeLessThan(400);
  });

  test("workspace money surfaces render cents-exact budgets", async ({ page }) => {
    skipUnless("tenantA", "testDb");

    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));
    await gotoApp(page, "/app");

    // Every money figure on the dashboard comes from formatCents (integer
    // cents in the DB): two decimals, never a bare rounded dollar figure.
    const bodyText = await page.locator("body").innerText();
    const dollarFigures = bodyText.match(/\$[\d,]+(?:\.\d+)?/g) ?? [];
    for (const figure of dollarFigures) {
      expect(figure, "dashboard money must be cents-exact (formatCents)").toMatch(CENTS_EXACT);
    }
  });
});
