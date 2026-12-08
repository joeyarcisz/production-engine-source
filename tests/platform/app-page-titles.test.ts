/**
 * Every authenticated page names itself in the browser tab.
 *
 * WHAT WAS WRONG. app/app/layout.tsx sets `title.default` to "Workspace ·
 * Production Engine" and passes child titles through unchanged
 * (`template: "%s"`). That default was written as a stopgap: it replaced a
 * marketing tagline on every /app tab, and its own comment says giving the
 * remaining pages real titles is per-page work. Measured on this tree before
 * this file existed: 200 page.tsx under app/app, 24 with a metadata export.
 * So 176 tabs read "Workspace · Production Engine", and a producer with six
 * of them open could not tell any apart.
 *
 * WHAT THIS FILE PINS, so page 201 cannot inherit the same non-answer:
 *
 *   1. Every page declares a title, in the page or in a sibling layout.tsx
 *      (the only place a client-component page can put one).
 *   2. The one exception is a redirect shim, which answers 3xx and emits no
 *      HTML, so it has no tab to name. Detected structurally (no JSX and a
 *      redirect call) AND pinned by route below, so neither a new shim nor a
 *      page that quietly lost its markup slips through unnoticed.
 *   3. One separator. Twelve of the original 24 used "·" and nine used "|";
 *      "·" won because it is the majority and what the newest pages use.
 *      Every title now reads "<page> · Production Engine", specific part
 *      first, because a tab strip shows about the first twelve characters.
 *   4. The words match the menu. lib/app-nav.ts is the product's vocabulary,
 *      and a tab that says something the sidebar does not is a new
 *      inconsistency rather than a fix. Derived from APP_NAV, not a hand
 *      copy, so renaming a nav row forces the tab to follow.
 *
 * WHAT IT DOES NOT PIN. Detail pages carry a static noun ("Estimate",
 * "Vendor", "Call sheet"), not the record's name. `generateMetadata` runs as
 * its own render pass, and no page under app/app wraps its loader in React's
 * `cache()`, so naming the record would mean a second database query per page
 * view purely to label a tab. Three estimates open still read alike; three
 * DIFFERENT kinds of record no longer do.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import test from "node:test";
import {
  ACCOUNT_NAV,
  APP_NAV,
  PLATFORM_OWNER_NAV,
  type AppNavItem,
} from "../../lib/app-nav";

const ROOT = process.cwd();
const APP_DIR = join(ROOT, "app", "app");
const SUFFIX = " · Production Engine";

function findPages(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) findPages(full, found);
    else if (entry.name === "page.tsx") found.push(full);
  }
  return found;
}

/** "/app/production/projects/[id]/shoot" for the file that serves it. */
function routeOf(file: string): string {
  return "/" + relative(join(ROOT, "app"), file).replace(/\/page\.tsx$/, "");
}

/**
 * The title literals inside a module's `metadata` export.
 *
 * Scoped to the metadata object rather than the whole file, because page
 * bodies are full of unrelated `title:` keys: Prisma selects, JSX props, and
 * record fields. Returns [] when the module declares no metadata.
 */
function declaredTitles(source: string): string[] {
  const start = source.indexOf("export const metadata");
  if (start === -1) return [];
  const end = source.indexOf("};", start);
  const block = source.slice(start, end === -1 ? source.length : end);
  return [...block.matchAll(/title:\s*"([^"]+)"/g)].map((m) => m[1]);
}

/** Where a route's tab name is allowed to live: the page, or its own layout. */
function titleSourcesFor(pageFile: string): { file: string; titles: string[] }[] {
  const files = [pageFile, join(dirname(pageFile), "layout.tsx")].filter(existsSync);
  return files.map((file) => ({ file, titles: declaredTitles(readFileSync(file, "utf8")) }));
}

/**
 * A module with no markup in it renders nothing, so it has no tab.
 *
 * `</Foo` and `/>` are the two shapes JSX cannot avoid and TypeScript generics
 * never produce, which matters here: `Parameters<typeof Page>` appears in most
 * of these files and a naive `<Word>` match calls it markup.
 */
