/**
 * Two money defects a producer hits with real money, and the guard that stops
 * the next one shipping.
 *
 * 1. THE OVERAGE FORM'S SUBMIT BUTTON WAS DEAD FOR ANY AMOUNT WITH CENTS.
 *    `components/admin/OverageRequestForm.tsx` shipped `min={1} step={1}` on
 *    the amount field. An `<input type="number">` measures `stepMismatch`
 *    against a step base, which is the `min` content attribute when present.
 *    With min=1 and step=1 the base is fixed at 1, so 1250.75 fails constraint
 *    validation, the form never submits, and the browser renders no message at
 *    all. The producer clicks and nothing happens. `parseInt(amount, 10)`
 *    behind it would have truncated the cents anyway.
 *
 *    Measured in headless Chromium against the real component on origin/main
 *    and on this branch, same harness, same keystrokes ("1250.75"):
 *      before  step "1"    min "1"    checkValidity false  stepMismatch true
 *              POST body: none. No error text. Nothing happened.
 *      after   step "0.01" min "0.01" checkValidity true   stepMismatch false
 *              POST body: {"projectId":"proj-1","amount":1250.75,...}
 *    The route turns that into Math.round(1250.75 * 100) = 125075 cents, which
 *    the round-trip test below proves against a real database.
 *
 *    Both attributes have to change together. `step="0.01"` alone on a field
 *    with no `min` turns a dead button into silent truncation, which is worse.
 *
 * 2. PAYROLL PRINTED "CREW PAY IS ON TRACK" OVER A LIST OF UNPAID CREW.
 *    The headline keyed on `overdueCrew`. Crew invoices carry no due date, so
 *    `daysPastDue` is always 0 and `overdueCrew` is permanently empty. It now
 *    keys on unpaid crew. And `computeAP` dropped any crew row whose amount it
 *    could not read (`if (cents <= 0) continue`), so money left the total in
 *    silence; an unreadable amount now ships with `amountResolved: false` and
 *    is raised as a danger item. Donor: GLM Admin 480206e5, 649f1551.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";
import {
  MONEY_INPUT_PROPS,
  parseMoney,
  parseMoneyToCents,
} from "../../lib/money-input";
import { scanMoneyInputs, scanSource } from "../../lib/money-input-scan";
import { resolveCrewInvoiceCents } from "../../lib/crew-invoice-amount";
import { formatDollars } from "../../lib/money";
import { deleteTenant } from "../../scripts/delete-tenant";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

/**
 * Source with comments removed. These assertions quote the defective shapes
 * they forbid, and the fixes explain themselves in comments, so a raw text
 * match would flag the explanation as the defect.
 */
const readCode = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

// ─────────────────────────────────────────────────────────────
// The browser rule the dead button came from
// ─────────────────────────────────────────────────────────────

/**
 * The HTML5 constraint-validation rule for `<input type="number">`, verbatim
 * in substance: the step base is `min` when present, otherwise the current
 * value; `stepMismatch` is true when (value - base) is not a whole multiple of
 * step. Encoding it here is what makes the assertions below about `min` and
 * `step` mean something rather than being taste.
 */
function stepMismatch(
  value: number,
  min: number | null,
  step: number,
): boolean {
  const base = min ?? value;
  const offset = (value - base) / step;
  return Math.abs(offset - Math.round(offset)) > 1e-9;
}

