import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildWhere } from "../../lib/crew-sourcing";
import { MONEY_INPUT_PROPS, parseMoney, parseMoneyToCents } from "../../lib/money-input";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

// Defect 1: buildWhere always applied the "C" tier whitelist, so every crew row
// with a NULL priorityTier was invisible to Find Crew - including all three
// crew the QA seed creates. GET /api/people/crew/source?role=Gaffer returned
// {"results":[],"count":0} with an active Gaffer on the roster.
test("crew sourcing does not filter on tier when the producer picks Any", () => {
  const where = JSON.stringify(buildWhere({ role: "Gaffer" }));
  assert.doesNotMatch(
    where,
    /priorityTier/,
    "no tier requested must mean no tier predicate, or NULL-tier crew are unreachable",
  );
});

test("crew sourcing still narrows by tier when one is requested", () => {
  const where = buildWhere({ minTier: "B" });
  assert.deepEqual(where.AND, [{ priorityTier: { in: ["A", "B"] } }]);
  assert.deepEqual(buildWhere({ minTier: "A" }).AND, [
    { priorityTier: { in: ["A"] } },
  ]);
  assert.deepEqual(buildWhere({ minTier: "D" }).AND, [
    { priorityTier: { in: ["A", "B", "C", "D"] } },
  ]);
});

test("crew sourcing always excludes soft-deleted rows", () => {
  assert.equal(buildWhere({}).deletedAt, null);
  assert.equal(buildWhere({ minTier: "A" }).deletedAt, null);
});

// Defect 2: the crew list filters on canonicalDepartment, metroArea and
// priorityTier, but the create/edit form had no field for any of them, so
// every crew member created in PE was permanently unreachable through those
// filters.
test("the crew form can write every column the crew list filters on", () => {
  const form = read("components/admin/CrewMemberForm.tsx");
  for (const field of ["metroArea", "canonicalDepartment", "priorityTier"]) {
    assert.match(
      form,
      new RegExp(`${field}:`),
      `CrewMemberForm must submit ${field}; the crew list filters on it`,
    );
  }
  assert.match(form, /CREW_METROS/);
  assert.match(form, /CREW_CANONICAL_DEPARTMENTS/);
  assert.match(form, /CREW_PRIORITY_TIERS/);
});

test("the crew write schema and routes accept the directory-filter columns", () => {
  const schema = read("lib/validations.ts");
  assert.match(schema, /metroArea: z\.string\(\)/);
  assert.match(schema, /canonicalDepartment: z\.string\(\)/);
  assert.match(schema, /priorityTier: z\.enum\(\["A", "B", "C", "D"\]\)/);

  const post = read("app/api/people/crew/route.ts");
  assert.match(post, /metroArea: body\.metroArea/);
  assert.match(post, /canonicalDepartment: body\.canonicalDepartment/);
  assert.match(post, /priorityTier: body\.priorityTier/);

  const patch = read("app/api/people/crew/[id]/route.ts");
  assert.match(patch, /data\.metroArea = body\.metroArea/);
  assert.match(patch, /data\.canonicalDepartment = body\.canonicalDepartment/);
  assert.match(patch, /data\.priorityTier = body\.priorityTier/);
});

// Defect 3: both rate inputs were type="number" with min="0" and no step, so
// the browser default step=1 made any value with cents a stepMismatch. The
// form fired zero network requests and showed no error.
test("money inputs carry a cents-sized step", () => {
  assert.equal(MONEY_INPUT_PROPS.step, "0.01");
  assert.equal(MONEY_INPUT_PROPS.type, "number");
});

test("the crew rate inputs go through MONEY_INPUT_PROPS, not a bare number input", () => {
  const form = read("components/admin/CrewMemberForm.tsx");
  for (const id of ["crew-dayrate", "crew-kitfee"]) {
    const block = form.slice(form.indexOf(`id="${id}"`), form.indexOf(`id="${id}"`) + 220);
    assert.match(
      block,
      /\{\.\.\.MONEY_INPUT_PROPS\}/,
      `${id} must spread MONEY_INPUT_PROPS or a decimal rate cannot be submitted`,
    );
    assert.doesNotMatch(block, /type="number"/);
  }
  assert.match(form, /parseMoney\(dayRate\)/);
  assert.match(form, /parseMoney\(kitFee\)/);
  assert.doesNotMatch(form, /Number\(dayRate\)/);
});

test("a blocked submit tells the producer why instead of doing nothing", () => {
  const form = read("components/admin/CrewMemberForm.tsx");
  assert.match(form, /onInvalid=/);
  assert.match(form, /validationMessage/);
});

// Money seam: quantize to cents FIRST, then multiply. Client and server must
// round in the same order or 1234.56 does not land as 123456.
test("a rate with cents survives the client parse and the cents conversion", () => {
  assert.equal(parseMoney("1234.56"), 1234.56);
  assert.equal(parseMoneyToCents("1234.56"), 123456);
  assert.equal(parseMoney("78.90"), 78.9);
  assert.equal(parseMoneyToCents("78.90"), 7890);
  assert.equal(parseMoney(""), null);
  assert.equal(parseMoney("free"), null);
  // Float drift: 18.749999... must not creep through a later multiply.
  assert.equal(parseMoneyToCents(0.1 + 0.2), 30);
});
