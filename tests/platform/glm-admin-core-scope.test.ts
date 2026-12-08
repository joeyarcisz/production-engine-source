import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const SCOPED_ROUTE = /^(contacts(?:\/|$)|crew(?:\/|$)|people(?:\/|$)|leads(?:\/|$)|portal\/requests(?:\/|$)|estimates(?:\/|$)|pipeline(?:\/|$)|project-engine(?:\/|$)|scope-engine(?:\/|$)|production\/(?:projects|callsheets|cast|schedule|shotlists|talent-callsheets|tasks|deliverables)(?:\/|$)|pre-pro(?:\/|$)|traffic(?:\/|$)|financials(?:\/|$)|crew-invoices(?:\/|$)|wrap(?:\/|$)|locations(?:\/|$)|network(?:\/|$)|vendors(?:\/|$))/;

/**
 * Donor pages inside the scoped routes that Production Engine deliberately
 * does NOT carry. Sales Force is not part of the product right now, so its
 * two donor pages are blocked in docs/parity/tenant-ready-saas-manifest.json
 * and must stay absent here. Anything added to this list needs the matching
 * "blocked" disposition in that manifest.
 */
const BLOCKED_DONOR_PAGES = new Set([
  "pipeline/sales-actions/page.tsx",
  "project-engine/sales-force/page.tsx",
]);

function targetPath(donorPage: string) {
  if (donorPage === "production/projects/[id]/glm-pre-pro/page.tsx") {
    return "app/app/production/projects/[id]/pre-pro-studio/page.tsx";
  }
  return `app/app/${donorPage}`;
}

test("all 137 shell-and-core donor pages are present in the tenant workspace", () => {
  const donorPages = readFileSync(
    "docs/build-package-v2/DONOR-ADMIN-PAGE-MANIFEST.txt",
    "utf8",
  )
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith("page.tsx") && SCOPED_ROUTE.test(line))
    .filter((line) => !BLOCKED_DONOR_PAGES.has(line));

  assert.equal(donorPages.length, 137, "frozen core donor scope changed");
  assert.equal(new Set(donorPages).size, 137, "frozen scope has duplicates");

  const missing = donorPages
    .map((donorPage) => ({ donorPage, target: targetPath(donorPage) }))
    .filter(({ target }) => !existsSync(target));
  assert.deepEqual(missing, []);
});

test("no Sales Force surface exists in the tenant workspace", () => {
  const absent = [
    "app/app/pipeline/sales-actions/page.tsx",
    "app/app/project-engine/sales-force/page.tsx",
    "app/api/sales-force",
    "lib/sales-force",
    "components/admin/SalesForceWorkSurface.tsx",
    "components/admin/SalesActionsQueue.tsx",
    "components/admin/SalesForceLeadDesk.tsx",
    "components/admin/SalesForceEmailComposer.tsx",
    "components/admin/SalesLeadFeedbackActions.tsx",
    "components/admin/SalesLearningReviewQueue.tsx",
    "components/admin/OpportunitySalesActions.tsx",
    "components/admin/PersonSalesExpansionActions.tsx",
  ].filter((entry) => existsSync(entry));

  assert.deepEqual(absent, []);
});
