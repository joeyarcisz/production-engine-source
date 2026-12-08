import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import ScheduleTab, { type ScheduleTabProps } from "../../app/app/production/projects/[id]/tabs/ScheduleTab";
import ProjectShellHeader from "../../components/admin/production/project-shell/ProjectShellHeader";
import { projectScheduleHref, selectedScheduleDayId } from "../../lib/project-schedule-navigation";

const ROOT = path.resolve(import.meta.dirname, "../..");
const projectId = "schedule-project-a";
const days = [{ id: "day-a" }, { id: "day-b" }];
const router = {
  bfcacheId: "schedule-navigation-test",
  back() {}, forward() {}, refresh() {}, hmrRefresh() {},
  push() {}, replace() {}, async prefetch() {},
};

test("the selected day follows the canonical URL and belongs to this project", () => {
  assert.equal(selectedScheduleDayId("tab=schedule&day=day-b", days), "day-b");
  assert.equal(selectedScheduleDayId("tab=schedule&day=other-project-day", days), null);
  assert.equal(selectedScheduleDayId("tab=schedule", days), null);
  assert.equal(selectedScheduleDayId("tab=schedule&day=", days), null);
  assert.equal(selectedScheduleDayId("tab=schedule&day=day-b", []), null);
});

test("a prior scheduleDay link is accepted but canonical day takes precedence", () => {
  assert.equal(selectedScheduleDayId("scheduleDay=day-a", days), "day-a");
  assert.equal(selectedScheduleDayId("day=day-b&scheduleDay=day-a", days), "day-b");
  assert.equal(selectedScheduleDayId("day=unknown&scheduleDay=day-a", days), null);
});

test("opening and collapsing preserve context without leaving stale scope editing", () => {
  const href = projectScheduleHref(projectId, "day-a", "tab=overview&edit=scope&scheduleDay=day-b&mode=tools");
  const url = new URL(href, "http://localhost");
  assert.equal(url.pathname, `/app/production/projects/${projectId}`);
  assert.equal(url.searchParams.get("tab"), "schedule");
  assert.equal(url.searchParams.get("day"), "day-a");
  assert.equal(url.searchParams.get("mode"), "tools");
  assert.equal(url.searchParams.has("edit"), false);
  assert.equal(url.searchParams.has("scheduleDay"), false);
  const collapsed = new URL(projectScheduleHref(projectId, null, url.search), "http://localhost");
  assert.equal(collapsed.searchParams.has("day"), false);
  assert.equal(collapsed.searchParams.get("tab"), "schedule");
});

test("the actual schedule tab renders the requested day's expanded control", () => {
  const scheduleDays: ScheduleTabProps["scheduleDays"] = [{
    id: "day-a", projectId, date: "2026-09-03T00:00:00.000Z",
    startTime: "08:00", wrapTime: "18:00", locationName: null,
    locationId: null, label: null, sortOrder: 0,
    shootDaySchedule: {
      id: "schedule-a", scheduleDayId: "day-a", title: "First day", status: "DRAFT",
      _count: { blocks: 0 },
    },
  }];
  const render = (search: string) => renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router },
      createElement(SearchParamsContext.Provider, { value: new URLSearchParams(search) },
        createElement(ScheduleTab, { projectId, scheduleDays, locations: [], callSheets: [] }))),
  );
  assert.match(render("tab=schedule&day=day-a"), /aria-expanded="true"/);
  assert.doesNotMatch(render("tab=schedule&day=not-in-this-project"), /aria-expanded="true"/);
  assert.match(render("tab=schedule"), /aria-expanded="false"/);
});

test("schedule creation surfaces authored errors and keeps navigation inside the project", () => {
  const source = readFileSync(path.join(ROOT, "app/app/production/projects/[id]/tabs/ScheduleTab.tsx"), "utf8");
  assert.match(source, /adminErrorMessage\(/);
  assert.match(source, /role="alert"/);
  assert.match(source, /projectScheduleHref\(/);
  assert.doesNotMatch(source, /window\.location\.reload\(/);
});

test("Overview shortcut clicks keep URL, guidance, and visible tab in agreement", () => {
  const source = readFileSync(path.join(ROOT, "app/app/production/projects/[id]/ProjectDetailClient.tsx"), "utf8");
  const callbacks = source.slice(source.indexOf("onViewBudget="), source.indexOf("editing={editing}"));
  assert.match(callbacks, /router\.push\(`/);
  assert.match(callbacks, /\?tab=budget/);
  assert.match(callbacks, /\?tab=\$\{DELIVERABLE_ENTRY_TAB\}/);
  assert.match(callbacks, /setOpenDeliverableForm\(true\)/);
});

test("the project title has its own phone row and both navigation controls remain", () => {
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router },
    createElement(ProjectShellHeader, { projectId, title: "The current project", isHome: true })));
  assert.match(html, /<h1 class="[^"]*\border-last\b[^"]*\bbasis-full\b/);
  // On the narrowest phones the HOME toggle wraps below Projects instead of overlapping it.
  assert.match(html, /<header class="[^"]*\bflex-wrap\b/);
  assert.match(html, /The current project<\/h1>/);
  assert.match(html, /Back to all projects/);
  assert.match(html, /Production Book is this project/);
  assert.match(html, /aria-current="page"/);
});
