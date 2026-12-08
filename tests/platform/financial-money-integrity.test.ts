/**
 * Three money defects that all reported the opposite of the truth.
 *
 * 1. EXAMPLE-PROJECT MONEY WAS COUNTED AS REAL MONEY. Every tenant ships with
 *    a seeded walkthrough project carrying a $162,000 contracted base and an
 *    $81,000 client invoice. lib/backlog-ar.ts stated the exclusion rule but
 *    applied it as a literal `name.startsWith("[EXAMPLE]")` test. The seeded
 *    project is titled "Northstar Launch Film: Guided Example", so the guard
 *    never fired and fixture money was reported as backlog. The exclusion now
 *    keys on the seeder's own stable project id (lib/example-project.ts),
 *    which cannot drift when someone retitles the fixture, plus the explicit
 *    `Project.isExample` column that replaced the bracketed-title rule.
 *    Donor: GLM Admin feeb1fd3.
 *
 * 2. PAYROLL REPORTED ZERO OWED WHILE CREW INVOICES WERE UNPAID. computeAP()
 *    read the crew amount out of Document.formData with a local four-key
 *    cascade (totalCents / amountCents / total / amount) that missed
 *    `totalPayment`, the crew-invoice template's own Total Payment field and
 *    the key every live crew invoice actually uses. The miss fell through to
 *    `cents <= 0` and dropped the row from the report entirely, so
 *    totalUnpaidCrew was permanently 0. lib/crew-invoice-amount.ts already
 *    knew the real shape; the surface now shares it. Donor: GLM Admin 480206e5.
 *
 * 3. TWO OPPORTUNITY PATHS, TWO MONEY BEHAVIOURS. /app/pipeline/new ran
 *    parseInt on the dollar field, so 1234.56 stored valueLowCents=123400 and
 *    the cents vanished. Client detail -> Add Opportunity stored 123456. Same
 *    concept, two answers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  EXAMPLE_PROJECT_ID,
  EXAMPLE_PROJECT_TITLE,
  isSyntheticMoneyProject,
} from "../../lib/example-project";
import { dollarsToCents } from "../../lib/money";
import { parseMoney, parseMoneyToCents } from "../../lib/money-input";
import { crewInvoiceAmountCents } from "../../lib/crew-invoice-amount";
import { deleteTenant } from "../../scripts/delete-tenant";

const REPO_ROOT = process.cwd();

// ─────────────────────────────────────────────────────────────
// Defect 3 · one money behaviour for both opportunity paths
// ─────────────────────────────────────────────────────────────

describe("opportunity money survives both creation paths", () => {
  test("the pipeline form no longer truncates cents with parseInt", () => {
    const source = readFileSync(
      path.join(REPO_ROOT, "components/admin/OpportunityForm.tsx"),
      "utf8",
    );
    // The exact defect: parseInt("1234.56") === 1234.
    assert.ok(
      !/parseInt\(\s*estimatedValue/.test(source),
      "OpportunityForm still parses a money field with parseInt, which drops the cents",
    );
    assert.match(
      source,
      /parseMoney\(estimatedValueLow\)/,
      "OpportunityForm must parse money through lib/money-input",
    );
    assert.match(
      source,
      /MONEY_INPUT_PROPS/,
      'the money inputs need step="0.01" or the browser rejects the decimal the parser now accepts',
    );
  });

  test("both paths turn 1234.56 into exactly 123456 cents", () => {
    // Pipeline form path: client parses to dollars, the API converts once.
    const formDollars = parseMoney("1234.56");
    assert.equal(formDollars, 1234.56);
    assert.equal(dollarsToCents(formDollars!), 123456);
    assert.equal(dollarsToCents(parseMoney("2345.67")!), 234567);

    // Client-detail path: the server action parses straight to cents.
    assert.equal(parseMoneyToCents("1234.56"), 123456);
    assert.equal(parseMoneyToCents("2345.67"), 234567);

    // The two paths must agree, which is the whole point.
    assert.equal(
      dollarsToCents(parseMoney("1234.56")!),
      parseMoneyToCents("1234.56"),
    );

    // parseInt was the defect; prove the old behaviour is genuinely different.
    assert.notEqual(dollarsToCents(parseInt("1234.56")), 123456);
  });
});

// ─────────────────────────────────────────────────────────────
// Defect 2 · the crew amount reader
// ─────────────────────────────────────────────────────────────

describe("crew invoice amounts read the field crew invoices actually use", () => {
  test("totalPayment is the amount, in cents", () => {
    assert.equal(crewInvoiceAmountCents({ totalPayment: 5850 }), 585000);
    // The pre-fix four-key cascade saw none of these keys and returned 0.
    assert.equal(crewInvoiceAmountCents({ totalPayment: "1,500.00" }), 150000);
  });
});

// ─────────────────────────────────────────────────────────────
// Defect 1 + 2 · against a real database, through the real reporters
// ─────────────────────────────────────────────────────────────

/**
 * Nothing in this suite is concurrent. What needs a real Postgres server is
 * the cleanup. deleteTenant() clears a workspace in passes and relies on a
 * delete blocked by a Restrict edge throwing, to be retried once its children
 * are gone. The ClientInvoice below blocks Project on the first pass, and a
 * Prisma connection to the local pglite fallback does not survive ANY database
 * error (the plain `pg` driver does, on the same socket). Every later delete
 * then failed with "Server has closed the connection", which is also the stale
 * Prisma client symptom, so an expected local failure could not be told from a
 * broken checkout. It fails rather than skips for the reason the root
 * CLAUDE.md gives.
 */
