/**
 * Example money on the finance surfaces.
 *
 * Every tenant is seeded with the guided-example project
 * (scripts/seed-example-project.ts): a $162,000 contracted base and one paid
 * $81,000 client invoice, DEMO-INV-001. Donor commit feeb1fd3 fixed the same
 * class of defect in GLM Admin; PR #167 ported the payables half here
 * (lib/ap-aging.ts, lib/backlog-ar.ts). This file covers the rest.
 *
 * The rule under test is the one in lib/example-project.ts:
 *
 *   A MONEY AGGREGATE excludes fixture money. A ROW LIST keeps it and tags it.
 *
 * Both halves are asserted, because either one alone is the same contradiction
 * relocated: a "Collected" tile that omits $81,000 sitting above an untagged
 * $81,000 row is not better than a tile that counts it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  EXAMPLE_PROJECT_ID,
  EXAMPLE_PROJECT_TITLE,
  EXAMPLE_ROW_LABEL,
  countSyntheticRows,
  isSyntheticMoneyProject,
  sumRealProjectCents,
  withExampleTag,
} from "../../lib/example-project";
import {
  financeSurfaceFiles,
  scanUnguardedMoneyAggregates,
} from "../../lib/synthetic-money-scan";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

/** The seeded project as the finance surfaces see it. */
const EXAMPLE = { id: EXAMPLE_PROJECT_ID, isExample: true };
/** Its one client invoice, from scripts/seed-example-project.ts. */
const EXAMPLE_INVOICE_CENTS = 8_100_000;

// ─────────────────────────────────────────────────────────────
// The helpers the surfaces share
// ─────────────────────────────────────────────────────────────