function rendersMarkup(source: string): boolean {
  return /<\/[A-Za-z]/.test(source) || /\/>/.test(source);
}

/**
 * Redirect shims. Each one resolves a legacy URL and calls redirect(), so the
 * response is a 3xx with no document: there is no tab, and a title would be
 * dead code. Adding a row here is a deliberate act, and the structural check
 * below refuses a row that actually renders something.
 */
const REDIRECT_SHIMS: readonly string[] = [
  "/app", // first-run entry: Getting Started or the projects list
  // Catch-all for in-app URLs matching no route. It calls notFound() and
  // renders nothing of its own, so the tab title comes from the app shell's
  // not-found boundary rather than from this file.
  "/app/[...unmatched]",
  "/app/contacts", // Contacts became /app/people
  "/app/contacts/[id]",
  "/app/contacts/new",
  "/app/leads", // Discovery Intake was absorbed into the pipeline
  "/app/portal", // the section has exactly one surface
  "/app/production/callsheets/[id]", // editors moved under the project tree so
  "/app/production/callsheets/new", // they inherit the ProjectShell header
  "/app/production/projects/[id]/cinematography",
  "/app/production/projects/[id]/finance",
  // Folders that only hold per-item routes; the bare address opens the tab.
  "/app/production/projects/[id]/budget",
  "/app/production/projects/[id]/callsheets",
  "/app/production/projects/[id]/change-orders",
  "/app/production/projects/[id]/creative-detail",
  "/app/production/projects/[id]/review",
  "/app/production/projects/[id]/schedule",
  "/app/production/projects/[id]/shoot-day-schedules",
  "/app/production/projects/[id]/shotlists",
  "/app/production/projects/[id]/talent-callsheets",
  "/app/production/schedule/[id]",
  "/app/production/schedule/new",
  "/app/production/shotlists/[id]",
  "/app/production/shotlists/new",
  "/app/production/talent-callsheets/[id]",
  "/app/production/talent-callsheets/new",
  "/app/production/tasks/[projectId]",
  "/app/projects", // donor-compatible project links
  "/app/projects/[id]",
  "/app/resources", // the hub's directories became tabs on Contacts
  // Scope Engine was renamed Project Engine. These four used to re-export the
  // new pages' components, which rendered one screen at two live URLs and left
  // the /app/scope-engine copy with no guidance entry and therefore no "What
  // this page is for" line at all. They redirect now, like every other legacy
  // route in this app.
  "/app/scope-engine",
  "/app/scope-engine/briefs/[id]",
  "/app/scope-engine/briefs/[id]/intake-review",
  "/app/scope-engine/new",
  // These resolve to the surface that already owns the action rather than
  // opening a second place to do it: the budget, shot list and schedule
  // editors keep creation inline, and the vendor queues put the create form at
  // the top of the list.
  "/app/production/cast/[id]/edit",
  "/app/production/projects/[id]/budget/creators/[creatorId]",
  "/app/production/projects/[id]/budget/deliverables/new",
  "/app/production/projects/[id]/budget/import-excel",
  "/app/production/projects/[id]/budget/import-template",
  "/app/production/projects/[id]/budget/rights-windows/new",
  "/app/production/projects/[id]/traffic/versions",
  "/app/vendors/commitments/new",
  "/app/vendors/quotes/new",
  "/app/settings/task-template", // Settings split into System
  "/app/settings/users",
];

const PAGES = findPages(APP_DIR).sort();

