import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const SENT_WITH_PE = readFileSync("components/shared/SentWithPE.tsx", "utf8");
const PRINT_DOC_SHELL = readFileSync("components/shared/PrintDocShell.tsx", "utf8");
const WORKSPACE_ROUTE = readFileSync("app/api/system/workspace/route.ts", "utf8");

const PAGE_FILES = [
  "app/cs/[token]/page.tsx",
  "app/tcs/[token]/page.tsx",
  "app/sl/[token]/page.tsx",
  "app/sds/[token]/page.tsx",
  "app/treatment/[token]/page.tsx",
  "app/d/[token]/page.tsx",
  "app/book/[token]/page.tsx",
  "app/estimate/options/[token]/page.tsx",
  "app/estimate/[token]/page.tsx",
];

test("SentWithPE links to the estimator with an attribution param", () => {
  assert.match(SENT_WITH_PE, /estimator\?from=/);
});

test("PrintDocShell threads the sentWithFrom prop", () => {
  assert.match(PRINT_DOC_SHELL, /sentWithFrom/);
});

for (const file of PAGE_FILES) {
  test(`${file} renders the credit conditionally and reads the toggle`, () => {
    const source = readFileSync(file, "utf8");
    assert.match(source, /SentWithPE|sentWithFrom/);
    assert.match(source, /showPoweredByOnPublicPages/);
  });
}

test("workspace settings API accepts the toggle", () => {
  assert.match(WORKSPACE_ROUTE, /showPoweredByOnPublicPages/);
});

test("cs/tcs public pages keep their token-resolved tenant scope idiom", () => {
  const cs = readFileSync("app/cs/[token]/page.tsx", "utf8");
  const tcs = readFileSync("app/tcs/[token]/page.tsx", "utf8");
  assert.match(cs, /resolve.*Token|withTenant/);
  assert.match(tcs, /resolve.*Token|withTenant/);
});
