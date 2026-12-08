/**
 * READ-ONLY audit for the wrap-module dollars-in-cents-columns defect.
 *
 * WHAT WENT WRONG
 * Until this change the wrap money round-trip was wrong on BOTH sides, and the
 * two errors cancelled out on screen:
 *
 *   WRITE: three admin forms labelled their inputs "($)" with dollar
 *          placeholders, then parseInt'd the typed value straight into an
 *          integer CENTS column with no x100. Typing $12,500 stored 12500
 *          cents = $125.00.
 *   READ:  the wrap pages formatted those same columns with a local
 *          formatDollars that never divided by 100, multiplying the number
 *          back up so the page looked right by accident.
 *
 * Both sides are fixed now. New rows are true cents and render correctly. But
 * rows written by the OLD form are dollars sitting in a cents column, so with a
 * corrected reader they now display 100x LOW. This script finds them.
 *
 * WHY THERE IS NO AUTOMATIC BACKFILL
 * The table holds a MIX of populations and no arithmetic separates them:
 *
 *   A. form-written (wrong, 100x low)  - created by the old CollectionNoteForm
 *      / VendorCloseoutForm, never edited since.
 *   B. seeded (correct cents)          - scripts/seed-example-project.ts writes
 *      true cents, e.g. 8_100_000 = $81,000.
 *   C. PATCH-edited (correct cents)    - the [id] PATCH routes always accepted
 *      and stored true cents, so anything edited after creation is correct.
 *
 * A blind x100 would fix A and destroy B and C. Both populations are plain
 * integers clustering on multiples of 100, so no value, parity, or magnitude
 * test tells them apart. Instead this script classifies each row by the
 * evidence that DOES exist (updatedAt vs createdAt, and the known seed ids),
 * prints both readings, and states its best guess with the reason. A human
 * confirms and corrects through the PATCH routes, which take cents.
 *
 * This script writes NOTHING.
 *
 * Run:
 *   npx tsx scripts/audit-wrap-money-units.ts
 */
import { prisma } from "../lib/prisma";

/** Row ids the seed owns. Those are known-correct cents by construction. */
const SEEDED_IDS = new Set(["pe-example-collection-note"]);

type Verdict = {
  population: "seeded" | "patch-edited" | "form-written";
  guess: string;
  reason: string;
};

function classify(row: {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}): Verdict {
  if (SEEDED_IDS.has(row.id)) {
    return {
      population: "seeded",
      guess: "ALREADY CENTS - leave alone",
      reason:
        "id belongs to scripts/seed-example-project.ts, which writes true cents",
    };
  }
  if (row.updatedAt.getTime() !== row.createdAt.getTime()) {
    return {
      population: "patch-edited",
      guess: "PROBABLY ALREADY CENTS - verify, likely leave alone",
      reason:
        "updatedAt differs from createdAt, so it went through a PATCH route, which always stored true cents",
    };
  }
  return {
    population: "form-written",
    guess: "PROBABLY DOLLARS-IN-CENTS - likely needs x100",
    reason:
      "never edited after creation, so the value is whatever the old dollar-typed form posted",
  };
}

function readings(value: number): string {
  const asCents = (value / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  const asDollars = value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  return `stored ${value} | reads as ${asCents} | if typed as dollars the producer meant ${asDollars}`;
}

function report(
  label: string,
  row: { id: string; createdAt: Date; updatedAt: Date },
  context: string,
  amounts: [string, number][],
): Verdict {
  const verdict = classify(row);
  console.log(`  [${verdict.population}] ${label} ${row.id}  ${context}`);
  for (const [field, value] of amounts) {
    console.log(`      ${field}: ${readings(value)}`);
  }
  console.log(`      guess:  ${verdict.guess}`);
  console.log(`      reason: ${verdict.reason}`);
  console.log(
    `      created ${row.createdAt.toISOString()}  updated ${row.updatedAt.toISOString()}`,
  );
  return verdict;
}

async function main() {
  const tally: Record<Verdict["population"], number> = {
    seeded: 0,
    "patch-edited": 0,
    "form-written": 0,
  };

  const notes = await prisma.collectionNote.findMany({
    select: {
      id: true,
      projectId: true,
      stage: true,
      amountOutstandingCents: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`CollectionNote - ${notes.length} row(s)\n`);
  for (const n of notes) {
    const v = report("note", n, `project=${n.projectId} stage=${n.stage}`, [
      ["amountOutstandingCents", n.amountOutstandingCents],
    ]);
    tally[v.population] += 1;
    console.log("");
  }

  const closeouts = await prisma.vendorCloseout.findMany({
    select: {
      id: true,
      vendorCommitmentId: true,
      state: true,
      finalInvoiceCents: true,
      expectedVsActualCents: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(`\nVendorCloseout - ${closeouts.length} row(s)\n`);
  for (const c of closeouts) {
    const amounts: [string, number][] = [];
    if (c.finalInvoiceCents !== null) {
      amounts.push(["finalInvoiceCents", c.finalInvoiceCents]);
    }
    if (c.expectedVsActualCents !== null) {
      amounts.push(["expectedVsActualCents", c.expectedVsActualCents]);
    }
    if (amounts.length === 0) continue;
    const v = report(
      "closeout",
      c,
      `commitment=${c.vendorCommitmentId} state=${c.state}`,
      amounts,
    );
    tally[v.population] += 1;
    console.log("");
  }

  // PayrollCloseout.totalPaidCents was stripped by the create schema and never
  // persisted before this change, so it should have no wrong rows - but list
  // any non-null values so the claim is checked rather than asserted.
  const payroll = await prisma.payrollCloseout.findMany({
    where: { totalPaidCents: { not: null } },
    select: {
      id: true,
      projectId: true,
      totalPaidCents: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  console.log(
    `\nPayrollCloseout with a totalPaidCents value - ${payroll.length} row(s)`,
  );
  console.log(
    "  (expected 0 before this change: the create schema dropped the field, so only PATCH could set it, and PATCH stores true cents)\n",
  );
  for (const p of payroll) {
    const v = report("payroll", p, `project=${p.projectId}`, [
      ["totalPaidCents", p.totalPaidCents as number],
    ]);
    tally[v.population] += 1;
    console.log("");
  }

  console.log("-- Summary --");
  console.log(`  seeded (leave alone):             ${tally.seeded}`);
  console.log(`  patch-edited (likely correct):    ${tally["patch-edited"]}`);
  console.log(`  form-written (likely needs x100): ${tally["form-written"]}`);
  console.log(
    "\nNothing was written. Correct the rows you confirm are wrong through the PATCH routes, which take integer cents.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
