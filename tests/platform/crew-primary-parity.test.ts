import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("crew detail preserves the donor phone and linked Contact exits", () => {
  const detail = read("app/app/crew/[id]/page.tsx");

  assert.match(detail, /href=\{`tel:\$\{row\.phone\}`\}/);
  assert.match(detail, /href=\{`\/app\/people\/\$\{row\.personId\}`\}/);
  assert.match(detail, />\s*View Contact\s*</);
});

test("new crew uses the donor standard paper width", () => {
  const form = read("app/app/crew/new/page.tsx");
  assert.match(form, /<AdminPaperPage width="standard">/);
});
