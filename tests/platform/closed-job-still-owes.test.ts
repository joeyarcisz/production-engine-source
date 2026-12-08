/**
 * A job closed through Wrap still owes what it owes.
 *
 * WHAT WAS WRONG. POST /api/wrap/projects/[id]/close writes phase "closed",
 * status "closed", closedAt AND deletedAt, so the finished job leaves every
 * active list. The close does not wait for billing readiness, so a job can be
 * closed with client invoices still unpaid. compileAgingSnapshot filtered its
 * notes with `project: { deletedAt: null }`, so the Outstanding tile on
 * /app/wrap and /app/wrap/collections dropped that job's receivable the moment
 * it closed.
 *
 * The AR half of computeBacklogAndAR had the opposite gap: its invoice read
 * carried no deletedAt filter at all, so it kept closed jobs but also counted
 * projects moved to Deleted, which Outstanding leaves out. Both reads now use
 * OPEN_OR_CLOSED_PROJECT_WHERE, so Outstanding and AR agree: open and closed
 * jobs count, trashed projects do not.
 *
 * Backlog stays on `deletedAt: null`, and also leaves out phase "closed":
 * the phase picker on the project page can close a job without stamping
 * deletedAt, and a closed job has nothing left to bill, even when its
 * invoices never reached the contracted base, so it must not come back as
 * remaining-to-bill. Rows whose phase is null are kept either way.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

/* The database test below writes the closed state by hand, because driving the
 * route needs a signed admin session. These pin the route to that same write,
 * and the two reads to the shared predicate, so a drift on either side fails
 * here instead of quietly leaving the fixture describing a close that no
 * longer happens.
 */
describe("the close write and the money reads agree on what closed means", () => {
  test("Close project stamps deletedAt along with the closed lifecycle", () => {
    assert.ok(
      read("app/api/wrap/projects/[id]/close/route.ts").includes(
        'data: { phase: "closed", status: "closed", closedAt, deletedAt: now }',
      ),
      "the fixture below mirrors this write; update both together",
    );
  });

  test("Outstanding and AR read through OPEN_OR_CLOSED_PROJECT_WHERE", () => {
    for (const rel of ["lib/collections.ts", "lib/backlog-ar.ts"]) {
      assert.ok(
        read(rel).includes("...OPEN_OR_CLOSED_PROJECT_WHERE"),
        `${rel} must keep closed jobs in its receivables`,
      );
    }
  });

  test("the project PATCH route can close a job by phase alone", () => {
    assert.ok(
      read("app/api/production/projects/[id]/route.ts").includes(
        "if (body.phase !== undefined) data.phase = body.phase;",
      ),
      "the phase-picker fixture below mirrors this write; update both together",
    );
  });
});

