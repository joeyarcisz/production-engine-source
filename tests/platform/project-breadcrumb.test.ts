import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAppBreadcrumb } from "../../components/app/AppTopBar";

test("project breadcrumbs describe the route without exposing opaque or short IDs", () => {
  for (const projectId of ["project-flow-browser-active", "cmtlf3dpi00008c7897wgeop9", "example-project"]) {
    const root = `/app/production/projects/${projectId}`;
    assert.equal(buildAppBreadcrumb(root), "Production / Projects");
    assert.equal(buildAppBreadcrumb(root + "/book"), "Production / Projects / Production Book");
    assert.equal(buildAppBreadcrumb(root + "/shotlists/short-list/import"), "Production / Projects / Shot Lists / Import");
    assert.equal(buildAppBreadcrumb(root + "/shotlists/list-a/shots/shot-b"), "Production / Projects / Shot Lists / Shots");
    assert.equal(buildAppBreadcrumb(root + "/shoot-day-schedules/day-a/blocks/new"), "Production / Projects / Day Schedule / Blocks / New");
    assert.equal(buildAppBreadcrumb(root + "/shoot-day-schedules/day-a/blocks/block-b"), "Production / Projects / Day Schedule / Blocks");
  }
});

test("creation steps, creative kinds and non-project breadcrumbs keep their meaning", () => {
  assert.equal(buildAppBreadcrumb("/app/production/projects/new"), "Production / Projects / New");
  assert.equal(buildAppBreadcrumb("/app/production/projects/job-a/shotlists/new"), "Production / Projects / Shot Lists / New");
  assert.equal(buildAppBreadcrumb("/app/production/projects/job-a/creative-detail/client_feedback"), "Production / Projects / Creative / Client Feedback");
  assert.equal(buildAppBreadcrumb("/app/production/projects/job-a/wrap/collections"), "Production / Projects / Wrap / Chase Log");
  assert.equal(buildAppBreadcrumb("/app/project-engine/new"), "Bids / New Job");
  assert.equal(buildAppBreadcrumb("/app/financials/qb-reconcile"), "Money / QuickBooks");
  assert.equal(buildAppBreadcrumb("/app"), "Dashboard");
});
