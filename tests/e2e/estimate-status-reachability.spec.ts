/**
 * A declined estimate must be reachable from the estimates list.
 *
 * The filter pills were `["All", "DRAFT", "SENT", "ACCEPTED"]`, so a DECLINED,
 * EXPIRED, REVISION_REQUESTED, APPROVED or ARCHIVED estimate had no pill of
 * its own. "All" did still list the row, but it rendered as the raw enum and
 * there was no way to narrow to it, which on a real roster of hundreds means a
 * producer cannot answer "what did we lose this quarter" at all.
 *
 * The subject is a real DECLINED row written by scripts/seed-e2e-tenants.ts.
 * On the pre-fix tree this spec fails on the missing "Declined" pill, which is
 * the defect itself rather than a changed constant.
 */
import { expect, test } from "@playwright/test";
import { gotoApp, requireEnv, seedFixture, signIn, skipUnless } from "./helpers/env";

test.describe("declined estimates are reachable", () => {
  test("a DECLINED estimate has its own filter pill and a readable label", async ({
    page,
  }) => {
    skipUnless("tenantA", "seedFixture");
    const tenant = seedFixture().a;
    await signIn(
      page,
      requireEnv("E2E_TENANT_A_EMAIL"),
      requireEnv("E2E_TENANT_A_PASSWORD"),
    );

    await gotoApp(page, "/app/estimates");

    // The row itself, with a human label rather than the raw enum.
    const declinedRow = page.getByRole("row", {
      name: new RegExp(tenant.declinedEstimateNumber),
    });
    await expect(declinedRow, "the declined estimate must be listed").toBeVisible();
    await expect(declinedRow.getByText("Declined", { exact: true })).toBeVisible();

    // And a filter that leads to it. This is the half that did not exist: the
    // pill row stopped at Accepted.
    const pill = page.getByRole("button", { name: /^Declined/ });
    await expect(
      pill,
      "a producer must be able to filter to declined estimates",
    ).toBeVisible();
    await pill.click();

    await expect(
      declinedRow,
      "the declined filter must show declined rows",
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: new RegExp(tenant.estimateNumber) }),
      "the declined filter must exclude the seeded draft estimate",
    ).toHaveCount(0);
  });
});
