/**
 * Guard against the defect class "no front door": a complete, validated,
 * tenant-scoped API route that no UI can reach.
 *
 * The COI lane was the P1 case. POST /api/pre-pro/coi-requests and
 * POST /api/pre-pro/coi-records were fully implemented and had zero callers,
 * so /app/pre-pro/coi was a read-only view of a table nothing could write and
 * the readiness engine's "insurance / COI request" gap was unclearable.
 *
 * This repo has no server actions, so every write is an explicit fetch to a
 * route handler and must appear as a literal URL in a page or component. A
 * write path cannot hide from this scan.
 *
 * Scope is deliberately the COI lane only.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const SCAN_ROOTS = ["app", "components"];
// Route handlers reference their own paths in log strings. Excluding the API
// tree is what makes an "is anything CALLING this" assertion meaningful.
const SKIP_DIRS = new Set(["api", "node_modules", ".next"]);

function collectSources(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectSources(path.join(dir, entry.name), out);
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const sources = SCAN_ROOTS.flatMap((r) => collectSources(path.join(ROOT, r))).map(
  (file) => ({
    path: path.relative(ROOT, file),
    text: readFileSync(file, "utf8"),
  }),
);

/**
 * Each entry: the route file that must exist, the exported handlers, and the
 * literal a UI caller has to contain. Template callers (`${id}`) are matched on
 * the stable prefix.
 */
const COI_WRITE_ROUTES = [
  {
    routeFile: "app/api/pre-pro/coi-requests/route.ts",
    methods: ["POST"],
    callerLiteral: "/api/pre-pro/coi-requests",
    what: "request a COI (writes InsuranceRequest)",
  },
  {
    routeFile: "app/api/pre-pro/coi-records/route.ts",
    methods: ["POST"],
    callerLiteral: "/api/pre-pro/coi-records",
    what: "record a received certificate (writes COIRecord)",
  },
  {
    routeFile: "app/api/pre-pro/coi-records/[id]/route.ts",
    methods: ["PATCH"],
    callerLiteral: "/api/pre-pro/coi-records/",
    what: "advance a COI status (canTransitionCOI)",
  },
] as const;

for (const route of COI_WRITE_ROUTES) {
  test(`${route.routeFile} is reachable from the app UI: ${route.what}`, () => {
    const src = readFileSync(path.join(ROOT, route.routeFile), "utf8");
    for (const method of route.methods) {
      // PE wraps handlers in withTenantRoute, so the export is a const.
      assert.match(
        src,
        new RegExp(`export const ${method}\\b`),
        `${route.routeFile} should export ${method}`,
      );
    }

    const callers = sources.filter(
      (file) => file.text.includes(route.callerLiteral) && file.text.includes("fetch("),
    );

    assert.ok(
      callers.length > 0,
      `No page or component under ${SCAN_ROOTS.join("/")} fetches "${route.callerLiteral}". ` +
        `A complete write route with no caller is the "no front door" defect: the product ` +
        `presents ${route.what} as available and cannot do it.`,
    );
  });
}

test("the project COI page is a real route, not a link into the read-only roll-up", () => {
  // lib/project-nav.ts and the project Pre-Pro cockpit both send the producer
  // here. Both used to point at /app/pre-pro/coi?projectId=, a queue with no
  // controls on it.
  const page = "app/app/production/projects/[id]/pre-pro/coi/page.tsx";
  assert.ok(existsSync(path.join(ROOT, page)), `${page} must exist`);

  const nav = readFileSync(path.join(ROOT, "lib/project-nav.ts"), "utf8");
  assert.match(
    nav,
    /key: "cois".*route: "\/app\/production\/projects\/:id\/pre-pro\/coi"/,
  );
});

test("the pre-pro COI tile counts requests without a certificate, not records in flight", () => {
  // The old count was COIRecord rows in REQUESTED/DRAFT, which read 0 for a
  // request with no certificate at all: a false all-clear.
  const src = readFileSync(
    path.join(ROOT, "components/admin/PrePoCockpitCards.tsx"),
    "utf8",
  );
  assert.match(src, /insuranceRequest\.count/);
  assert.match(src, /certificate_received/);
  assert.match(src, /endorsement_issued/);
});

test("the cross-project COI queue lists request-less certificate records", () => {
  // COIRecord.insuranceRequestId is nullable, so a certificate can exist with
  // no request behind it. Listing insuranceRequest rows alone made the seeded
  // standalone certificate structurally invisible while the Pre-Pro hub tile
  // counted it, so the tile and the list disagreed about a record that exists.
  const src = readFileSync(path.join(ROOT, "app/app/pre-pro/coi/page.tsx"), "utf8");
  assert.match(src, /cOIRecord\.findMany/);
  assert.match(src, /insuranceRequestId: null/);
});