function realPostgresUrl(): string {
  const url = process.env.TEST_CONCURRENCY_DATABASE_URL?.trim();
  assert.ok(
    url && !/connection_limit=1\b/.test(url),
    "financial money integrity requires TEST_CONCURRENCY_DATABASE_URL to name a real Postgres server: its deleteTenant cleanup cannot run on the local pglite fallback; this gate does not skip",
  );
  return url;
}

describe("financial reports tell the truth about owed and booked money", () => {
  test("example-project money is excluded and unpaid crew is counted", async () => {
    // Asserted here, not in a before() hook. A hook that throws inside a
    // describe fails the suite and only CANCELS this test, so the run reports
    // "fail 0, cancelled 1" and the message never reaches the test itself.
    const url = realPostgresUrl();
    // Prisma resolves its datasource from these, not DATABASE_URL. Setting
    // the wrong one silently points the suite at the developer's own
    // database (tests/platform/client-options-transaction.integration.test.ts).
    process.env.POSTGRES_PRISMA_URL = url;
    process.env.POSTGRES_URL_NON_POOLING = url;

    const [
      { prismaUnsafe },
      { withTenant },
      { computeAP },
      { computeBacklogAndAR },
    ] = await Promise.all([
      import("../../lib/prisma"),
      import("../../lib/tenant-context"),
      import("../../lib/ap-aging"),
      import("../../lib/backlog-ar"),
    ]);

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `money-guard-${Date.now()}`, name: "Money Guard Co" },
    });
    const tenantId = tenant.id;

    await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar Home Energy" },
      });

      // The seeded walkthrough fixture, with its real id and real title.
      const example = await prisma.project.create({
        data: {
          tenantId,
          id: EXAMPLE_PROJECT_ID,
          clientId: client.id,
          name: EXAMPLE_PROJECT_TITLE,
        },
      });
      await prisma.projectBudget.create({
        data: {
          tenantId,
          projectId: example.id,
          contractedBaseCents: 16_200_000,
        },
      });

      // A live job, so the reports are not trivially empty.
      const live = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Live Brand Film" },
      });
      await prisma.projectBudget.create({
        data: {
          tenantId,
          projectId: live.id,
          contractedBaseCents: 5_000_000,
        },
      });
      await prisma.tenantConfig.create({
        data: {
          tenantId,
          companyName: "Money Guard Co",
          homeMarket: "Dallas, TX",
          ianaTimezone: "America/Chicago",
          documentNumberPrefix: "MG",
        },
      });
      const contact = await prisma.contact.create({
        data: {
          tenantId,
          clientId: client.id,
          name: "Avery Cole",
          company: "Northstar Home Energy",
        },
      });
      const invoice = await prisma.clientInvoice.create({
        data: {
          tenantId,
          projectId: live.id,
          contactId: contact.id,
          number: "MG-INV-000001",
          status: "overdue",
          subtotalCents: 2_000_000,
          taxCents: 165_000,
          totalCents: 2_165_000,
          issuedAt: new Date("2026-07-01T17:00:00.000Z"),
          dueAt: new Date("2026-07-15T17:00:00.000Z"),
        },
      });
      await prisma.clientInvoicePayment.create({
        data: {
          tenantId,
          invoiceId: invoice.id,
          kind: "RECEIPT",
          amountCents: 500_000,
          receivedAt: new Date("2026-07-10T17:00:00.000Z"),
          method: "OTHER",
          reference: "bank-001",
          idempotencyKey: "financial-money-integrity-receipt",
          payloadHash: "financial-money-integrity-payload",
        },
      });

      // An unpaid crew invoice storing its amount the way live ones do.
      const template = await prisma.documentTemplate.create({
        data: {
          tenantId,
          name: "Crew Invoice",
          slug: "crew-invoice",
          category: "CREW",
          description: "Crew invoice",
          fieldSchema: {},
        },
      });
      const crewMember = await prisma.crewMember.create({
        data: { tenantId, name: "Alex Mondini", role: "Gaffer" },
      });
      const doc = await prisma.document.create({
        data: {
          tenantId,
          templateId: template.id,
          projectId: live.id,
          status: "COMPLETED",
          formData: { totalPayment: 1500 },
        },
      });
      await prisma.crewInvoice.create({
        data: {
          tenantId,
          documentId: doc.id,
          crewMemberId: crewMember.id,
          status: "SENT",
        },
      });

      // The same amount, but on the example fixture: training data, not payable.
      const exampleDoc = await prisma.document.create({
        data: {
          tenantId,
          templateId: template.id,
          projectId: example.id,
          status: "COMPLETED",
          formData: { totalPayment: 5850 },
        },
      });
      await prisma.crewInvoice.create({
        data: {
          tenantId,
          documentId: exampleDoc.id,
          crewMemberId: crewMember.id,
          status: "SENT",
        },
      });
    });

    const ap = await withTenant({ tenantId }, () => computeAP());

    // Defect 2: the row used to vanish entirely and totalUnpaidCrew read 0.
    assert.equal(
      ap.totalUnpaidCrew,
      150_000,
      "payroll must count the $1,500.00 crew invoice that stores its amount as totalPayment",
    );
    const crewRows = ap.rows.filter((row) => row.kind === "crew");
    assert.equal(
      crewRows.length,
      1,
      "only the live job's crew invoice is owed",
    );
    assert.equal(crewRows[0].projectTitle, "Live Brand Film");

    // Defect 1: the fixture's $5,850.00 is not money anyone owes.
    assert.ok(
      !ap.rows.some((row) => row.projectTitle === EXAMPLE_PROJECT_TITLE),
      "example-project crew invoices must never appear as payables",
    );

    const report = await withTenant({ tenantId }, () => computeBacklogAndAR());
    assert.deepEqual(
      report.backlogRows.map((row) => row.title),
      ["Live Brand Film"],
      "the seeded example project must not be reported as backlog",
    );
    assert.equal(
      report.totalBacklogCents,
      3_000_000,
      "remaining-to-bill must subtract the pre-tax invoice subtotal",
    );
    assert.equal(report.backlogRows[0].paidCents, 500_000);
    assert.equal(report.arRows.length, 1);
    assert.equal(report.arRows[0].invoiceTotalCents, 2_165_000);
    assert.equal(report.arRows[0].receivedCents, 500_000);
    assert.equal(
      report.arRows[0].balanceCents,
      1_665_000,
      "AR must use the tax-inclusive total less active payment receipts",
    );
    assert.equal(report.totalARCents, 1_665_000);

    await deleteTenant(tenantId);
  });
});

