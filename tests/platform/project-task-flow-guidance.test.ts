import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import NewShotListForm from "@/app/app/production/projects/[id]/shotlists/new/NewShotListForm";
import ShotForm from "@/app/app/production/projects/[id]/shotlists/[shotListId]/shots/ShotForm";
import ShotListDetailClient from "@/app/app/production/projects/[id]/shotlists/[shotListId]/ShotListDetailClient";
import ShotImportForm from "@/app/app/production/projects/[id]/shotlists/[shotListId]/import/ShotImportForm";
import ScheduleBlockForm from "@/components/admin/production/ScheduleBlockForm";
import type { ScheduleBlockEntry, ShotListDetail } from "@/lib/production-types";

const projectId = "flow-project";
const listId = "flow-list";
const listHref = `/app/production/projects/${projectId}/shotlists/${listId}`;
const router = {
  bfcacheId: "project-flow-test",
  back() {}, forward() {}, refresh() {}, hmrRefresh() {},
  push() {}, replace() {}, async prefetch() {},
};

function render(element: ReactElement): string {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router },
      createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, element)),
  );
}

const list: ShotListDetail = {
  id: listId, projectId, scheduleDayId: null, title: "Interview coverage",
  sceneNumber: null, description: null, workflowStatus: "PLANNING",
  workflowUpdatedAt: null, project: { id: projectId, title: "Customer film" },
  createdAt: "2026-09-03T10:00:00.000Z", updatedAt: "2026-09-03T10:00:00.000Z",
  shots: [],
};

test("the real shot list links producers to the routed add and import forms", () => {
  const html = render(createElement(ShotListDetailClient, { shotList: list }));
  assert.match(html, new RegExp(`href="${listHref}/shots/new"`));
  assert.match(html, new RegExp(`href="${listHref}/import"`));
  assert.match(html, /shot number and a description/i);
});

test("creating a list explains the required entry and the next step", () => {
  const html = render(createElement(NewShotListForm, { projectId }));
  assert.match(html, /only the title is required/i);
  assert.match(html, /add shots one at a time or import/i);
  assert.match(html, new RegExp(`href="/app/production/projects/${projectId}\\?tab=shotlists"`));
});

test("the shot form explains its minimum fields and save destination", () => {
  const html = render(createElement(ShotForm, { shotListId: listId, backHref: listHref }));
  assert.match(html, /shot number and a description/i);
  assert.match(html, /camera details are optional/i);
  assert.match(html, /Save.*Return to Shot List/i);
  assert.match(html, /Save.*Add Another/i);
});

test("import asks for shot data before optional media tracking", () => {
  const html = render(createElement(ShotImportForm, {
    projectId, shotListId: listId, backHref: listHref, lastShotNumber: null,
  }));
  assert.match(html, /<details[ >]/);
  assert.match(html, /Media tracking \(optional\)/i);
  assert.ok(html.indexOf("<textarea") < html.indexOf("<details"), "shot data must precede media setup");
  assert.match(html, /500 shots/i);
  assert.match(html, /review.*preview/i);
});

function block(blockType: ScheduleBlockEntry["blockType"]): ScheduleBlockEntry {
  return {
    id: "block-1", blockType, track: "PRODUCTION", title: "Coverage",
    startTime: "08:00", endTime: "08:30", description: null,
    sortOrder: 0, shotId: null, locationId: null,
  };
}

test("a schedule shot block explains how to continue without a shot list", () => {
  const html = render(createElement(ScheduleBlockForm, {
    projectId, scheduleId: "schedule-1", backHref: `/app/production/projects/${projectId}?tab=schedule`,
    block: block("SHOT"), shots: [], locations: [],
  }));
  assert.match(html, /no shots in this project yet/i);
  assert.match(html, /save this block without linking a shot/i);
  assert.match(html, new RegExp(`href="/app/production/projects/${projectId}\\?tab=shotlists"`));
});

test("a company move explains how to add a missing project location", () => {
  const html = render(createElement(ScheduleBlockForm, {
    projectId, scheduleId: "schedule-1", backHref: `/app/production/projects/${projectId}?tab=schedule`,
    block: block("COMPANY_MOVE"), shots: [], locations: [],
  }));
  assert.match(html, /no locations linked to this project/i);
  assert.match(html, new RegExp(`href="/app/production/projects/${projectId}\\?tab=locations"`));
  assert.match(html, /production[\s\S]*talent/i);
});