describe("a closed job's unpaid invoice still counts", () => {
  test("Outstanding and AR keep closed jobs and drop the trashed one, and backlog keeps only open jobs, phaseless included", async () => {
    // Asserted, not skipped: a suite that skips reports ok without having
    // run, which is indistinguishable from a pass.
    const db = await startDatabase();
    assert.ok(db, "no database available (pglite-socket unavailable)");
    // Set before the first import of lib/prisma; the client reads the URL at
    // construction time.
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;

    try {
      const [{ prismaUnsafe }, { compileAgingSnapshot }, { computeBacklogAndAR }] =
        await Promise.all([
          import("../../lib/prisma"),
          import("../../lib/collections"),
          import("../../lib/backlog-ar"),
        ]);

      const tenant = await prismaUnsafe.tenant.create({
        // Unique per run: the suite may point at a shared TEST_DATABASE_URL.
        data: { slug: `closed-job-owes-${Date.now()}`, name: "Closed Job Co" },
        select: { id: true },
      });
      const tenantId = tenant.id;
      const client = await prismaUnsafe.client.create({
        data: { tenantId, name: "Mesa Outfitters" },
        select: { id: true },
      });
      const contact = await prismaUnsafe.contact.create({
        data: { tenantId, clientId: client.id, name: "Dana Ruiz", company: "Mesa Outfitters" },
        select: { id: true },
      });
      const dueAt = new Date(Date.now() + 14 * 86_400_000);

      async function job(opts: {
        name: string;
        contractedBaseCents: number;
        invoiceNumber: string;
        invoiceCents: number;
        stage: "current" | "aging_30" | "aging_60" | "aging_90";
      }) {
        const project = await prismaUnsafe.project.create({
          data: { tenantId, clientId: client.id, name: opts.name, phase: "shoot" },
          select: { id: true },
        });
        await prismaUnsafe.projectBudget.create({
          data: { tenantId, projectId: project.id, contractedBaseCents: opts.contractedBaseCents },
        });
        await prismaUnsafe.clientInvoice.create({
          data: {
            tenantId,
            projectId: project.id,
            contactId: contact.id,
            number: opts.invoiceNumber,
            status: "sent",
            subtotalCents: opts.invoiceCents,
            totalCents: opts.invoiceCents,
            dueAt,
          },
        });
        await prismaUnsafe.collectionNote.create({
          data: {
            tenantId,
            projectId: project.id,
            stage: opts.stage,
            amountOutstandingCents: opts.invoiceCents,
            invoiceSentAt: new Date(),
            note: `${opts.invoiceNumber} unpaid`,
          },
        });
        return project.id;
      }

      await job({
        name: "Open Job",
        contractedBaseCents: 1_000_000,
        invoiceNumber: "INV-1001",
        invoiceCents: 400_000,
        stage: "aging_30",
      });
      const closedId = await job({
        name: "Closed Job",
        // Invoiced well short of the base, so the job would show $30,000.00
        // of backlog if the backlog read ever took closed jobs back in.
        contractedBaseCents: 5_000_000,
        invoiceNumber: "INV-1002",
        invoiceCents: 2_000_000,
        stage: "aging_60",
      });
      const trashedId = await job({
        name: "Trashed Job",
        contractedBaseCents: 3_000_000,
        invoiceNumber: "INV-1003",
        invoiceCents: 700_000,
        stage: "aging_30",
      });
      const pickerClosedId = await job({
        name: "Picker Closed Job",
        contractedBaseCents: 2_500_000,
        invoiceNumber: "INV-1004",
        invoiceCents: 900_000,
        stage: "aging_90",
      });
      const phaselessId = await job({
        name: "Phaseless Job",
        contractedBaseCents: 1_500_000,
        invoiceNumber: "INV-1005",
        invoiceCents: 500_000,
        stage: "current",
      });

      // Exactly what POST /api/wrap/projects/[id]/close writes (pinned above).
      const now = new Date();
      await prismaUnsafe.project.update({
        where: { id: closedId },
        data: { phase: "closed", status: "closed", closedAt: now, deletedAt: now },
      });
      // Moved to Deleted from the Projects list: deletedAt only, phase kept.
      await prismaUnsafe.project.update({
        where: { id: trashedId },
        data: { deletedAt: new Date() },
      });
      // What the phase picker on the project page writes (pinned above):
      // phase alone, deletedAt stays null.
      await prismaUnsafe.project.update({
        where: { id: pickerClosedId },
        data: { phase: "closed" },
      });
      // Phase is nullable (twin rows predate the lifecycle). A plain
      // `not: "closed"` drops NULLs, so this open job would lose its backlog.
      await prismaUnsafe.project.update({
        where: { id: phaselessId },
        data: { phase: null },
      });

      const outstanding = await withTenant({ tenantId }, () => compileAgingSnapshot());
      assert.equal(
        outstanding.totalOutstandingCents,
        3_800_000,
        "Outstanding is the open job's $4,000.00, the closed job's $20,000.00, the picker-closed job's $9,000.00 and the phaseless job's $5,000.00, without the trashed $7,000.00",
      );
      assert.equal(outstanding.aging_60, 1, "the closed job's note is still in its bucket");
      assert.equal(outstanding.aging_30, 1, "the trashed project's note is not");
      assert.equal(outstanding.aging_90, 1, "the picker-closed job's note still counts");
      assert.equal(outstanding.current, 1, "the phaseless job's note counts");

      const report = await withTenant({ tenantId }, () => computeBacklogAndAR());
      assert.deepEqual(
        report.arRows.map((row) => row.projectTitle).sort(),
        ["Closed Job", "Open Job", "Phaseless Job", "Picker Closed Job"],
        "AR lists the closed job's and the picker-closed job's invoices, and leaves the trashed project's out",
      );
      assert.equal(report.totalARCents, 3_800_000, "AR agrees with Outstanding");
      assert.deepEqual(
        report.backlogRows.map((row) => row.title),
        ["Phaseless Job", "Open Job"],
        "a closed job has no backlog, and neither does a job closed from the phase picker or a trashed project, but a job with no phase does",
      );
      assert.equal(report.totalBacklogCents, 1_600_000, "the phaseless job's $10,000.00 plus the open job's $6,000.00");
    } finally {
      await db.stop();
    }
  });
});
