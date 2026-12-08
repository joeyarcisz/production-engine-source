import assert from "node:assert/strict";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const WRAPPER = /AdminPaperPage|["'`][^"'`]*(admin-paper|money-paper)[^"'`]*["'`]/;

function read(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/**
 * The same source with comments removed, for the wrapper checks only.
 *
 * WRAPPER is a text match, and it was reading prose. `components/app/
 * PageGuidance.tsx` explains a CSS specificity problem in its own JSDoc and
 * names the selector `.admin-paper button` while doing it. Backticks are in
 * WRAPPER's quote class, so that sentence made the pattern hit, and every page
 * importing PageGuidance was classified as carrying a paper wrapper. It does
 * not carry one; it renders a `<details>` line and no surface at all.
 *
 * That cost real time twice in one sitting: once diagnosing why three kanban
 * boards could not mount guidance, and once when a comment written to explain
 * the first case tripped the same check by naming the component.
 *
 * A guard that fires on the word for a thing rather than the thing teaches
 * people to write around it, so this strips comments instead. Only comments:
 * a real `<AdminPaperPage>` or a real `className="admin-paper"` is code and
 * survives, which the sabotage cases at the bottom of this file pin.
 */
function readCode(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function resolveImportPath(fromFile: string, spec: string): string | null {
  let base;
  if (spec.startsWith("@/")) base = join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
  else return null;
  for (const candidate of [
    base + ".tsx",
    base + ".ts",
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

// true if the wrapper appears in the page itself, in any local module it
// imports (one level), or in an ancestor layout.tsx up to and including
// app/layout.tsx (mirrors .wave5-enumerator-reference.mjs's isPapered exactly)
function resolvesToWrapper(pageFile: string): boolean {
  const src = readCode(pageFile);
  if (WRAPPER.test(src)) return true;
  for (const m of src.matchAll(/import[^"']*["']([^"']+)["']/g)) {
    const resolved = resolveImportPath(pageFile, m[1]);
    if (resolved && WRAPPER.test(readCode(resolved))) return true;
  }
  let dir = dirname(pageFile);
  const appRoot = join(ROOT, "app");
  while (dir.length >= appRoot.length) {
    const layout = join(dir, "layout.tsx");
    if (existsSync(layout) && WRAPPER.test(readCode(layout))) return true;
    if (dir === appRoot) break;
    dir = dirname(dir);
  }
  return false;
}

function walkPages(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkPages(full, out);
    else if (entry === "page.tsx") out.push(full);
  }
  return out;
}

const WRAPPER_HOLDERS = [
  "app/app/account/page.tsx",
  "app/app/blog/page.tsx",
  "app/app/clients/[id]/page.tsx",
  "app/app/clients/page.tsx",
  "app/app/crew/CrewPageClient.tsx",
  "app/app/crew/[id]/page.tsx",
  "app/app/crew/new/page.tsx",
  "app/app/documents/[id]/page.tsx",
  "app/app/documents/new/page.tsx",
  "app/app/documents/page.tsx",
  "app/app/documents/templates/page.tsx",
  "app/app/estimates/EstimateBuilder.tsx",
  "app/app/estimates/EstimateList.tsx",
  "app/app/estimates/catalog/CatalogManager.tsx",
  "app/app/estimates/new/page.tsx",
  "app/app/estimator/intake/page.tsx",
  "app/app/estimator/page.tsx",
  "app/app/estimator/scope/[briefId]/page.tsx",
  "app/app/financials/qb-reconcile/page.tsx",
  "app/app/library/[id]/page.tsx",
  "app/app/library/new/page.tsx",
  "app/app/library/page.tsx",
  "app/app/locations/LocationListingsPageClient.tsx",
  "app/app/locations/[id]/page.tsx",
  "app/app/network/NetworkPageClient.tsx",
  "app/app/observability/page.tsx",
  "app/app/people/PeopleListClient.tsx",
  "app/app/people/[id]/layout.tsx",
  "app/app/people/find/page.tsx",
  "app/app/people/intake/page.tsx",
  "app/app/pipeline/[id]/page.tsx",
  "app/app/pipeline/new/page.tsx",
  "app/app/pipeline/page.tsx",
  "app/app/portal/requests/page.tsx",
  "app/app/pre-pro/bookings/page.tsx",
  "app/app/pre-pro/coi/page.tsx",
  "app/app/pre-pro/holds/page.tsx",
  "app/app/pre-pro/page.tsx",
  "app/app/pre-pro/permits/page.tsx",
  "app/app/pre-pro/travel/page.tsx",
  "app/app/production/calendar/CalendarPageClient.tsx",
  "app/app/production/callsheets/CallSheetsPageClient.tsx",
  "app/app/production/cast/CastRosterClient.tsx",
  "app/app/production/cast/[id]/CastMemberDetailClient.tsx",
  "app/app/production/cast/new/NewCastMemberForm.tsx",
  "app/app/production/cast/pipeline/CastPipelineClient.tsx",
  "app/app/production/deliverables/DeliverablesClient.tsx",
  "app/app/production/projects/ProjectsPageClient.tsx",
  "app/app/production/projects/[id]/ProjectDetailClient.tsx",
  "app/app/production/projects/[id]/ask-the-machine/page.tsx",
  "app/app/production/projects/[id]/board/BoardPageClient.tsx",
  "app/app/production/projects/[id]/book/ProductionBookView.tsx",
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx",
  "app/app/production/projects/[id]/callsheets/new/NewCallSheetForm.tsx",
  "app/app/production/projects/[id]/change-orders/[coId]/page.tsx",
  "app/app/production/projects/[id]/change-orders/new/page.tsx",
  "app/app/production/projects/[id]/cinematography-ai/page.tsx",
  "app/app/production/projects/[id]/guide/page.tsx",
  "app/app/production/projects/[id]/invoicing/page.tsx",
  "app/app/production/projects/[id]/locations/page.tsx",
  "app/app/production/projects/[id]/members/page.tsx",
  "app/app/production/projects/[id]/pre-pro-studio/page.tsx",
  "app/app/production/projects/[id]/pre-pro/holds/page.tsx",
  "app/app/production/projects/[id]/pre-pro/page.tsx",
  "app/app/production/projects/[id]/pre-pro/permits/page.tsx",
  "app/app/production/projects/[id]/project-engine/page.tsx",
  "app/app/production/projects/[id]/schedule/[scheduleDayId]/ScheduleDayDetailClient.tsx",
  "app/app/production/projects/[id]/schedule/new/NewShootDayForm.tsx",
  "app/app/production/projects/[id]/scope/page.tsx",
  "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx",
  "app/app/production/projects/[id]/shoot/dprs/page.tsx",
  "app/app/production/projects/[id]/shoot/hot-costs/page.tsx",
  "app/app/production/projects/[id]/shoot/issues/page.tsx",
  "app/app/production/projects/[id]/shoot/page.tsx",
  "app/app/production/projects/[id]/shotlists/[shotListId]/ShotListDetailClient.tsx",
  "app/app/production/projects/[id]/shotlists/new/page.tsx",
  "app/app/production/projects/[id]/talent-callsheets/[talentCallSheetId]/TalentCallSheetDetailClient.tsx",
  "app/app/production/projects/[id]/talent-callsheets/new/NewTalentCallSheetForm.tsx",
  "app/app/production/projects/[id]/tasks/ProjectTasksClient.tsx",
  "app/app/production/projects/[id]/traffic/page.tsx",
  "app/app/production/projects/[id]/traffic/qc/page.tsx",
  "app/app/production/projects/[id]/traffic/rights/page.tsx",
  "app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx",
  "app/app/production/projects/[id]/treatment/TreatmentBuilderClient.tsx",
  "app/app/production/projects/[id]/wrap/archive/page.tsx",
  "app/app/production/projects/[id]/wrap/closeouts/page.tsx",
  "app/app/production/projects/[id]/wrap/collections/page.tsx",
  "app/app/production/projects/[id]/wrap/issues/page.tsx",
  "app/app/production/projects/[id]/wrap/learning/page.tsx",
  "app/app/production/projects/[id]/wrap/packet/page.tsx",
  "app/app/production/projects/[id]/wrap/page.tsx",
  "app/app/production/projects/new/page.tsx",
  "app/app/production/shotlists/ShotListsPageClient.tsx",
  "app/app/production/talent-callsheets/TalentCallSheetsClient.tsx",
  "app/app/production/tasks/TasksPageClient.tsx",
  "app/app/project-engine/briefs/[id]/intake-review/page.tsx",
  "app/app/project-engine/briefs/[id]/page.tsx",
  "app/app/project-engine/links/page.tsx",
  "app/app/project-engine/new/page.tsx",
  "app/app/project-engine/page.tsx",
  "app/app/reference/page.tsx",
  "app/app/settings/page.tsx",
  "app/app/system/integrations/page.tsx",
  "app/app/system/page.tsx",
  "app/app/system/workspace/page.tsx",
  "app/app/timeline/page.tsx",
  "app/app/traffic/page.tsx",
  "app/app/traffic/qc/page.tsx",
  "app/app/traffic/rights/page.tsx",
  "app/app/traffic/versions/page.tsx",
  "app/app/vendors/[id]/page.tsx",
  "app/app/vendors/categories/page.tsx",
  "app/app/vendors/commitments/page.tsx",
  "app/app/vendors/invoices/page.tsx",
  "app/app/vendors/new/page.tsx",
  "app/app/vendors/page.tsx",
  "app/app/vendors/purchase-orders/page.tsx",
  "app/app/vendors/quotes/page.tsx",
  "app/app/wrap/actualization/page.tsx",
  "app/app/wrap/billing/page.tsx",
  "app/app/wrap/closeouts/page.tsx",
  "app/app/wrap/collections/page.tsx",
  "app/app/wrap/issues/page.tsx",
  "app/app/wrap/page.tsx",
  "components/admin/CrewInvoiceList.tsx",
  "components/admin/GearInventoryAdmin.tsx",
  "components/admin/finance/FinanceCardLayout.tsx",
  "components/admin/finance/FinancialOS.tsx",
  "components/admin/production/creative/ReferenceWorkspace.tsx",
  "components/admin/production/creative/ScriptWorkspace.tsx",
  "components/system/UsersManager.tsx",
];

const DARK_BY_DESIGN = [
  "app/app/_design-preview/project-shell/page.tsx", // design preview
  "app/app/blog/preview/[slug]/page.tsx", // blog public-post preview
  "app/app/estimates/[id]/preview/page.tsx", // estimate print preview
  "app/app/production/callsheets/[id]/preview/page.tsx", // callsheet print preview
  "app/app/production/shotlists/[id]/field/page.tsx", // shotlist field checklist
];

/* Pages under app/app that are not workspace pages: they render the public
   site's paper auth frame (AuthPage), which no workspace wrapper covers. */
const PUBLIC_AUTH_FRAME = ["app/app/forgot-password/page.tsx"];

const REDIRECT_SHIMS = [
  "app/app/page.tsx",
  "app/app/contacts/[id]/page.tsx",
  "app/app/contacts/new/page.tsx",
  "app/app/contacts/page.tsx",
  "app/app/leads/page.tsx",
  "app/app/portal/page.tsx",
  "app/app/resources/page.tsx",
  "app/app/production/projects/[id]/cinematography/page.tsx",
  "app/app/production/projects/[id]/finance/page.tsx",
  // Folders that only hold per-item routes; the bare address opens the tab.
  "app/app/production/projects/[id]/budget/page.tsx",
  "app/app/production/projects/[id]/callsheets/page.tsx",
  "app/app/production/projects/[id]/change-orders/page.tsx",
  "app/app/production/projects/[id]/creative-detail/page.tsx",
  "app/app/production/projects/[id]/review/page.tsx",
  "app/app/production/projects/[id]/schedule/page.tsx",
  "app/app/production/projects/[id]/shoot-day-schedules/page.tsx",
  "app/app/production/projects/[id]/shotlists/page.tsx",
  "app/app/production/projects/[id]/talent-callsheets/page.tsx",
  "app/app/production/tasks/[projectId]/page.tsx",
  "app/app/projects/[id]/page.tsx",
  "app/app/projects/page.tsx",
  "app/app/settings/task-template/page.tsx",
  "app/app/settings/users/page.tsx",
  "app/app/production/callsheets/[id]/page.tsx",
  "app/app/production/callsheets/new/page.tsx",
  "app/app/production/schedule/[id]/page.tsx",
  "app/app/production/schedule/new/page.tsx",
  "app/app/production/shotlists/[id]/page.tsx",
  "app/app/production/shotlists/new/page.tsx",
  "app/app/production/talent-callsheets/[id]/page.tsx",
  "app/app/production/talent-callsheets/new/page.tsx",
  // Creation and edit URLs that resolve to the surface already owning the
  // action, so they render no paper of their own.
  "app/app/production/cast/[id]/edit/page.tsx",
  "app/app/production/projects/[id]/budget/creators/[creatorId]/page.tsx",
  "app/app/production/projects/[id]/budget/deliverables/new/page.tsx",
  "app/app/production/projects/[id]/budget/import-excel/page.tsx",
  "app/app/production/projects/[id]/budget/import-template/page.tsx",
  "app/app/production/projects/[id]/budget/rights-windows/new/page.tsx",
  "app/app/production/projects/[id]/traffic/versions/page.tsx",
  "app/app/vendors/commitments/new/page.tsx",
  "app/app/vendors/quotes/new/page.tsx",
  // Not a redirect: the in-app catch-all calls notFound() and hands rendering
  // to the app shell's not-found boundary, which draws its own paper.
  "app/app/[...unmatched]/page.tsx",
];

const RE_EXPORT_SHIMS = [
  "app/app/scope-engine/page.tsx",
  "app/app/scope-engine/new/page.tsx",
  "app/app/scope-engine/briefs/[id]/page.tsx",
  "app/app/scope-engine/briefs/[id]/intake-review/page.tsx",
];

/**
 * Test-only routes that render no product surface and are gated off in every
 * deployed environment, so paper coverage does not apply to them.
 */
const TEST_ONLY_PROBES = ["app/app/system/status-probe/page.tsx"];

const PLATFORM_INLINE_CREAM = [
  "app/(platform-admin)/platform/page.tsx",
  "app/(platform-admin)/platform/callsheet-affiliates/page.tsx",
  "app/(platform-admin)/platform/founders/page.tsx",
  "app/(platform-admin)/platform/tenants/page.tsx",
  "app/(platform-admin)/platform/tenants/[id]/page.tsx",
];

test("every wrapper holder exists and carries the paper wrapper", () => {
  for (const file of WRAPPER_HOLDERS) {
    assert.ok(existsSync(file), `paper wrapper holder does not exist: ${file}`);
    assert.match(
      readCode(file),
      WRAPPER,
      `paper wrapper holder no longer carries a wrapper: ${file}`,
    );
  }
});

test("every dark-by-design page exists and stays unwrapped", () => {
  for (const file of DARK_BY_DESIGN) {
    assert.ok(existsSync(file), `dark-by-design page does not exist: ${file}`);
    assert.doesNotMatch(
      readCode(file),
      WRAPPER,
      `dark-by-design page unexpectedly carries a paper wrapper: ${file}`,
    );
  }
});

test("every public-auth-frame page exists and renders AuthPage", () => {
  for (const file of PUBLIC_AUTH_FRAME) {
    assert.ok(existsSync(file), `public-auth-frame page does not exist: ${file}`);
    assert.match(
      readCode(file),
      /<AuthPage\b/,
      `public-auth-frame page no longer renders AuthPage: ${file}`,
    );
    assert.doesNotMatch(
      readCode(file),
      WRAPPER,
      `public-auth-frame page unexpectedly carries a workspace paper wrapper: ${file}`,
    );
  }
});

test("every workspace page.tsx lands in exactly one paper-coverage bucket", () => {
  const pages = [
    ...walkPages(join(ROOT, "app/app")),
    ...walkPages(join(ROOT, "app/(platform-admin)")),
  ]
    .map((page) => page.replace(`${ROOT}/`, ""))
    .sort();

  for (const page of pages) {
    const pageFile = join(ROOT, page);
    const bucketMatches = [
      ["resolves-to-wrapper", resolvesToWrapper(pageFile)],
      ["DARK_BY_DESIGN", DARK_BY_DESIGN.includes(page)],
      ["PUBLIC_AUTH_FRAME", PUBLIC_AUTH_FRAME.includes(page)],
      ["REDIRECT_SHIMS", REDIRECT_SHIMS.includes(page)],
      ["RE_EXPORT_SHIMS", RE_EXPORT_SHIMS.includes(page)],
      ["PLATFORM_INLINE_CREAM", PLATFORM_INLINE_CREAM.includes(page)],
      ["TEST_ONLY_PROBES", TEST_ONLY_PROBES.includes(page)],
    ] as const;
    const matchedBuckets = bucketMatches
      .filter(([, matched]) => matched)
      .map(([bucket]) => bucket);

    assert.equal(
      matchedBuckets.length,
      1,
      `${page} landed in ${matchedBuckets.length} paper-coverage buckets (${matchedBuckets.join(", ") || "none"}). Classify the new page: add it to a bucket list in this test, or confirm it should resolve to the wrapper.`,
    );

    if (matchedBuckets[0] === "PLATFORM_INLINE_CREAM") {
      const layout = join(dirname(pageFile), "layout.tsx");
      const platformLayout = join(
        ROOT,
        "app/(platform-admin)/platform/layout.tsx",
      );
      const pageOrLayout =
        read(pageFile) +
        (existsSync(layout) ? read(layout) : "") +
        read(platformLayout);
      assert.ok(
        pageOrLayout.includes("#f1eee6"),
        `platform inline-cream page has no #f1eee6 ground in itself or its platform layout: ${page}`,
      );
    }
  }
});

test("platform layout owns the inline cream shell", () => {
  const layout = read("app/(platform-admin)/platform/layout.tsx");

  assert.ok(layout.includes("#f1eee6"), "platform layout is missing #f1eee6");
  assert.ok(
    !layout.includes("#fafafa"),
    "platform layout still carries the old #fafafa ground",
  );
});

test("the wrapper check still catches a real wrapper", () => {
  // A page that genuinely renders the wrapper must survive stripping. If this
  // fails, readCode is eating code and every check above is vacuous.
  const holder = "app/app/clients/page.tsx";
  assert.ok(existsSync(holder), `fixture page is gone: ${holder}`);
  assert.match(
    readCode(holder),
    WRAPPER,
    `readCode is removing real code: ${holder} renders a paper wrapper and the stripped source no longer shows it.`,
  );
});
