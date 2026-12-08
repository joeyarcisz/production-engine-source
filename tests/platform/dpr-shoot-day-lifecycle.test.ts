import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMoneyToCents, roundToCents } from "../../lib/money-input";

/**
 * A file this suite expects but that does not exist yet is itself the defect
 * (three of the four were "the control is not there"). Returning "" lets each
 * test fail on its own assertion instead of one ENOENT taking down the file, so
 * running this against the un-fixed tree reports every gap at once.
 */
const read = (relative: string) => {
  try {
    return readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
  } catch {
    return "";
  }
};

const DPR_DETAIL_PAGE =
  "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx";
const DPR_LIST_PAGE = "app/app/production/projects/[id]/shoot/dprs/page.tsx";
const CALL_SHEET_CLIENT =
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx";

/** Every file that can issue a client-side write against a shoot-day API. */
const UI_SOURCES = [
  "components/admin/shoot/StartDPRForm.tsx",
  "components/admin/shoot/DPRStartButton.tsx",
  "components/admin/shoot/DPRWrapButton.tsx",
  "components/admin/shoot/DPRSetupLog.tsx",
  "components/admin/shoot/DPRMealBreakLog.tsx",
  "components/admin/shoot/DPRCompanyMoveLog.tsx",
  "components/admin/shoot/HotCostEntryForm.tsx",
  "components/admin/shoot/SetIssueForm.tsx",
  "components/admin/shoot/WeatherEventForm.tsx",
  "components/admin/shoot/DPRNotesForm.tsx",
];

const allUiSource = UI_SOURCES.map(read).join("\n");

// ── Defect 1: no DPR can be created ───────────────────────────────────────
// POST /api/shoot/dprs returned a usable 201 when called directly and had zero
// callers in the product. The list page's "Create DPR" button was an anchor to
// the call sheets tab, and none of the call sheet's 33 controls created one.

