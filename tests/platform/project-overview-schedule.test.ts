import assert from "node:assert/strict";
import { test } from "node:test";
import { getOverviewSchedule } from "../../lib/project-overview-schedule";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import OverviewTab, { type OverviewTabProps } from "../../app/app/production/projects/[id]/tabs/OverviewTab";

const day = (id: string, date: string) => ({ id, date });

test("today's shoot remains visible through the workspace evening", () => {
  const result = getOverviewSchedule([
    day("today", "2026-09-07T12:00:00.000Z"),
    day("tomorrow", "2026-09-08T12:00:00.000Z"),
  ], "Pacific/Honolulu", new Date("2026-09-08T08:00:00.000Z"));
  assert.deepEqual(result.upcoming.map((d) => d.id), ["today", "tomorrow"]);
  assert.equal(result.countdown, "Today");
});

test("a workspace ahead of UTC sees today's date without shifting stored noon dates", () => {
  const result = getOverviewSchedule([
    day("yesterday", "2026-09-07T12:00:00.000Z"),
    day("today", "2026-09-08T12:00:00.000Z"),
  ], "Pacific/Auckland", new Date("2026-09-07T18:00:00.000Z"));
  assert.deepEqual(result.upcoming.map((d) => d.id), ["today"]);
  assert.equal(result.countdown, "Today");
});

test("tomorrow is a calendar day away across both daylight saving transitions", () => {
  for (const [now, shoot] of [
    ["2026-03-08T06:30:00Z", "2026-03-09T12:00:00Z"],
    ["2026-11-01T05:30:00Z", "2026-11-02T12:00:00Z"],
  ]) {
    assert.equal(getOverviewSchedule([day("shoot", shoot)], "America/New_York", new Date(now)).countdown, "Tomorrow");
  }
});

test("sorts dates without mutating project records and counts across year boundaries", () => {
  const records = [day("later", "2027-01-05"), day("next", "2027-01-02T00:00:00Z")];
  const result = getOverviewSchedule(records, "UTC", new Date("2026-12-31T15:00:00Z"));
  assert.deepEqual(result.upcoming.map((d) => d.id), ["next", "later"]);
  assert.deepEqual(records.map((d) => d.id), ["later", "next"]);
  assert.equal(result.countdown, "in 2 days");
});

test("empty, past-only, and unreadable dates have no next shoot", () => {
  for (const records of [[], [day("past", "2026-09-06")], [day("invalid", "not-a-date")]]) {
    assert.deepEqual(getOverviewSchedule(records, "UTC", new Date("2026-09-07T18:00:00Z")), {
      upcoming: [], countdown: null,
    });
  }
});

test("legacy midnight dates and date-only values still mean their recorded calendar day", () => {
  for (const date of ["2026-09-07", "2026-09-07T00:00:00.000Z", "2026-09-07T12:00:00.000Z"]) {
    assert.equal(getOverviewSchedule([day("shoot", date)], "America/Los_Angeles", new Date("2026-09-08T01:00:00Z")).countdown, "Today");
  }
});

test("invalid workspace time zones use the existing UTC fallback", () => {
  assert.equal(getOverviewSchedule([day("shoot", "2026-09-08")], "invalid/zone", new Date("2026-09-08T01:00:00Z")).countdown, "Today");
});

function renderOverview(workspaceTimeZone: string, scheduleDays: { id: string; date: string }[]) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(OverviewTab, {
    project: {
      id: "overview-fixture", title: "Example commercial", clientName: "Example client",
      color: null, clientLogoUrl: null, status: "production", phase: "shoot",
      projectType: "commercial", startDate: null, endDate: null,
      budgetLow: null, budgetHigh: null, director: null, directorPersonId: null,
      producer: null, poNumber: null, deliverableNotes: null, shootLocation: null,
      agency: null, createdAt: "2026-09-01T12:00:00Z", updatedAt: "2026-09-01T12:00:00Z",
      deletedAt: null, contactId: null, directorPerson: null, description: null, notes: null,
      contact: null, projectCrew: [], projectEquipment: [], shotLists: [], callSheets: [],
      scheduleDays: scheduleDays.map((d) => ({
        ...d, projectId: "overview-fixture", locationName: "Studio A", startTime: "08:00",
        wrapTime: null, sortOrder: 0, locationId: null, label: null,
      })),
    },
    workspaceTimeZone, editing: false, saving: false,
    onViewBudget: noop, onTrackDeliverables: noop, onEdit: noop, onCancel: noop,
    onSave: noop, onLogoUpdated: noop, onContactUpdated: noop,
    editFields: { contactId: "" } as OverviewTabProps["editFields"],
    contacts: [], inputClasses: "", labelClasses: "", selectClasses: "",
  }));
}

test("the real Overview keeps today's shoot and its direct schedule link in the rendered page", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-09-08T08:00:00Z") });
  const days = [day("today-shoot", "2026-09-07T12:00:00Z"), day("tomorrow-shoot", "2026-09-08T12:00:00Z")];
  const html = renderOverview("Pacific/Honolulu", days);
  assert.match(html, /Sep 7, 2026 \/ Today/);
  assert.match(html, /href="\/app\/production\/projects\/overview-fixture\/schedule\/today-shoot"/);
  const otherWorkspace = renderOverview("Pacific/Auckland", days);
  assert.match(otherWorkspace, /Sep 8, 2026 \/ Today/);
  assert.doesNotMatch(otherWorkspace, /\/schedule\/today-shoot/);
  assert.match(renderOverview("UTC", []), /None scheduled/);
});

test("the tenant page carries its resolved workspace zone through to Overview", () => {
  const page = readFileSync("app/app/production/projects/[id]/page.tsx", "utf8");
  const client = readFileSync("app/app/production/projects/[id]/ProjectDetailClient.tsx", "utf8");
  assert.match(page, /getTenantTimeZone\(\)/);
  assert.match(page, /<ProjectDetailClient[\s\S]*?workspaceTimeZone=\{workspaceTimeZone\}/);
  assert.match(client, /<OverviewTab[\s\S]*?workspaceTimeZone=\{workspaceTimeZone\}/);
});
