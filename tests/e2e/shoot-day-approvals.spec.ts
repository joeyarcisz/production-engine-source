/**
 * The shoot-day dead ends, walked the way a producer walks them.
 *
 * PR #156 made a daily production report creatable, startable and wrappable.
 * Two states inside it were still one-way: a safety-critical set issue opened
 * an ApprovalHold nothing could clear, and a hot cost read "Pending" forever.
 * Both PATCH routes worked when called directly and had zero UI callers, which
 * is the defect class this repository keeps producing.
 *
 * tests/platform/shoot-hot-cost-and-safety-hold.test.ts proves the transition
 * table and the database write. This spec proves the only part that test
 * cannot: the control is on the page, pressing it changes what the producer
 * reads, and the hold the producer was stuck behind actually lifts.
 *
 * The subjects come from scripts/seed-e2e-tenants.ts, one private pair per
 * parallel worker, because this spec CONSUMES them: it approves the cost and
 * resolves the issue. It deliberately does not build its own shoot day through
 * the forms. The first version did, and the setup, not the subject, is what
 * broke: the create control reads "Start shoot day", the locator said
 * "Create DPR", and the spec spent 45s waiting for a button that never had
 * that name.
 */
import { expect, test } from "@playwright/test";
import {
  gotoApp,
  requireEnv,
  seedFixture,
  shootSubject,
  signIn,
  skipUnless,
} from "./helpers/env";

/** The "Safety holds" tile on the shoot cockpit, as an integer. */
function openHoldCount(bodyText: string): number {
  const match = bodyText.match(/Safety holds\s*(\d+)/i);
  if (!match) throw new Error("The shoot cockpit no longer reports a Safety holds count.");
  return Number(match[1]);
}

test.describe("shoot day: a hot cost can be approved and a safety hold cleared", () => {
  test("the producer is never left holding a state they cannot leave", async ({
    page,
  }, testInfo) => {
    skipUnless("tenantA", "seedFixture");
    const seed = seedFixture();
    const subject = shootSubject(seed.a, testInfo.workerIndex);
    await signIn(page, requireEnv("E2E_TENANT_A_EMAIL"), requireEnv("E2E_TENANT_A_PASSWORD"));

    const projectPath = `/app/production/projects/${seed.a.projectId}`;
    const dprPath = `${projectPath}/shoot/dprs/${seed.a.dprId}`;

    // The cockpit count before anything is touched. Asserted later as a
    // decrease rather than an absolute 0: the other workers hold their own
    // open holds on this same project, and nothing in the suite ever raises
    // one, so the count can only fall while this test runs.
    await gotoApp(page, `${projectPath}/shoot`);
    const holdsBefore = openHoldCount(await page.locator("body").innerText());
    expect(holdsBefore, "this worker's seeded hold must be open to start").toBeGreaterThan(0);

    await gotoApp(page, dprPath);

    // ── the hot cost ────────────────────────────────────────────────────
    const costRow = page.locator("li", { hasText: subject.hotCostLabel }).first();
    await expect(costRow, "the seeded hot cost must be on the report").toBeVisible({
      timeout: 30_000,
    });
    // Cents-exact, not "$1,247.5". This is the number a producer signs off on,
    // and the DPR page used to drop the trailing cent.
    await expect(costRow).toContainText("$1,247.50");

    // The defect: a pending cost rendered a chip reading "Pending" and nothing
    // else, so there was no way out of the state.
    const approve = costRow.getByRole("button", { name: /^approve$/i });
    await expect(approve, "a pending hot cost must offer the approval").toBeVisible();
    await approve.click();

    await expect(
      costRow.getByText("Approved", { exact: true }),
      "approving must stick"
    ).toBeVisible({ timeout: 30_000 });
    await expect(costRow.getByRole("button", { name: /^approve$/i })).toHaveCount(0);

    // ── the safety hold ─────────────────────────────────────────────────
    const issueRow = page.locator("li", { hasText: subject.setIssueTitle }).first();
    await expect(issueRow, "the seeded safety issue must be on the report").toBeVisible();
    await expect(issueRow, "a safety-critical issue carries a hold").toContainText("Active hold");

    // The second defect: nothing in the codebase wrote ApprovalHold.resolvedAt.
    // The control confirms first, because releasing a safety hold lets related
    // approvals proceed and is not a routine close.
    page.once("dialog", (dialog) => dialog.accept());
    const resolve = issueRow.getByRole("button", { name: /resolve and clear hold/i });
    await expect(resolve, "an open hold must offer its own release").toBeVisible();
    await resolve.click();

    await expect(issueRow).toContainText(/resolved/i, { timeout: 30_000 });
    await expect(issueRow.getByText("Active hold")).toHaveCount(0);

    // ── what the hold was blocking ──────────────────────────────────────
    await gotoApp(page, `${projectPath}/shoot`);
    const holdsAfter = openHoldCount(await page.locator("body").innerText());
    expect(holdsAfter, "clearing the hold must lower the cockpit count").toBeLessThan(holdsBefore);

    // The project-level lists, which stay open after wrap, agree.
    await gotoApp(page, `${projectPath}/shoot/hot-costs`);
    await expect(page.locator("tr", { hasText: subject.hotCostLabel }).first()).toContainText(
      "Yes"
    );

    await gotoApp(page, `${projectPath}/shoot/issues`);
    const issueListRow = page.locator("tr", { hasText: subject.setIssueTitle }).first();
    await expect(issueListRow.getByRole("button", { name: /resolve/i })).toHaveCount(0);
  });
});
