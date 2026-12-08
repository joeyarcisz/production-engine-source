import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("project invoicing restores donor money story and create workflow", () => {
  const source = read("app/app/production/projects/[id]/invoicing/page.tsx");
  assert.match(source, /AdminPaperPage/);
  assert.match(source, /Project value/);
  assert.match(source, /Billed/);
  assert.match(source, /Collected/);
  assert.match(source, /Left to bill/);
  assert.match(source, /ProjectInvoiceCreate/);
  assert.match(source, /InvoicesTable/);
  assert.match(source, /runPageInTenantScope/);
});
