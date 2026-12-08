import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("project creation shims preserve the donor accessible pick prompt", () => {
  const page = read("app/app/production/projects/page.tsx");
  const client = read("app/app/production/projects/ProjectsPageClient.tsx");

  assert.match(page, /pickPrompt=\{pick\}/);
  assert.match(client, /pickPrompt\?: string \| null/);
  assert.match(client, /role="status"/);
  assert.match(client, /border-l-2 border-steel pl-3 text-sm text-chrome/);
});

test("project edits preserve formatted budget dollars before the cents boundary", () => {
  const detail = read(
    "app/app/production/projects/[id]/ProjectDetailClient.tsx",
  );
  const route = read("app/api/production/projects/[id]/route.ts");

  assert.match(detail, /import \{ parseMoney \} from "@\/lib\/money-input"/);
  assert.match(detail, /budgetLow: parseMoney\(editBudgetLow\)/);
  assert.match(detail, /budgetHigh: parseMoney\(editBudgetHigh\)/);
  assert.doesNotMatch(detail, /parseInt\(editBudget(?:Low|High)\)/);
  assert.match(route, /Math\.round\(body\.budgetLow \* 100\)/);
  assert.match(route, /Math\.round\(body\.budgetHigh \* 100\)/);
});

test("Overview keeps the donor deliverables handoff state", () => {
  const detail = read(
    "app/app/production/projects/[id]/ProjectDetailClient.tsx",
  );

  assert.match(
    detail,
    /const \[openDeliverableForm, setOpenDeliverableForm\] = useState\(false\)/,
  );
  assert.match(detail, /setOpenDeliverableForm\(true\)/);
  assert.match(detail, /setActiveMode\(modeForTab\(DELIVERABLE_ENTRY_TAB\)\)/);
  assert.match(detail, /initialShowDeliverableForm=\{openDeliverableForm\}/);
  assert.doesNotMatch(detail, /setTrackDeliverablesRequested\(false\)/);
});

/*
 * Removed: "the Client portal keeps donor controls and compact empty states".
 * It required that ProjectDetailClient NOT import or render EmptyState or
 * AdminDateInput, and that its milestone control be a bare `type="date"`
 * with no aria-label. main carries all four, WebKit paints today's date
 * into an empty bare date input, and the empty states are the only thing
 * that tells a first-time producer what these lists are for.
 */
test("Creative Detail preserves every donor kind instead of redirecting to notes", () => {
  const page = read(
    "app/app/production/projects/[id]/creative-detail/[kind]/page.tsx",
  );
  const kinds = read(
    "app/app/production/projects/[id]/creative-detail/kinds.ts",
  );
  const client = read(
    "app/app/production/projects/[id]/creative-detail/[kind]/CreativeDetailClient.tsx",
  );

  for (const kind of [
    "script",
    "storyboard",
    "references",
    "moodboards",
    "shot_list",
    "notes",
    "client_feedback",
  ]) {
    assert.match(kinds, new RegExp(`"${kind}"`));
  }

  assert.match(page, /isCreativeDetailKind\(kind\)/);
  assert.match(page, /<CreativeDetailClient projectId=\{id\} kind=\{kind\}/);
  assert.doesNotMatch(
    page,
    /redirect\(`\/app\/production\/projects\/\$\{id\}\/creative-notes`\)/,
  );
  assert.match(
    client,
    /\/api\/production\/projects\/\$\{projectId\}\/references/,
  );
  assert.match(
    client,
    /\/api\/production\/shotlists\?projectId=\$\{projectId\}/,
  );
  assert.match(
    client,
    /\/app\/production\/projects\/\$\{projectId\}\/shotlists/,
  );
  assert.doesNotMatch(client, /\/admin\/production\/projects/);
});

test("Shot List import, add, and edit remain donor routed forms", () => {
  const importPage = read(
    "app/app/production/projects/[id]/shotlists/[shotListId]/import/page.tsx",
  );
  const newPage = read(
    "app/app/production/projects/[id]/shotlists/[shotListId]/shots/new/page.tsx",
  );
  const editPage = read(
    "app/app/production/projects/[id]/shotlists/[shotListId]/shots/[shotId]/page.tsx",
  );
  const importForm = read(
    "app/app/production/projects/[id]/shotlists/[shotListId]/import/ShotImportForm.tsx",
  );
  const shotForm = read(
    "app/app/production/projects/[id]/shotlists/[shotListId]/shots/ShotForm.tsx",
  );

  assert.match(importPage, /<ShotImportForm/);
  assert.match(newPage, /<ShotForm/);
  assert.match(editPage, /<ShotForm/);
  assert.doesNotMatch(importPage, /\?import=shots/);
  assert.doesNotMatch(newPage, /\?add=shot/);
  assert.doesNotMatch(
    editPage,
    /redirect\(`\/app\/production\/projects\/\$\{id\}\/shotlists\/\$\{shotListId\}`\)/,
  );
  assert.match(importForm, /shots\/import/);
  assert.match(shotForm, /method: isEdit \? "PATCH" : "POST"/);
  assert.doesNotMatch(importForm + shotForm, /\/admin\/production\/projects/);
});

test("Shoot day schedule blocks remain donor routed forms", () => {
  const newPage = read(
    "app/app/production/projects/[id]/shoot-day-schedules/[scheduleId]/blocks/new/page.tsx",
  );
  const editPage = read(
    "app/app/production/projects/[id]/shoot-day-schedules/[scheduleId]/blocks/[blockId]/page.tsx",
  );
  const form = read("components/admin/production/ScheduleBlockForm.tsx");

  assert.match(newPage, /<ScheduleBlockForm/);
  assert.match(editPage, /<ScheduleBlockForm/);
  assert.match(newPage, /isWrapReadOnly\(project\)/);
  assert.match(newPage, /runPageInTenantScope/);
  assert.match(editPage, /runPageInTenantScope/);
  assert.doesNotMatch(newPage + editPage, /\?tab=schedule`\);\s*}/);
  assert.match(form, /method: isEdit \? "PATCH" : "POST"/);
  assert.doesNotMatch(
    form + newPage + editPage,
    /\/admin\/production\/projects/,
  );
});