describe("the attribute pair that killed the overage submit button", () => {
  test("min=1 step=1 makes any amount with cents fail validation", () => {
    assert.equal(
      stepMismatch(1250.75, 1, 1),
      true,
      "the shipped props reject $1,250.75",
    );
    assert.equal(
      stepMismatch(1250, 1, 1),
      false,
      "whole dollars were the only amounts that worked",
    );
  });

  test("the shared props accept cents", () => {
    const step = Number(MONEY_INPUT_PROPS.step);
    assert.equal(step, 0.01);
    assert.equal(stepMismatch(1250.75, 0.01, step), false);
    assert.equal(stepMismatch(0.01, 0.01, step), false);
  });

  test("step alone is not the fix: no min means no validation and silent truncation", () => {
    // With no min the base follows the value, so nothing is ever rejected.
    assert.equal(stepMismatch(1250.75, null, 1), false);
    // Which is exactly why the parser matters too.
    assert.equal(parseInt("1250.75", 10), 1250);
    assert.equal(parseMoney("1250.75"), 1250.75);
    assert.equal(parseMoneyToCents("1250.75"), 125075);
  });

  test("the overage amount field carries both halves", () => {
    const source = readCode("components/admin/OverageRequestForm.tsx");
    assert.match(
      source,
      /id="overage-request-form-amount"\s*\n\s*\{\.\.\.MONEY_INPUT_PROPS\}\s*\n\s*min=\{0\.01\}/,
      "the amount input must spread MONEY_INPUT_PROPS and set a cents-sized min",
    );
    assert.doesNotMatch(
      source,
      /step=\{1\}|step="1"/,
      "an integer step here is the dead button",
    );
    assert.doesNotMatch(
      source,
      /parseInt\(/,
      "parseInt on a money field drops the cents",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The surfaces that were truncating or dead
// ─────────────────────────────────────────────────────────────

describe("no money surface parses a dollar field with an integer parser", () => {
  const MONEY_FORMS = [
    "components/admin/OverageRequestForm.tsx",
    "components/admin/FundingStatusPanel.tsx",
    "components/admin/FundingMilestoneList.tsx",
    "components/admin/PermitForm.tsx",
    "components/admin/ActualizationTable.tsx",
    "components/admin/GearInventoryAdmin.tsx",
    "app/app/production/projects/new/NewProjectForm.tsx",
    "app/app/production/projects/[id]/tabs/CrewTab.tsx",
    "app/app/production/projects/[id]/tabs/EquipmentTab.tsx",
    "app/app/production/projects/[id]/tabs/LocationsTab.tsx",
  ];

  for (const file of MONEY_FORMS) {
    test(`${file} sends dollars-with-cents`, () => {
      const source = readCode(file);
      assert.match(
        source,
        /@\/lib\/money-input/,
        "must use the shared money-input contract",
      );
      // parseInt is still legitimate for counts and percentages, so flag it
      // only on a money-named state variable, never on a raw event value.
      const badParse =
        /parseInt\(\s*(?!e\.target|event\.target)[A-Za-z.]*(amount|rate|fee|price|cost|budget|deposit|subtotal)/i;
      assert.doesNotMatch(
        source,
        badParse,
        "an integer parser on a money field drops the cents",
      );
    });
  }

  test("the permit fee is collected in dollars, not cents", () => {
    const source = readCode("components/admin/PermitForm.tsx");
    assert.match(
      source,
      /Fee \(\$\)/,
      "the label must say dollars, which is what a producer types",
    );
    assert.match(
      source,
      /parseMoneyToCents\(fee\)/,
      "the dollars-to-cents conversion happens once, here",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The guard that generalizes
// ─────────────────────────────────────────────────────────────

describe("no new money input can ship without the shared props", () => {
  // A number input the scanner reads as money but that genuinely is not one
  // carries its reason inside its own opening tag:
  //
  //     <input
  //       /* not-money-input: a percentage, step 0.1 */
  //       type="number"
  //
  // Writing that is a deliberate, reviewable act, same as the line-pinned
  // ledger it replaces, and it survives an edit anywhere above it. A new money
  // input just fails this test until it takes MONEY_INPUT_PROPS.

  test("every money-shaped number input carries MONEY_INPUT_PROPS", () => {
    const unexplained = scanMoneyInputs(REPO_ROOT).filter(
      (f) => f.exemption === null,
    );
    assert.deepEqual(
      unexplained.map((f) => `${f.file}:${f.line} ${f.snippet}`),
      [],
      "spread {...MONEY_INPUT_PROPS} onto these inputs, or mark each one `/* not-money-input: <reason> */` inside its opening tag",
    );
  });

  test("the scanner actually catches a broken input", () => {
    // A guard that cannot fail is not a guard. The dead-button shape lives in
    // the fixture below; the scanner must see it.
    const fixture = `
      <label>Day Rate ($)</label>
      <input
        type="number"
        min={1}
        step={1}
        value={dayRate}
      />`;
    assert.ok(
      /type="number"/.test(fixture) && !/MONEY_INPUT_PROPS/.test(fixture),
    );
    // And the money-word / not-money split is the part that could rot.
    assert.ok(
      /(rate|fee|amount)/i.test(fixture),
      "a Day Rate field reads as money",
    );

    // Run it through the real scanner, which is the part that has to hold.
    const flagged = scanSource("Fixture.tsx", fixture);
    assert.equal(flagged.length, 1, "the dead-button shape must be found");
    assert.equal(flagged[0].exemption, null, "with nothing excusing it");

    const withProps = fixture.replace(
      'type="number"',
      'type="number"\n        {...MONEY_INPUT_PROPS}',
    );
    assert.deepEqual(
      scanSource("Fixture.tsx", withProps),
      [],
      "the shared props clear it",
    );

    const blank = fixture.replace(
      'type="number"',
      '/* not-money-input: */\n        type="number"',
    );
    assert.equal(
      scanSource("Fixture.tsx", blank)[0].exemption,
      null,
      "a marker with no reason after the colon excuses nothing",
    );
  });

  test("a marker excuses the input it sits in, and nothing else", () => {
    // Both halves of what the line-pinned ledger could not promise. The reason
    // says "count" and "days", which are the words that would have made the
    // scanner skip these inputs outright had it read markers as code; and the
    // second input sits inside the first one's context window, close enough
    // that a loosely-scoped marker would silence it.
    const pair = `
      <label>Day Rate ($)</label>
      <input /* not-money-input: a count of shoot days */ type="number" value={dayRate} />
      <label>Kit Fee ($)</label>
      <input type="number" value={kitFee} />`;
    assert.deepEqual(
      scanSource("Fixture.tsx", pair).map((f) => f.exemption),
      ["a count of shoot days", null],
      "the marked input is excused with its reason; its neighbour is still flagged",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// Money renders with both cents digits
// ─────────────────────────────────────────────────────────────

describe("a dollar amount never renders a trailing zero away", () => {
  test("formatDollars keeps the cents", () => {
    assert.equal(formatDollars(1247.5), "$1,247.50");
    assert.equal(
      (1247.5).toLocaleString(),
      "1,247.5",
      "the shape this replaces",
    );
    assert.equal(formatDollars(0), "$0.00");
  });

  test("the surfaces a producer can now type cents into use it", () => {
    for (const file of [
      "app/app/estimates/catalog/CatalogManager.tsx",
      "app/app/production/projects/[id]/tabs/CrewTab.tsx",
      "app/app/production/projects/[id]/tabs/EquipmentTab.tsx",
      "components/admin/FundingMilestoneList.tsx",
    ]) {
      const source = readCode(file);
      assert.match(
        source,
        /formatDollars/,
        `${file} must format dollars with both cents digits`,
      );
      assert.doesNotMatch(
        source,
        /\$\$\{[A-Za-z][A-Za-z0-9_.!()\[\] -]*\.toLocaleString\(\)\}/,
        `${file} still pastes a raw toLocaleString() behind a dollar sign`,
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────
// Payroll tells the truth about unpaid crew
// ─────────────────────────────────────────────────────────────

describe("an unreadable crew amount surfaces instead of vanishing", () => {
  test("a known key resolves, and says which one", () => {
    assert.deepEqual(resolveCrewInvoiceCents({ totalPayment: 5850 }), {
      cents: 585_000,
      resolved: true,
      sourceKey: "totalPayment",
    });
    assert.deepEqual(resolveCrewInvoiceCents({ totalCents: 150_000 }), {
      cents: 150_000,
      resolved: true,
      sourceKey: "totalCents",
    });
    assert.equal(
      resolveCrewInvoiceCents({ totalPayment: "1,500.50" }).cents,
      150_050,
    );
    assert.equal(
      resolveCrewInvoiceCents({ daysWorked: 2, dayRate: 750.25, kitFee: 50 })
        .cents,
      160_050,
      "the component cascade still adds up, to the cent",
    );
  });

  test("a shape nobody knows is unresolved, not zero", () => {
    // This is the exact failure mode: a template field rename. The amount is
    // there, under a key no reader knows.
    const renamed = { grandTotalPayment: 5850 };
    const result = resolveCrewInvoiceCents(renamed);
    assert.equal(result.resolved, false);
    assert.equal(result.sourceKey, null);
    assert.equal(result.cents, 0);
    assert.deepEqual(resolveCrewInvoiceCents(null), {
      cents: 0,
      resolved: false,
      sourceKey: null,
    });
  });

  test("a genuine zero is still a zero", () => {
    const result = resolveCrewInvoiceCents({ totalPayment: 0 });
    assert.equal(
      result.resolved,
      true,
      "we understand this one; it is simply zero",
    );
    assert.equal(result.cents, 0);
  });

  test("computeAP no longer drops a row it cannot price", () => {
    const source = readCode("lib/ap-aging.ts");
    assert.match(
      source,
      /if \(amount\.resolved && amount\.cents <= 0\) continue;/,
      "only a row we understand and that is genuinely zero may be skipped",
    );
    assert.doesNotMatch(
      source,
      /if \(cents <= 0\) continue;/,
      "the old unconditional drop",
    );
    assert.match(source, /amountResolved/, "APRow must carry the flag");
    assert.match(source, /unreadableAmountCount/, "APReport must count them");
  });
});

describe("the payroll headline agrees with the rows beneath it", () => {
  const source = readCode("app/app/financials/payroll/page.tsx");

  // The headline moved out of this page and into payrollStatusHeadline, which
  // also decides when there is no history to make a claim about at all. The
  // guard follows it: both halves of the original bug are still pinned, and
  // both ends of the call now have to agree.
  test("the headline keys on unpaid crew, not overdue crew", () => {
    assert.match(
      source,
      /unpaidCrewInvoices:\s*crewRows\.length/,
      'crew invoices carry no due date, so "overdue" is always empty and the headline was always "on track"',
    );
    assert.doesNotMatch(
      source,
      /unpaidCrewInvoices:\s*overdueCrew\.length/,
      "the headline must not key on a condition that can never be true",
    );
  });

  test("the headline function itself keys on unpaid crew", () => {
    const headline = readCode("lib/admin-empty-state.ts");
    assert.match(
      headline,
      /input\.unpaidCrewInvoices > 0 \|\| input\.closeoutsReadyToIssue > 0\s*\)?\s*\{?\s*\n?\s*return "Crew payments need attention"/,
      "the attention branch must key on unpaid crew and ready closeouts",
    );
  });

  test("an unreadable amount is raised, and never rendered as $0.00", () => {
    assert.match(
      source,
      /unreadableCrew/,
      "the page must surface unreadable amounts",
    );
    assert.match(source, /"Amount unreadable"/);
    const procurement = readCode("app/app/financials/procurement/page.tsx");
    assert.match(
      procurement,
      /row\.amountResolved\s*\?\s*formatCents\(row\.amountCents\)\s*:\s*"Amount unreadable"/,
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The money survives the round trip to the database
// ─────────────────────────────────────────────────────────────

describe("an overage entered with cents is stored to the cent", () => {
  let db: EphemeralDb | null = null;

  before(async () => {
    db = await startDatabase();
    if (db) {
      process.env.POSTGRES_PRISMA_URL = db.url;
      process.env.POSTGRES_URL_NON_POOLING = db.url;
    }
  });

  after(async () => {
    await db?.stop();
  });

  test("$1,250.75 lands as 125075 integer cents", async (t) => {
    if (!db) {
      t.skip("no database available; set TEST_DATABASE_URL");
      return;
    }
    const [{ prismaUnsafe }, { withTenant }] = await Promise.all([
      import("../../lib/prisma"),
      import("../../lib/tenant-context"),
    ]);

    // The value the browser sends, measured from the real component in
    // headless Chromium (see the header). The route's own conversion is the
    // next line; assert the route still contains it so this cannot drift.
    const bodyAmount = parseMoney("1250.75");
    assert.equal(bodyAmount, 1250.75);
    const routeSource = read("app/api/finance/overage-requests/route.ts");
    assert.match(routeSource, /Math\.round\(Number\(body\.amount\) \* 100\)/);
    const amountCents = Math.round(Number(bodyAmount) * 100);
    assert.equal(amountCents, 125_075);

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `overage-cents-${Date.now()}`, name: "Overage Cents Co" },
    });
    const tenantId = tenant.id;

    const stored = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar" },
      });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Overage Job" },
      });
      const user = await prismaUnsafe.authUser.findFirst({ where: {} });
      const row = await prisma.overageRequest.create({
        data: {
          tenantId,
          projectId: project.id,
          amountCents,
          label: "Extra grip day",
          description: "Second grip truck held over",
          openedByUserId: user?.id ?? null,
        },
        select: { amountCents: true },
      });
      return row;
    });

    assert.equal(
      stored.amountCents,
      125_075,
      "the cents must survive the write",
    );
    // And the route's read shape hands them back as dollars, unrounded.
    assert.equal(stored.amountCents / 100, 1250.75);
    assert.equal(formatDollars(stored.amountCents / 100), "$1,250.75");

    await deleteTenant(tenantId);
  });

  test("a crew invoice whose amount cannot be read stays in the report", async (t) => {
    if (!db) {
      t.skip("no database available; set TEST_DATABASE_URL");
      return;
    }
    const [{ prismaUnsafe }, { withTenant }, { computeAP }] = await Promise.all(
      [
        import("../../lib/prisma"),
        import("../../lib/tenant-context"),
        import("../../lib/ap-aging"),
      ],
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: {
        slug: `unreadable-crew-${Date.now()}`,
        name: "Unreadable Crew Co",
      },
    });
    const tenantId = tenant.id;

    await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar" },
      });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Live Brand Film" },
      });
      const template = await prisma.documentTemplate.create({
        data: {
          tenantId,
          name: "Crew Invoice",
          slug: `crew-invoice-${Date.now()}`,
          category: "CREW",
          description: "Crew invoice",
          fieldSchema: {},
        },
      });
      const crewMember = await prisma.crewMember.create({
        data: { tenantId, name: "Alex Mondini", role: "Gaffer" },
      });
      // Readable: dollars-with-cents under the template's own key.
      const readable = await prisma.document.create({
        data: {
          tenantId,
          templateId: template.id,
          projectId: project.id,
          status: "COMPLETED",
          formData: { totalPayment: 1500.5 },
        },
      });
      await prisma.crewInvoice.create({
        data: {
          tenantId,
          documentId: readable.id,
          crewMemberId: crewMember.id,
          status: "SENT",
        },
      });
      // Unreadable: the same money under a key nobody knows, which is what a
      // template field rename produces. This row used to disappear.
      const renamed = await prisma.document.create({
        data: {
          tenantId,
          templateId: template.id,
          projectId: project.id,
          status: "COMPLETED",
          formData: { grandTotalPayment: 5850 },
        },
      });
      await prisma.crewInvoice.create({
        data: {
          tenantId,
          documentId: renamed.id,
          crewMemberId: crewMember.id,
          status: "SENT",
        },
      });
    });

    const ap = await withTenant({ tenantId }, () => computeAP());
    const crew = ap.rows.filter((row) => row.kind === "crew");
    assert.equal(
      crew.length,
      2,
      "both crew invoices must reach the report, readable or not",
    );
    assert.equal(ap.unreadableAmountCount, 1);
    const [unreadable] = crew.filter((row) => !row.amountResolved);
    assert.ok(
      unreadable,
      "the renamed-key invoice must ship with amountResolved false",
    );
    assert.equal(unreadable.amountCents, 0);
    assert.equal(
      ap.totalUnpaidCrew,
      150_050,
      "the readable invoice keeps its cents",
    );

    await deleteTenant(tenantId);
  });
});