test("every page under app/app names itself, or is a redirect shim", () => {
  const untitled: string[] = [];
  for (const file of PAGES) {
    const route = routeOf(file);
    if (REDIRECT_SHIMS.includes(route)) continue;
    const sources = titleSourcesFor(file);
    if (sources.every((s) => s.titles.length === 0)) untitled.push(route);
  }
  assert.deepEqual(
    untitled,
    [],
    "These pages have no metadata title, so their tab falls back to " +
      `app/app/layout.tsx's "Workspace${SUFFIX}" and tells a producer nothing ` +
      "about which page it is:\n  " +
      untitled.join("\n  ") +
      "\nAdd `export const metadata = { title: \"<page>" +
      SUFFIX +
      '" };` to the page. If the page is a client component ("use client"), ' +
      "Next will not accept the export there: put it in a sibling layout.tsx " +
      "that returns its children, as app/app/estimates/new/layout.tsx does. " +
      "If the route is a pure redirect, add it to REDIRECT_SHIMS with the " +
      "reason.",
  );
});

test("REDIRECT_SHIMS holds exactly the pages that render nothing", () => {
  // redirect() hands the URL to another route; notFound() hands it to the
  // segment's not-found boundary. Either way the file renders no markup of its
  // own and owns no tab name, which is what this pin is actually about.
  const structural = PAGES.filter((file) => {
    const source = readFileSync(file, "utf8");
    return !rendersMarkup(source) && /\b(?:redirect|notFound)\(/.test(source);
  }).map(routeOf);

  assert.deepEqual(
    [...REDIRECT_SHIMS].sort(),
    structural.sort(),
    "The pinned exception list and the pages that actually render nothing " +
      "have diverged. A route in the pin that renders markup is a real page " +
      "owed a title; a route that renders nothing and is not pinned is an " +
      "undocumented exception.",
  );
});

test("every declared tab name uses one separator and leads with the page", () => {
  const wrong: string[] = [];
  for (const file of PAGES) {
    for (const { file: from, titles } of titleSourcesFor(file)) {
      for (const title of titles) {
        // Exactly "<specific thing> · Production Engine": no "|" anywhere, no
        // second "·", and the product name last so the first characters a tab
        // strip can show are the ones that identify the page.
        if (!/^[^|·]+ · Production Engine$/.test(title)) {
          wrong.push(`${relative(ROOT, from)}: "${title}"`);
        }
      }
    }
  }
  assert.deepEqual(
    wrong,
    [],
    "Every /app tab name must read `<page>" +
      SUFFIX +
      "`. These do not, which is how the app ended up with twelve titles " +
      'using "·" and nine using "|":\n  ' +
      wrong.join("\n  "),
  );
});

/** Every label in APP_NAV that points at a given route. */
function navLabelsByHref(): Map<string, string[]> {
  const byHref = new Map<string, string[]>();
  const walk = (items: readonly AppNavItem[]) => {
    for (const item of items) {
      byHref.set(item.href, [...(byHref.get(item.href) ?? []), item.label]);
      if (item.children?.length) walk(item.children);
    }
  };
  walk(APP_NAV);
  walk(ACCOUNT_NAV);
  walk(PLATFORM_OWNER_NAV);
  return byHref;
}

const normalize = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

test("a tab for a menu destination says what the menu says", () => {
  const mismatched: string[] = [];
  for (const [href, labels] of navLabelsByHref()) {
    const file = join(ROOT, "app", href, "page.tsx");
    assert.ok(existsSync(file), `APP_NAV points at ${href}, which has no page.tsx`);
    const titles = titleSourcesFor(file).flatMap((s) => s.titles);
    assert.ok(titles.length > 0, `${href} is in the menu and has no tab name`);
    const named = titles[0].slice(0, -SUFFIX.length);
    if (!labels.some((label) => normalize(named).includes(normalize(label)))) {
      mismatched.push(`${href}: tab "${named}" vs menu ${labels.map((l) => `"${l}"`).join(" / ")}`);
    }
  }
  assert.deepEqual(
    mismatched,
    [],
    "A tab must use the word the sidebar uses for the same page, or the " +
      "product has two vocabularies for one thing:\n  " +
      mismatched.join("\n  ") +
      "\nThis check reads lib/app-nav.ts directly, so renaming a menu row " +
      "means renaming the tab with it.",
  );
});
