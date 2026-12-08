/**
 * Two dead ends this suite exists to keep closed.
 *
 * 1. QC decisions. `POST /api/traffic/qc-passes` could open a pass, and there
 *    was no route to ever close one: `app/api/traffic/qc-passes/[id]` and its
 *    `waive` child were never cloned from the donor. QCPassForm rendered the
 *    checklist as permanently `disabled` checkboxes above the line "Update
 *    results from the QC pass detail view", and that detail view did not
 *    exist. Every QC pass in the product was write-once and stuck on pending.
 *
 * 2. Surfaces with no inbound link. /app/traffic, /app/pre-pro, /app/reference
 *    and /app/portal all rendered but appeared in no menu, and /app/portal was
 *    a hard 404 while /app/portal/requests underneath it worked.
 *    /app/observability and /app/timeline are requirePlatformOwner()-gated,
 *    which is legitimate, but they were hidden by omission from every menu
 *    rather than shown to the owners they are for.
 *
 * This repo has no server actions, so every write is an explicit fetch to a
 * route handler and must appear as a literal URL in a page or component. That
 * makes "nothing calls this" provable by scanning app/ and components/ with
 * the api tree excluded.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const SCAN_ROOTS = ["app", "components"];
const SKIP_DIRS = new Set(["api", "node_modules", ".next"]);

function collectSources(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectSources(path.join(dir, entry.name), out);
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const UI_SOURCES = SCAN_ROOTS.flatMap((r) => collectSources(path.join(ROOT, r)));
const UI_TEXT = UI_SOURCES.map((f) => readFileSync(f, "utf8")).join("\n");

function read(rel: string): string {
  const full = path.join(ROOT, rel);
  assert.ok(existsSync(full), `${rel} does not exist`);
  return readFileSync(full, "utf8");
}

test("the QC pass decision route exists and exports GET, PATCH and DELETE", () => {
  const src = read("app/api/traffic/qc-passes/[id]/route.ts");
  for (const method of ["GET", "PATCH", "DELETE"]) {
    assert.match(
      src,
      new RegExp(`export const ${method}\\s*=`),
      `qc-passes/[id] must export ${method}`,
    );
  }
  // Fail-closed tenancy: bare-id lookups stay inside the tenant filter.
  assert.ok(
    !/prisma\.qCPass\.findUnique/.test(src),
    "scoped bare-id lookups must use findFirst, never findUnique",
  );
  assert.match(
    src,
    /withTenantRoute\(/,
    "every handler must go through withTenantRoute",
  );
});

test("the QC waive route exists, is tenant-wrapped, and refuses a decided pass", () => {
  const src = read("app/api/traffic/qc-passes/[id]/waive/route.ts");
  assert.match(src, /export const POST\s*=\s*withTenantRoute\(/);
  assert.match(
    src,
    /result !== "pending"[\s\S]{0,200}409/,
    "waiving an already-decided pass must 409",
  );
  assert.ok(
    !/prisma\.qCPass\.findUnique/.test(src),
    "scoped bare-id lookups must use findFirst, never findUnique",
  );
});

test("something in the product actually calls the QC decision routes", () => {
  assert.match(
    UI_TEXT,
    /\/api\/traffic\/qc-passes\/\$\{passId\}`/,
    "PATCH /api/traffic/qc-passes/[id] has no UI caller",
  );
  assert.match(
    UI_TEXT,
    /\/api\/traffic\/qc-passes\/\$\{passId\}\/waive`/,
    "POST /api/traffic/qc-passes/[id]/waive has no UI caller",
  );
});

test("the QC checklist is editable, not a disabled decoration", () => {
  const src = read("components/admin/traffic/QCPassActions.tsx");
  assert.match(
    src,
    /type="checkbox"[\s\S]{0,120}onChange=\{\(\) => toggleItem\(key\)\}/,
    "checklist items must be toggleable",
  );
  assert.ok(
    !/type="checkbox"[\s\S]{0,60}disabled/.test(src),
    "the decision component must not render disabled checkboxes",
  );
  // The old copy pointed at a detail view that never existed.
  const form = read("components/admin/traffic/QCPassForm.tsx");
  assert.ok(
    !/QC pass detail view/.test(form),
    "QCPassForm must not point users at a detail view that does not exist",
  );
});

test("every QC surface renders the decision controls", () => {
  for (const rel of [
    "app/app/traffic/qc/page.tsx",
    "app/app/production/projects/[id]/traffic/qc/page.tsx",
    "app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx",
  ]) {
    assert.match(
      read(rel),
      /<QCPassActions/,
      `${rel} lists QC passes but offers no way to decide one`,
    );
  }
});

test("no surface exists that navigation cannot reach", () => {
  const nav = read("lib/app-nav.ts");
  for (const href of [
    "/app/traffic",
    "/app/pre-pro",
    "/app/reference",
    "/app/portal/requests",
  ]) {
    assert.match(
      nav,
      new RegExp(`href: "${href}"`),
      `${href} renders but appears in no menu`,
    );
  }
});

test("platform-owner surfaces are linked for owners, not hidden from everyone", () => {
  const nav = read("lib/app-nav.ts");
  assert.match(nav, /PLATFORM_OWNER_NAV/);
  for (const href of ["/app/observability", "/app/timeline"]) {
    assert.match(
      nav,
      new RegExp(`href: "${href}"`),
      `${href} is owner-gated but reachable from nowhere`,
    );
    // Still gated on the server. Nav visibility is not the access control.
    const page = read(`app${href}/page.tsx`);
    assert.match(
      page,
      /requirePlatformOwner\(\)/,
      `${href} must stay server-gated regardless of who sees the link`,
    );
  }
  // The flag is decided on the server and passed down, never computed client side.
  assert.match(read("app/app/layout.tsx"), /isPlatformOwner\(session\?\.uid\)/);
  assert.match(read("components/app/AppAccountMenu.tsx"), /platformOwner \?/);
});

test("/app/portal is not a hard 404 above a working child route", () => {
  assert.ok(
    existsSync(path.join(ROOT, "app/app/portal/requests/page.tsx")),
    "precondition: /app/portal/requests exists",
  );
  assert.match(
    read("app/app/portal/page.tsx"),
    /redirect\("\/app\/portal\/requests"\)/,
  );
});
