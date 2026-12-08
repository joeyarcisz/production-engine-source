import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import ProjectShellHeader from "../../components/admin/production/project-shell/ProjectShellHeader";
import ProjectCommandBar from "../../components/admin/production/project-shell/ProjectCommandBar";
import ClosedProjectBanner from "../../components/wrap/ClosedProjectBanner";
import {
  PROJECT_NAV_DESTINATIONS,
  closedProjectOpensHref,
  destinationHref,
  visibleProjectDestinations,
} from "../../lib/project-nav";

const ROOT = path.resolve(import.meta.dirname, "../..");
const projectId = "closed-nav-project";
const base = `/app/production/projects/${projectId}`;
const router = {
  bfcacheId: "closed-project-navigation-test",
  back() {}, forward() {}, refresh() {}, hmrRefresh() {},
  push() {}, replace() {}, async prefetch() {},
};
function render(element: React.ReactNode, pathname = `${base}/wrap`) {
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router },
    createElement(PathnameContext.Provider, { value: pathname },
      createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, element))));
}

test("open projects keep every built navigation destination, including Overview", () => {
  assert.deepEqual(visibleProjectDestinations(false), PROJECT_NAV_DESTINATIONS.filter((entry) => entry.status !== "phase-2-stub"));
  assert.ok(visibleProjectDestinations(false).some((entry) => entry.key === "overview"));
});

/** The page file a project destination routes to, or null for a `?tab=` route. */
function pageSource(destination: (typeof PROJECT_NAV_DESTINATIONS)[number]): string | null {
  const href = destinationHref(destination, projectId);
  if (!href.startsWith(`${base}/`) || href.includes("?")) return null;
  const file = path.join(ROOT, "app", href.replace(projectId, "[id]"), "page.tsx");
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** A page that deliberately renders a closed job loads it through one of these. */
const CLOSED_PAGE_LOADER = /await (getReadableProject|getWrapProject)\(/;

test("every closed-project menu destination is a page that renders a closed job", () => {
  const destinations = visibleProjectDestinations(true);
  assert.ok(destinations.some((entry) => entry.key === "production-book"), "the Book reads on a closed job");
  assert.ok(destinations.some((entry) => entry.key === "wrap"), "Wrap keeps the way back out");
  for (const destination of destinations) {
    assert.notEqual(destination.status, "phase-2-stub");
    const page = pageSource(destination);
    assert.ok(page, `${destination.key} must route to a page file, not the ?tab= workspace`);
    assert.match(page, CLOSED_PAGE_LOADER, destination.key);
    // getActiveProject reads a closed job as gone and would 404 it.
    assert.doesNotMatch(page, /getActiveProject\(/, destination.key);
    assert.doesNotMatch(page, /deletedAt !== null\) notFound\(\)/, destination.key);
  }
});

test("every page that renders a closed job is on its menu", () => {
  const offered = new Set(visibleProjectDestinations(true).map((entry) => entry.key));
  for (const destination of PROJECT_NAV_DESTINATIONS) {
    if (destination.status === "phase-2-stub") continue;
    const page = pageSource(destination);
    if (page && CLOSED_PAGE_LOADER.test(page)) {
      assert.ok(offered.has(destination.key), `${destination.key} renders a closed job but its menu hides it`);
    }
  }
});

test("a link a closed job cannot open is answered as such", () => {
  assert.equal(closedProjectOpensHref(`${base}/book`, projectId), true);
  assert.equal(closedProjectOpensHref(`${base}/wrap/archive`, projectId), true);
  assert.equal(closedProjectOpensHref(`${base}?tab=crew`, projectId), false);
  assert.equal(closedProjectOpensHref(`${base}/cinematography-ai`, projectId), false);
  // Outside the project, not this rule's call.
  assert.equal(closedProjectOpensHref("/app/project-engine/briefs/b1", projectId), true);
});

test("closed Home is the read-only Production Book, with no Add door", () => {
  const html = render(createElement(ProjectShellHeader, { projectId, title: "Finished project", isClosed: true }), `${base}/book`);
  assert.match(html, /Production Book/);
  assert.match(html, /read-only/);
  assert.match(html, /aria-current="page"/);
  assert.doesNotMatch(html, /Wrap records/);
  assert.match(html, /Back to all projects/);
  assert.doesNotMatch(html, /<\/svg>Add<\/button>/, "a closed job takes no new work");
  const archive = render(createElement(ProjectShellHeader, { projectId, title: "Finished project", isClosed: true }), `${base}/wrap/archive`);
  assert.doesNotMatch(archive, /aria-current="page"/);
  const open = render(createElement(ProjectShellHeader, { projectId, title: "Working project" }), `${base}/book`);
  assert.match(open, /Production Book/);
  assert.match(open, /aria-current="page"/);
  assert.match(open, /<\/svg>Add<\/button>/);
});

test("closed navigation says its pages are read-only and links the way out", () => {
  const closed = render(createElement(ProjectCommandBar, { projectId, isClosed: true }));
  assert.match(closed, /Read-only pages/);
  assert.match(closed, /Closed project\. Its pages are read-only/);
  assert.match(closed, new RegExp(`href="${base}/wrap"`));
  const open = render(createElement(ProjectCommandBar, { projectId }));
  assert.match(open, /All Pages/);
  assert.doesNotMatch(open, /Closed project|Read-only pages/);
});

test("the shared layout passes loaded lifecycle state without adding a query", () => {
  const layout = readFileSync(path.join(ROOT, "app/app/production/projects/[id]/layout.tsx"), "utf8");
  const shell = readFileSync(path.join(ROOT, "components/admin/production/project-shell/ProjectShell.tsx"), "utf8");
  assert.match(layout, /deletedAt: true/);
  assert.match(layout, /isClosed=\{Boolean\(project\.deletedAt\)\}/);
  assert.equal((layout.match(/await prisma\.project\./g) ?? []).length, 1);
  assert.match(shell, /<ProjectShellHeader[\s\S]*?isClosed=\{isClosed\}/);
  assert.match(shell, /<ProjectCommandBar[^>]*isClosed=\{isClosed\}/);
  // Pages below learn it from the shell rather than re-querying it.
  assert.match(shell, /<ProjectClosedProvider isClosed=\{isClosed\}>\{children\}<\/ProjectClosedProvider>/);
});

test("closed guidance does not claim all wrap actions are absent", () => {
  const html = render(createElement(ClosedProjectBanner, { projectId, closedAt: "2026-09-03T12:00:00.000Z" }));
  assert.match(html, /Closeouts are locked until you reopen/);
  assert.doesNotMatch(html, /wrap shows no actions|All data is here/);
  assert.match(html, /Wrap records/);
});