// ─────────────────────────────────────────────────────────────
// The marker itself
// ─────────────────────────────────────────────────────────────

describe("the example-project exclusion keys on a marker that cannot drift", () => {
  test("matches the seeded fixture by id, whatever it is titled", () => {
    assert.ok(
      isSyntheticMoneyProject({ id: EXAMPLE_PROJECT_ID }),
      "the seeded walkthrough project is a fixture regardless of its title",
    );
    // Retitling is the drift the id half exists to survive. The title is no
    // longer even an input, so this is now true by construction; it is asserted
    // anyway because the id half is the backstop if the column is ever cleared.
    assert.ok(
      isSyntheticMoneyProject({ id: EXAMPLE_PROJECT_ID, isExample: false }),
      "renaming or unflagging the seeded fixture must not turn it into live money",
    );
    assert.ok(EXAMPLE_PROJECT_TITLE.length > 0);
  });

  test("a fixture is a fixture because the column says so, not the name", () => {
    // The column is the whole rule now. Migration 20260819000000 set it on the
    // rows the old bracketed-name regex used to match, so the audit fixtures
    // below are still excluded: they just carry the answer instead of
    // advertising it in their title.
    assert.ok(isSyntheticMoneyProject({ id: "p1", isExample: true }));
    assert.ok(isSyntheticMoneyProject({ id: "p2", isExample: true }));
    assert.ok(!isSyntheticMoneyProject({ id: "p3" }));
    assert.ok(
      !isSyntheticMoneyProject({ id: "p4", isExample: false }),
      "a real job is real money",
    );
  });

  test("no money surface is left matching on ANY title rule", () => {
    // The original defect was `name.startsWith("[EXAMPLE]")`. Its replacement
    // was a widened bracketed-prefix regex, which had the same shape of bug
    // pointed the other way (see lib/example-project.ts). Both are banned.
    for (const file of [
      "lib/backlog-ar.ts",
      "lib/ap-aging.ts",
      "lib/example-project.ts",
    ]) {
      const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
      const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
      assert.ok(
        !code.includes('startsWith("[EXAMPLE]")') &&
          !code.includes('startsWith: "[EXAMPLE]"'),
        `${file} still excludes fixtures by literal title prefix, which the seed data does not match`,
      );
      assert.doesNotMatch(
        code,
        /\[\[?A-Z0-9/,
        `${file} still classifies money by a bracketed project NAME; a producer's "[HOLD] Acme Spot" is real work`,
      );
    }
  });
});
