import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const vendorPages = [
  "app/app/vendors/page.tsx",
  "app/app/vendors/[id]/page.tsx",
  "app/app/vendors/categories/page.tsx",
  "app/app/vendors/quotes/page.tsx",
  "app/app/vendors/commitments/page.tsx",
  "app/app/vendors/purchase-orders/page.tsx",
  "app/app/vendors/invoices/page.tsx",
];

test("vendor admin routes retain the donor workflow and Production Engine paths", () => {
  const source = vendorPages.map(read).join("\n");
  for (const heading of [
    "Vendors",
    "Vendor Categories",
    "Vendor Quotes",
    "Commitments",
    "Purchase Orders",
    "Vendor Invoices",
  ]) {
    assert.match(source, new RegExp(heading, "i"));
  }
  assert.doesNotMatch(source, /["'`]\/admin\//);
  assert.match(source, /\/app\/vendors\/quotes/);
  assert.match(source, /\/app\/vendors\/commitments/);
  assert.match(source, /\/app\/vendors\/purchase-orders/);
  assert.match(source, /\/app\/vendors\/invoices/);
});

test("server-rendered vendor queues remain tenant scoped", () => {
  for (const file of vendorPages) {
    const source = read(file);
    assert.match(source, /runPageInTenantScope/);
    assert.match(source, /redirect\("\/sign-in"\)/);
  }
});

test("vendor donor controls are backed by live Production Engine APIs", () => {
  assert.match(read("app/app/vendors/new/page.tsx"), /fetch\("\/api\/vendors"/);
  assert.match(read("components/admin/NewCategoryForm.tsx"), /fetch\("\/api\/vendor-categories"/);
  for (const route of [
    "app/api/vendors/route.ts",
    "app/api/vendor-categories/route.ts",
    "app/api/vendor-quotes/route.ts",
    "app/api/vendor-commitments/route.ts",
    "app/api/vendor-invoices/route.ts",
  ]) {
    const source = read(route);
    assert.match(source, /withTenantRoute/);
  }
});

test("vendor status chips use the target persistence enums", () => {
  assert.match(read("components/admin/VendorQuoteStatusChip.tsx"), /open: "Open"/);
  assert.match(read("components/admin/VendorCommitmentStatusChip.tsx"), /fulfilled/);
  assert.match(read("components/admin/VendorPaymentStatusChip.tsx"), /scheduled/);
});
