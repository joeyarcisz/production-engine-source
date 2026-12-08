import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { parseMoney } from "../../lib/money-input";

const file = "app/app/production/projects/[id]/tabs/CrewTab.tsx";
const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declaration = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "parseRateDraft");
assert.ok(declaration, "CrewTab must retain its local rate-validation boundary");

// Execute the actual local parser with its real shared money helper. Keeping
// the validation unexported does not require duplicating it inside this test.
const compiled = ts.transpileModule(declaration.getText(source), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const parseRateDraft = new Function("parseMoney", `${compiled}\nreturn parseRateDraft;`)(parseMoney) as (
  draft: string,
) => number | null | undefined;

for (const draft of ["-0.001", "-0.004", "-0.0001"]) {
  test(`negative crew amount ${draft} is rejected before cents rounding can turn it into zero`, () => {
    assert.equal(parseRateDraft(draft), undefined, "negative money must not become a zero-dollar PATCH");
  });
}

test("pre-round validation preserves nonnegative rounding, currency compatibility and blank clearing", () => {
  for (const [draft, expected] of [["0", 0], ["0.001", 0], ["73.19", 73.19], ["$1,234.56", 1234.56], ["", null], ["  ", null]] as const) {
    assert.equal(parseRateDraft(draft), expected, draft || "blank");
  }
  assert.equal(parseRateDraft("-0.01"), undefined);
  assert.equal(parseRateDraft("75oops"), undefined);
});
