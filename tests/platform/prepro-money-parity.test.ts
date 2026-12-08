import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("global pre-pro queues render the donor records instead of project-directory placeholders", () => {
  for (const file of [
    "app/app/pre-pro/holds/page.tsx",
    "app/app/pre-pro/bookings/page.tsx",
    "app/app/pre-pro/travel/page.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /runPageInTenantScope/);
    assert.match(source, /findMany/);
    assert.doesNotMatch(source, /Open projects|Open project travel|BookingsBoard/);
    assert.doesNotMatch(source, /["'`]\/admin\//);
  }
});

test("Money invoices retain the donor cockpit, metrics, and full invoice table", () => {
  const source = read("app/app/financials/invoices/page.tsx");
  assert.match(source, /FinanceCardPage/);
  assert.match(source, /Outstanding/);
  assert.match(source, /Overdue/);
  assert.match(source, /Collected/);
  assert.match(source, /InvoicesTable/);
  assert.match(source, /runPageInTenantScope/);
});

/**
 * This used to require a donor loading.tsx on each major admin queue. Those
 * files are gone: a route-level loading.tsx puts a Suspense boundary over the
 * authenticated tree, and Next flushes the HTTP status before any page body
 * runs, so every notFound() and every thrown error underneath it answered 200.
 * See tests/platform/authenticated-status-honesty.test.ts for the measurements
 * and for the rule that keeps them gone. A slow page that wants a skeleton
 * uses an in-page <Suspense> instead, which leaves the status honest.
 */
test("no admin queue reintroduces a route-level loading skeleton", () => {
  for (const file of [
    "app/app/loading.tsx",
    "app/app/blog/loading.tsx",
    "app/app/crew/loading.tsx",
    "app/app/crew-invoices/loading.tsx",
    "app/app/documents/loading.tsx",
    "app/app/pipeline/loading.tsx",
    "app/app/portal/loading.tsx",
    "app/app/gear/loading.tsx",
    "app/app/settings/loading.tsx",
  ]) {
    assert.equal(
      existsSync(path.join(ROOT, file)),
      false,
      `${file} makes every notFound() and every thrown error beneath it answer HTTP 200.`,
    );
  }
});