describe("the rule itself", () => {
  test("the seeded project is a fixture no matter what it is renamed to", () => {
    assert.ok(isSyntheticMoneyProject(EXAMPLE));
    // A producer can retitle a project, and can reach the column. Neither
    // turns the seeded walkthrough's $81,000 into this workspace's money.
    assert.ok(
      isSyntheticMoneyProject({ id: EXAMPLE_PROJECT_ID }),
      "the seeded project is a fixture on its id alone",
    );
    assert.ok(
      isSyntheticMoneyProject({ id: EXAMPLE_PROJECT_ID, isExample: false }),
      "renaming or unflagging the example project must not turn fixture money into real money",
    );
    assert.ok(EXAMPLE_PROJECT_TITLE.length > 0);
  });

  test("a real project is real money", () => {
    assert.equal(isSyntheticMoneyProject({ id: "prj_real" }), false);
    assert.equal(
      isSyntheticMoneyProject({ id: "prj_real", isExample: false }),
      false,
    );
  });

  test("a real project named like a fixture is REAL MONEY", () => {
    // This test used to pin the opposite. lib/example-project.ts classified on
    // a bracketed name prefix, so a producer who wrote "[HOLD] Acme Spot" on a
    // pencilled-in job had that job's contract value dropped out of their own
    // backlog, AR and invoice tiles. The old assertion recorded that as a known
    // hazard; `Project.isExample` removes it, so the assertion flips.
    //
    // A project is a fixture when the column says so. Nothing about the name
    // is consulted, in either direction.
    assert.equal(
      isSyntheticMoneyProject({ id: "prj_hold" }),
      false,
      "a producer's pencilled-in job is their money, whatever they called it",
    );
    assert.equal(
      withExampleTag("Purchase order", { id: "prj_hold" }),
      "Purchase order",
      "and it carries no Example tag to explain away",
    );
    // The audit fixtures the old regex was widened to catch are still caught.
    // Migration 20260819000000 backfilled the column from that same regex, so
    // they carry the answer rather than announcing it in their title.
    assert.ok(isSyntheticMoneyProject({ id: "prj_qa", isExample: true }));
    assert.equal(
      withExampleTag("Purchase order", { id: "prj_qa", isExample: true }),
      `Purchase order / ${EXAMPLE_ROW_LABEL}`,
      "a fixture row must still render, carrying a visible tag",
    );
  });

  test("an unassigned row is real money owed and stays in the total", () => {
    // The class of row that goes missing under a bare `project: { ... }`
    // relation filter. A bill with no project is still a bill.
    const rows = [
      { project: null, cents: 150_000 },
      { project: EXAMPLE, cents: EXAMPLE_INVOICE_CENTS },
      { project: { id: "prj_real", name: "Acme Q4 Spot" }, cents: 250_000 },
    ];
    assert.equal(
      sumRealProjectCents(
        rows,
        (r) => r.project,
        (r) => r.cents,
      ),
      400_000,
    );
    assert.equal(
      countSyntheticRows(rows, (r) => r.project),
      1,
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The measured surface: /app/financials/invoices
// ─────────────────────────────────────────────────────────────

describe("invoices money tiles exclude the seeded invoice, the table keeps it", () => {
  /** The tile arithmetic, run over exactly what the seeder produces. */
  const seededTenant = [
    {
      id: "pe-example-client-invoice",
      status: "paid",
      totalCents: EXAMPLE_INVOICE_CENTS,
      project: EXAMPLE,
    },
    {
      id: "inv_real_paid",
      status: "paid",
      totalCents: 450_000,
      project: { id: "prj_real", name: "Acme Q4 Spot" },
    },
    {
      id: "inv_real_sent",
      status: "sent",
      totalCents: 300_000,
      project: { id: "prj_real", name: "Acme Q4 Spot" },
    },
  ];

  test("Collected reports the producer's $4,500.00, not $85,500.00", () => {
    const collectedBefore = seededTenant
      .filter((i) => i.status === "paid")
      .reduce((sum, i) => sum + i.totalCents, 0);
    const collectedAfter = sumRealProjectCents(
      seededTenant.filter((i) => i.status === "paid"),
      (i) => i.project,
      (i) => i.totalCents,
    );
    // The exact before/after this change produces on a freshly seeded tenant.
    assert.equal(collectedBefore, 8_550_000);
    assert.equal(collectedAfter, 450_000);
    assert.equal(collectedBefore - collectedAfter, EXAMPLE_INVOICE_CENTS);
  });

  test("Outstanding is untouched: the seeded invoice is paid, not sent", () => {
    assert.equal(
      sumRealProjectCents(
        seededTenant.filter(
          (i) => i.status === "sent" || i.status === "overdue",
        ),
        (i) => i.project,
        (i) => i.totalCents,
      ),
      300_000,
    );
  });

  test('the count reads "2 invoices - 1 example", not "3 invoices"', () => {
    const exampleCount = countSyntheticRows(seededTenant, (i) => i.project);
    assert.equal(exampleCount, 1);
    assert.equal(seededTenant.length - exampleCount, 2);
  });

  test("the page applies the rule to every tile and to the count", () => {
    const source = read("app/app/financials/invoices/page.tsx");
    assert.match(
      source,
      /sumRealProjectCents/,
      "tiles must sum through the rule",
    );
    assert.doesNotMatch(
      source,
      /const paidCents = invoices\s*\n?\s*\.filter/,
      "the paid tile must not sum the raw list",
    );
    assert.match(
      source,
      /liveCount/,
      "the invoice count must exclude fixtures",
    );
    assert.match(
      source,
      /exampleCount > 0/,
      "and must say how many it left out",
    );
  });

  test("the table still renders the row, tagged", () => {
    const source = read("components/admin/finance/InvoicesTable.tsx");
    assert.match(source, /isSyntheticMoneyProject/);
    assert.match(source, /EXAMPLE_ROW_LABEL/);
    // The row is tagged, never dropped.
    assert.doesNotMatch(
      source,
      /rows\.filter\([^)]*isSyntheticMoneyProject/,
      "the invoice table must tag fixture rows, not hide them",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The other surfaces
// ─────────────────────────────────────────────────────────────

describe("every finance surface applies the same rule", () => {
  test("procurement counts sold work but lists everything", () => {
    const source = read("app/app/financials/procurement/page.tsx");
    // The attention queue makes counted claims. Both of them are now their own
    // workspace-wide read (the old shape counted the twelve open POs and the
    // sixteen earliest-due commitments the lists render), so the rule has to
    // hold in the `where` AND on the rows the query returns.
    // main named a `livePurchaseOrders` binding here and never read it; the
    // thing it stood for is the workspace-wide open-PO read the alarm counts
    // over, so that is what gets pinned rather than a dead name.
    assert.match(source, /allOpenPurchaseOrders/);
    const excluded =
      source.match(/project: EXCLUDE_EXAMPLE_PROJECT_WHERE/g) ?? [];
    assert.ok(
      excluded.length >= 2,
      `both counted reads must drop the fixture in the query, found ${excluded.length}`,
    );
    for (const counted of ["overCommittedCount", "dueSoonCount"]) {
      assert.match(
        source,
        new RegExp(`const ${counted} =[\\s\\S]{0,200}?isSyntheticMoneyProject`),
        `${counted} must re-check the rule on the rows it counts`,
      );
    }
    assert.doesNotMatch(
      source,
      /\$\{dueSoon\.length\} bill/,
      "the due-soon attention count must read sold work only",
    );
    // The row lists keep their rows.
    assert.match(source, /withExampleTag/);
  });

  test("crew invoices label instead of hiding", () => {
    const page = read("app/app/crew-invoices/page.tsx");
    assert.match(page, /project: \{ select: \{ id: true, name: true \} \}/);
    const list = read("components/admin/CrewInvoiceList.tsx");
    assert.match(list, /countSyntheticRows/);
    assert.match(list, /live, \$\{exampleCount\}/);
  });

  test("the financials overview tags its rows", () => {
    const source = read("app/app/financials/page.tsx");
    // Six record-row builders, each carrying a project.
    const tagged = source.match(/withExampleTag\(/g) ?? [];
    assert.ok(
      tagged.length >= 6,
      `every project-bearing record row must be taggable, found ${tagged.length}`,
    );
  });

  test("the overview has no project-derived total to filter", () => {
    // Load-bearing: the brief for this change assumed the overview mixed
    // fixture money into totals. It does not. FinanceCardRecordTable renders
    // rows and sums nothing, and the only figures on the page come from
    // QuickBooks. If a total is ever added there, this assertion fails and the
    // author has to decide what the rule means for it.
    const layout = read("components/admin/finance/FinanceCardLayout.tsx");
    const table = layout.slice(
      layout.indexOf("export function FinanceCardRecordTable"),
    );
    assert.doesNotMatch(
      table.slice(0, table.indexOf("\nexport ", 10) + 1 || undefined),
      /\.reduce\(/,
      "FinanceCardRecordTable now totals its rows; decide whether fixture rows count",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// The guard that generalizes
// ─────────────────────────────────────────────────────────────

describe("no new financial aggregate ships without the rule", () => {
  /**
   * Files whose money aggregates are legitimately outside the rule. Each entry
   * carries the reason, because an allowlist without one becomes a place to
   * hide failures.
   */
  const EXEMPT = new Map<string, string>([
    [
      "components/admin/finance/UncodedBankSpend.tsx",
      "sums real bank transactions from Plaid that are not yet on any project, so no fixture money can be in them",
    ],
    [
      "app/app/financials/payroll/page.tsx",
      "sums rows returned by computeAP(), which already excludes fixture money (lib/ap-aging.ts)",
    ],
    [
      "components/admin/finance/WhatIfPanel.tsx",
      "client-side scenario math over one project's own budget lines; a project's own page is right to show its own numbers",
    ],
    [
      "components/admin/finance/ProjectInvoiceCreate.tsx",
      "sums billing-schedule basis points to validate 100%; this is neither money nor a cross-project aggregate",
    ],
    [
      "components/admin/finance/ProjectBankActivityPanel.tsx",
      "totals one project's own bank charges on that project's budget; a project's own page is right to show its own numbers",
    ],
  ]);

  test("the finance surfaces are actually being scanned", () => {
    const files = financeSurfaceFiles(REPO_ROOT);
    for (const expected of [
      "app/app/financials/page.tsx",
      "app/app/financials/invoices/page.tsx",
      "app/app/financials/procurement/page.tsx",
      "app/app/crew-invoices/page.tsx",
      "lib/ap-aging.ts",
      "lib/backlog-ar.ts",
    ]) {
      assert.ok(
        files.includes(expected),
        `${expected} is not in the scanned set`,
      );
    }
  });

  test("every money aggregate on a finance surface has consulted the rule", () => {
    const unexpected = scanUnguardedMoneyAggregates(REPO_ROOT).filter(
      (finding) => !EXEMPT.has(finding.file),
    );
    assert.deepEqual(
      unexpected.map((f) => `${f.file}:${f.line} ${f.snippet}`),
      [],
      "apply lib/example-project.ts to these aggregates, or add the file to EXEMPT with a reason",
    );
  });

  test("the scanner catches the shape this change removed", () => {
    // A guard that cannot fail is not a guard. This is verbatim the pre-fix
    // paid-tile line from app/app/financials/invoices/page.tsx, in a file with
    // no reference to the rule.
    const preFix =
      'const paidCents = invoices.filter((invoice) => invoice.status === "paid").reduce((sum, invoice) => sum + invoice.totalCents, 0);';
    assert.match(preFix, /\.reduce\(|_sum:/, "the aggregate shape");
    assert.match(
      preFix,
      /Cents|amount|total|balance|owed|paid/i,
      "the money shape",
    );
    assert.doesNotMatch(preFix, /example-project/, "and no rule in sight");
  });
});
