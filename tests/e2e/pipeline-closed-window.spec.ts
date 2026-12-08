/**
 * The pipeline board's closed history is a window, and its numbers are not.
 *
 * /app/pipeline used to load every won, lost and deferred opportunity a
 * workspace had ever recorded, each one dragging a contact, six activities,
 * four estimates and four briefs across the wire, to draw three collapsed rows
 * showing a count and a dollar range. It loads the 25 most recent now and
 * reads the counts and dollars from a groupBy over the whole table.
 *
 * tests/platform/pipeline-closed-window.test.ts pins the query shapes. This is
 * the half that only a browser can answer: that a producer looking at the Won
 * row sees how many they have actually won, not how many happened to fit, and
 * that the ones outside the window are still reachable.
 *
 * The subjects are the 30 closed opportunities scripts/seed-e2e-tenants.ts
 * writes, deliberately more than the window, because at 25 or fewer the two
 * numbers are always equal and a regression that dropped the groupBy and
 * summed the loaded rows would pass.
 */
import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, signIn, skipUnless } from "./helpers/env";

/** The board's own stage keys, which the closed rows carry as test ids. */
const CLOSED_STAGES = ["won", "lost", "deferred"] as const;

/** What each collapsed row reports the workspace has, whole-table. */
async function closedCount(
  page: import("@playwright/test").Page,
): Promise<number> {
  let total = 0;
  for (const stage of CLOSED_STAGES) {
    const cell = page.getByTestId(`closed-stage-count-${stage}`);
    if ((await cell.count()) === 0) continue;
    total += Number((await cell.first().innerText()).trim());
  }
  return total;
}

/**
 * Opens every closed row, and leaves open the ones already open.
 *
 * "Load all" is a soft navigation to the same route, so React keeps the
 * board mounted and keeps its expanded set. A helper that clicked
 * unconditionally therefore CLOSED all three rows on the second call, which
 * is how the first run of this spec failed. `aria-expanded` is the state the
 * button already owes a screen reader, so the test reads the same thing a
 * person using one would.
 */
async function expandAllClosed(page: import("@playwright/test").Page) {
  for (const stage of CLOSED_STAGES) {
    const row = page.getByTestId(`closed-stage-${stage}`).first();
    if ((await row.count()) === 0) continue;
    if ((await row.getAttribute("aria-expanded")) === "true") continue;
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
  }
}

test.describe("the pipeline's closed history", () => {
  test("counts the whole table while loading only a window of it", async ({
    page,
  }) => {
    skipUnless("tenantA");
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    await gotoApp(page, "/app/pipeline");

    const counted = await closedCount(page);
    expect(
      counted,
      "the closed rows must report every closed opportunity, not the loaded ones",
    ).toBeGreaterThan(25);

    await expandAllClosed(page);
    const cards = await page.getByTestId("closed-opportunity-card").count();
    // Both bounds matter. A board that rendered no cards at all would satisfy
    // "fewer than the count" while proving nothing, and that is exactly the
    // shape the first run of this spec failed in.
    expect(
      cards,
      "the window must still show recent closed work",
    ).toBeGreaterThan(0);
    expect(
      cards,
      "the board must not have loaded every closed opportunity",
    ).toBeLessThan(counted);

    // And the ones it did not load are still reachable. A window that silently
    // hides history is worse than the payload it saved.
    const loadAll = page.getByRole("link", { name: /Load all \d+/ }).first();
    await expect(
      loadAll,
      "a producer must be able to reach the older closed work",
    ).toBeVisible();
    await loadAll.click();

    await expect(page).toHaveURL(/\/app\/pipeline\?closed=all/);
    // Asserted before the cards are counted, not after: the offer only
    // disappears once the ?closed=all render has landed, so waiting on it here
    // is what tells us we are reading the new board rather than the old one.
    await expect(
      page.getByRole("link", { name: /Load all \d+/ }),
      "nothing is left to load, so nothing should offer to load it",
    ).toHaveCount(0);
    await expandAllClosed(page);
    await expect(page.getByTestId("closed-opportunity-card")).toHaveCount(
      counted,
    );
  });
});