test("the DPR create endpoint has a UI caller", () => {
  assert.match(
    allUiSource,
    /fetch\("\/api\/shoot\/dprs",\s*\{[\s\S]*?method: "POST"/,
  );
});

test("the DPR list page links to a page that creates a report", () => {
  const source = read(DPR_LIST_PAGE);
  assert.match(source, /shoot\/dprs\/new/);
  // The old button pointed at a tab that creates nothing.
  assert.doesNotMatch(source, /\?tab=callsheets/);
});

test("a call sheet offers the shoot day it backs", () => {
  assert.match(read(CALL_SHEET_CLIENT), /shoot\/dprs\/new\?callSheetId=/);
});

// ── Defect 2: a created DPR is stuck in draft forever ─────────────────────
// lib/dpr-status.ts allows draft -> in_progress -> wrapped. POST .../start
// performed the first half and had no caller, so Wrap DPR returned
// 409 Cannot wrap DPR from status "draft" on every press of a new report.

test("every DPR status transition the server accepts has a UI caller", async () => {
  const { ALL_DPR_STATUSES, canTransitionDPR, nextDPRStatus } =
    await import("../../lib/dpr-status");
  // Derived from the state machine, not hardcoded, so a new state fails here
  // until it has a control.
  const ENDPOINT_FOR: Record<string, string> = {
    in_progress: "start",
    wrapped: "wrap",
  };
  for (const from of ALL_DPR_STATUSES) {
    const to = nextDPRStatus(from);
    if (to === null || !canTransitionDPR(from, to)) continue;
    const endpoint = ENDPOINT_FOR[to];
    assert.ok(endpoint, `no endpoint mapped for transition ${from} -> ${to}`);
    assert.match(
      allUiSource,
      new RegExp(`/api/shoot/dprs/\\$\\{dprId\\}/${endpoint}`),
      `transition ${from} -> ${to} has no UI caller`,
    );
  }
});

test("the start control renders only while the report is a draft", () => {
  const source = read(DPR_DETAIL_PAGE);
  assert.match(source, /const isDraft = dpr\.status === "draft"/);
  // A closed job's draft keeps no Start day either: the start route refuses it.
  assert.match(
    source,
    /\{isDraft && !readOnly && <DPRStartButton dprId=\{dpr\.id\} \/>\}/,
  );
  // And wrap does not exist until the day has started, so the 409 the producer
  // used to get is unreachable rather than merely hidden.
  assert.match(source, /\{!isDraft && \(/);
});

// ── Defect 3: the wrap lock was a lie in five of six forms ────────────────
// On a WRAPPED report, set issues and weather events wrote 201 onto a record
// the API itself calls a historical record; setup log and meal break 409'd; hot
// cost was blocked only by defect 4. Only SAVE NOTES modelled the lock.

const PROJECT_SCOPED_ROUTES = [
  "app/api/shoot/hot-costs/route.ts",
  "app/api/shoot/set-issues/route.ts",
  "app/api/shoot/weather-events/route.ts",
];

test("every project-scoped route that accepts a dprId refuses a wrapped report", () => {
  for (const route of PROJECT_SCOPED_ROUTES) {
    const source = read(route);
    assert.match(
      source,
      // The third argument is the project the body claims to write into, added
      // when a request naming another project's report was found to write onto
      // both. The subject here is unchanged: the guard runs on the body's
      // dprId, in the session's tenant, before the create.
      /const lockError = await assertDprWritable\(\s*body\.dprId,\s*session\.tenantId,\s*body\.projectId,?\s*\);\s*\n\s*if \(lockError\) return lockError;/,
      `${route} writes onto a wrapped DPR`,
    );
    // The guard has to run before the create, not after it.
    const guardAt = source.indexOf("assertDprWritable");
    const createAt = source.search(/\.create\(/);
    assert.ok(guardAt > -1 && guardAt < createAt, `${route} guards too late`);
  }
});

test("the wrap lock is tenant-scoped, so a foreign dprId cannot be injected", () => {
  const source = read("lib/dpr-lock.ts");
  // Scoped bare-id lookup: findFirst with an explicit tenantId, never findUnique.
  assert.match(
    source,
    /findFirst\(\{\s*where:\s*\{\s*id: dprId,\s*tenantId: callerTenantId\s*\}/,
  );
  assert.doesNotMatch(source, /findUnique\(/);
  // An unresolvable id is a cross-tenant probe, not a pass-through.
  assert.match(
    source,
    /if \(!dpr\) \{\s*return NextResponse\.json\(\{ error: "Not found" \}, \{ status: 404 \}\);/,
  );
  // Same wording as the report-scoped child routes already in the tree.
  assert.match(source, /"Cannot modify a wrapped DPR"/);
});

test("all six capture forms on the DPR page take the wrap lock", () => {
  const source = read(DPR_DETAIL_PAGE);
  const forms = [
    "DPRSetupLog",
    "DPRMealBreakLog",
    "DPRCompanyMoveLog",
    "HotCostEntryForm",
    "SetIssueForm",
    "WeatherEventForm",
    "DPRNotesForm",
  ];
  for (const form of forms) {
    const at = source.indexOf(`<${form}`);
    assert.ok(at > -1, `${form} is not mounted on the DPR page`);
    const close = source.indexOf("/>", at);
    // The wrap lock, plus the closed-job lock: a closed job's reports open
    // read-only and every capture route behind them refuses it.
    assert.match(
      source.slice(at, close),
      /disabled=\{isWrapped \|\| readOnly\}/,
      `${form} renders live on a wrapped report or a closed job`,
    );
  }
});

test("no capture form submits while it is disabled", () => {
  const submitting = [
    "components/admin/shoot/DPRSetupLog.tsx",
    "components/admin/shoot/DPRMealBreakLog.tsx",
    "components/admin/shoot/DPRCompanyMoveLog.tsx",
    "components/admin/shoot/HotCostEntryForm.tsx",
    "components/admin/shoot/SetIssueForm.tsx",
    "components/admin/shoot/WeatherEventForm.tsx",
    "components/admin/shoot/DPRNotesForm.tsx",
  ];
  for (const file of submitting) {
    const source = read(file);
    assert.match(
      source,
      /e\.preventDefault\(\);\s*\n\s*if \(disabled\) return;/,
      `${file} still runs its submit handler when locked`,
    );
  }
});

test("a wrapped report says why capture is closed", () => {
  // A 409 with no visible feedback is as bad as no lock. Six greyed forms with
  // no stated reason read as a broken page.
  assert.match(
    read(DPR_DETAIL_PAGE),
    /This report is a historical record, so capture is closed\./,
  );
});

// ── Defect 4: hot costs could not be logged with cents ────────────────────
// The amount input was type="number" min="1" step="1", so 1234.56 failed
// checkValidity(), fired zero network requests, and showed a native tooltip.
// The handler then ran parseInt, which would have truncated the cents anyway.

test("the hot cost amount input accepts cents", () => {
  const source = read("components/admin/shoot/HotCostEntryForm.tsx");
  assert.match(source, /\{\.\.\.MONEY_INPUT_PROPS\}/);
  assert.match(source, /min=\{0\.01\}/);
  // Both halves of the defect. step=1 leaves the button dead; parseInt leaves
  // the cents silently truncated.
  assert.doesNotMatch(source, /step=\{1\}/);
  assert.doesNotMatch(source, /parseInt\(amount/);
  // Shared implementation, not a parallel one.
  assert.match(source, /from "@\/lib\/money-input"/);
});

test("$1,234.56 survives the client-then-server rounding order as 123456 cents", async () => {
  const { dollarsToCents } = await import("../../lib/money");
  // The client quantizes to whole cents FIRST (roundToCents), then the route
  // multiplies (dollarsToCents). Rounding in the other order on one side is
  // what put an on-screen total a dollar away from the stored total on PR #151.
  const clientDollars = roundToCents(Number.parseFloat("1234.56"));
  assert.equal(clientDollars, 1234.56);
  assert.equal(dollarsToCents(clientDollars), 123456);
  assert.equal(parseMoneyToCents("1234.56"), 123456);
  // Float drift does not reach the column.
  assert.equal(dollarsToCents(roundToCents(0.1 + 0.2)), 30);
  assert.equal(dollarsToCents(roundToCents(18.749999)), 1875);
});

// ── Also in scope ─────────────────────────────────────────────────────────

test("a spent call sheet is reported as a call sheet collision, not a date one", () => {
  const source = read("app/api/shoot/dprs/route.ts");
  // DailyProductionReport carries two uniques. Blanket-reporting P2002 as a
  // date collision sent the producer after a field that was never the problem.
  assert.match(source, /meta\?\.target/);
  assert.match(source, /field\.includes\("callSheetId"\)/);
  assert.match(source, /"This call sheet already has a DPR"/);
  assert.match(
    source,
    /"A DPR for this project and shoot date already exists"/,
  );
});

test("Save Draft on a call sheet is no longer a literal no-op", () => {
  const source = read(CALL_SHEET_CLIENT);
  assert.doesNotMatch(source, /this is a no-op for now/);
  assert.match(source, /onSaveDraft=\{handleSaveDraft\}/);
  // It commits the field still holding focus through the same PATCH the rest
  // of the form uses, and acknowledges the press.
  assert.match(source, /active\.blur\(\)/);
  assert.match(source, /draftSaved \? "Saved"/);
});
