import assert from "node:assert/strict";
import test from "node:test";
import type { DeliverableStatus } from "@prisma/client";
import type { MilestoneReleaseOutcome } from "@/lib/billing-milestone-release";

const reasonOf = (o: MilestoneReleaseOutcome | undefined) => (o && !o.drafted ? o.reason : undefined);
const invoiceIdOf = (o: MilestoneReleaseOutcome | undefined) => (o && o.drafted ? o.invoiceId : undefined);

import { startDatabase } from "./helpers/ephemeral-db";

test("milestone release on approval: state, board, drafting, guards", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const {
      milestoneReleaseState,
      milestoneReleaseBoard,
      setMilestoneDeliverables,
      releaseMilestonesForDeliverable,
      MilestoneLinkError,
    } = await import("../../lib/billing-milestone-release");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "milestone-release-a", name: "Milestone Release A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "milestone-release-b", name: "Milestone Release B" },
    });
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenantA.id,
        companyName: "Milestone Release A",
        homeMarket: "DFW",
        documentNumberPrefix: "INV",
      },
    });

    const clientA = await prismaUnsafe.client.create({ data: { tenantId: tenantA.id, name: "Client A" } });
    const contactA = await prismaUnsafe.contact.create({ data: { tenantId: tenantA.id, name: "Contact A" } });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, contactId: contactA.id, name: "Project A" },
    });
    const budgetA = await prismaUnsafe.projectBudget.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        contractedBaseCents: 1_000_000,
        acceptedEstimateId: null,
        baselineLockedAt: new Date(),
        billingTermsJson: {
          version: 1,
          milestones: [
            { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
            { key: "final", label: "Final", percentBps: 5000, dueOffsetDays: 30 },
          ],
        },
      },
    });
    // baselineLockedAt alone is not enough: budgetBaselineIsLocked also requires acceptedEstimateId.
    // Use the estimate acceptance path is out of scope here, so seed acceptedEstimateId with a real estimate.
    const estimateA = await prismaUnsafe.estimate.create({
      data: {
        tenantId: tenantA.id,
        clientId: clientA.id,
        title: "Accepted",
        estimateNumber: "MR-A-001",
        totalCents: 1_000_000,
      },
    });
    await prismaUnsafe.projectBudget.update({
      where: { id: budgetA.id },
      data: { acceptedEstimateId: estimateA.id },
    });

    const [d1, d2, d3] = await Promise.all(
      ["D1", "D2", "D3"].map((title) =>
        prismaUnsafe.deliverable.create({
          data: { tenantId: tenantA.id, projectId: projectA.id, title, status: "IN_REVIEW" },
        }),
      ),
    );

    const clientB = await prismaUnsafe.client.create({ data: { tenantId: tenantB.id, name: "Client B" } });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Project B" },
    });
    const deliverableB = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenantB.id, projectId: projectB.id, title: "DB", status: "IN_REVIEW" },
    });

    const asA = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantA.id, writable: true }, fn);
    const asB = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantB.id, writable: true }, fn);

    await t.test("1. pure milestoneReleaseState", () => {
      assert.equal(milestoneReleaseState({ linkedStatuses: [], hasLiveInvoice: false }), "unlinked");
      assert.equal(
        milestoneReleaseState({ linkedStatuses: ["APPROVED", "IN_REVIEW"] as DeliverableStatus[], hasLiveInvoice: false }),
        "waiting",
      );
      assert.equal(
        milestoneReleaseState({ linkedStatuses: ["APPROVED", "DELIVERED"] as DeliverableStatus[], hasLiveInvoice: false }),
        "ready",
      );
      assert.equal(
        milestoneReleaseState({ linkedStatuses: ["APPROVED", "DELIVERED"] as DeliverableStatus[], hasLiveInvoice: true }),
        "invoiced",
      );
    });

    await t.test("2. linking never invoices", async () => {
      await asA(() =>
        setMilestoneDeliverables({
          projectId: projectA.id,
          milestoneKey: "final",
          deliverableIds: [d1.id, d2.id],
          userId: null,
        }),
      );
      const board = await asA(() => milestoneReleaseBoard(projectA.id));
      const final = board.milestones.find((m) => m.key === "final")!;
      const deposit = board.milestones.find((m) => m.key === "deposit")!;
      assert.equal(final.state, "waiting");
      assert.equal(final.approvedCount, 0);
      assert.equal(final.amountCents, 500_000);
      assert.equal(deposit.state, "unlinked");
      const invoiceCount = await prismaUnsafe.clientInvoice.count({ where: { projectId: projectA.id } });
      assert.equal(invoiceCount, 0);
    });

    await t.test("3. approve D1 only: still waiting, zero invoices", async () => {
      await prismaUnsafe.deliverable.update({ where: { id: d1.id }, data: { status: "APPROVED" } });
      const outcomes = await asA(() => releaseMilestonesForDeliverable(d1.id, "Dana"));
      assert.equal(outcomes.length, 1);
      assert.equal(outcomes[0]!.drafted, false);
      assert.equal(reasonOf(outcomes[0]), "waiting");
      const invoiceCount = await prismaUnsafe.clientInvoice.count({ where: { projectId: projectA.id } });
      assert.equal(invoiceCount, 0);
    });

    let firstInvoiceId = "";
    await t.test("4. approve D2: exactly one drafted invoice, ledger entry, activity", async () => {
      await prismaUnsafe.deliverable.update({ where: { id: d2.id }, data: { status: "APPROVED" } });
      const outcomes = await asA(() => releaseMilestonesForDeliverable(d2.id, "Dana"));
      assert.equal(outcomes.length, 1);
      assert.equal(outcomes[0]!.drafted, true);
      firstInvoiceId = invoiceIdOf(outcomes[0]) ?? "";

      const invoices = await prismaUnsafe.clientInvoice.findMany({ where: { projectId: projectA.id } });
      assert.equal(invoices.length, 1);
      const invoice = invoices[0]!;
      assert.equal(invoice.status, "draft");
      assert.equal(invoice.billingMilestoneKey, "final");
      assert.equal(invoice.subtotalCents, 500_000);
      assert.equal(invoice.qbInvoiceId, null);

      const ledger = await prismaUnsafe.revenueLedgerEntry.findFirst({
        where: { sourceType: "client_invoice", sourceId: invoice.id },
      });
      assert.ok(ledger);

      const board = await asA(() => milestoneReleaseBoard(projectA.id));
      const final = board.milestones.find((m) => m.key === "final")!;
      assert.equal(final.state, "invoiced");
      assert.equal(final.invoice?.number, invoice.number);

      const activity = await prismaUnsafe.activity.findFirst({
        where: { projectId: projectA.id },
        orderBy: { createdAt: "desc" },
      });
      assert.ok(activity);
      assert.equal((activity!.metadata as { action?: string } | null)?.action, "milestone_released_by_approval");
    });

    await t.test("5. idempotent: repeat approvals draft nothing new", async () => {
      const again2 = await asA(() => releaseMilestonesForDeliverable(d2.id, "Dana"));
      const again1 = await asA(() => releaseMilestonesForDeliverable(d1.id, "Dana"));
      const invoiceCount = await prismaUnsafe.clientInvoice.count({ where: { projectId: projectA.id } });
      assert.equal(invoiceCount, 1);
      assert.equal(again2[0]!.drafted, false);
      assert.equal(reasonOf(again2[0]), "milestone_already_invoiced");
      assert.equal(again1[0]!.drafted, false);
      assert.equal(reasonOf(again1[0]), "milestone_already_invoiced");
    });

    await t.test("6. re-linking an invoiced milestone throws already_invoiced", async () => {
      await assert.rejects(
        () =>
          asA(() =>
            setMilestoneDeliverables({
              projectId: projectA.id,
              milestoneKey: "final",
              deliverableIds: [d3.id],
              userId: null,
            }),
          ),
        (err: unknown) => err instanceof MilestoneLinkError && err.code === "already_invoiced",
      );
    });

    await t.test("7. voiding lets a new invoice draft; exactly one non-void remains", async () => {
      await prismaUnsafe.clientInvoice.update({
        where: { id: firstInvoiceId },
        data: { status: "void", voidedAt: new Date() },
      });
      const outcomes = await asA(() => releaseMilestonesForDeliverable(d2.id, "Dana"));
      assert.equal(outcomes[0]!.drafted, true);
      const newInvoiceId = invoiceIdOf(outcomes[0]);
      assert.notEqual(newInvoiceId, firstInvoiceId);

      const nonVoid = await prismaUnsafe.clientInvoice.findMany({
        where: { projectId: projectA.id, billingMilestoneKey: "final", voidedAt: null },
      });
      assert.equal(nonVoid.length, 1);
      assert.equal(nonVoid[0]!.id, newInvoiceId);
    });

    await t.test("8. guards: unknown milestone, unknown deliverable, no locked schedule, cross-tenant board", async () => {
      await assert.rejects(
        () =>
          asA(() =>
            setMilestoneDeliverables({
              projectId: projectA.id,
              milestoneKey: "nope",
              deliverableIds: [d3.id],
              userId: null,
            }),
          ),
        (err: unknown) => err instanceof MilestoneLinkError && err.code === "unknown_milestone",
      );

      await prismaUnsafe.projectBudget.update({
        where: { id: budgetA.id },
        data: { billingTermsJson: { version: 1, milestones: [{ key: "deposit", label: "Deposit", percentBps: 10_000, dueOffsetDays: 0 }] } },
      });
      // Note: after this edit, "final" is no longer in the schedule but the invoice
      // history still names it; setMilestoneDeliverables checks the milestone key
      // against the (now different) schedule for a NEW key. Reset immediately after.
      await prismaUnsafe.projectBudget.update({
        where: { id: budgetA.id },
        data: {
          billingTermsJson: {
            version: 1,
            milestones: [
              { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
              { key: "final", label: "Final", percentBps: 5000, dueOffsetDays: 30 },
            ],
          },
        },
      });

      await assert.rejects(
        () =>
          asA(() =>
            setMilestoneDeliverables({
              projectId: projectA.id,
              milestoneKey: "deposit",
              deliverableIds: [deliverableB.id],
              userId: null,
            }),
          ),
        (err: unknown) => err instanceof MilestoneLinkError && err.code === "unknown_deliverable",
      );

      const clientC = await prismaUnsafe.client.create({ data: { tenantId: tenantA.id, name: "Client C" } });
      const projectUnlocked = await prismaUnsafe.project.create({
        data: { tenantId: tenantA.id, clientId: clientC.id, contactId: contactA.id, name: "Unlocked project" },
      });
      await assert.rejects(
        () =>
          asA(() =>
            setMilestoneDeliverables({
              projectId: projectUnlocked.id,
              milestoneKey: "deposit",
              deliverableIds: [],
              userId: null,
            }),
          ),
        (err: unknown) => err instanceof MilestoneLinkError && err.code === "no_locked_schedule",
      );

      const crossBoard = await asB(() => milestoneReleaseBoard(projectA.id));
      assert.equal(crossBoard.scheduleLocked, false);
      assert.equal(crossBoard.milestones.length, 0);
      assert.equal(crossBoard.deliverables.length, 0);
    });

    await t.test("9. never throws on unknown deliverable id", async () => {
      const outcomes = await asA(() => releaseMilestonesForDeliverable("does-not-exist", "x"));
      assert.deepEqual(outcomes, []);
    });

    await t.test("10. project with no contact: drafted false reason no_contact, board ready", async () => {
      const clientD = await prismaUnsafe.client.create({ data: { tenantId: tenantA.id, name: "Client D" } });
      const projectNoContact = await prismaUnsafe.project.create({
        data: { tenantId: tenantA.id, clientId: clientD.id, contactId: null, name: "No contact project" },
      });
      const estimateD = await prismaUnsafe.estimate.create({
        data: {
          tenantId: tenantA.id,
          clientId: clientD.id,
          title: "Accepted D",
          estimateNumber: "MR-D-001",
          totalCents: 1_000_000,
        },
      });
      await prismaUnsafe.projectBudget.create({
        data: {
          tenantId: tenantA.id,
          projectId: projectNoContact.id,
          contractedBaseCents: 1_000_000,
          acceptedEstimateId: estimateD.id,
          baselineLockedAt: new Date(),
          billingTermsJson: {
            version: 1,
            milestones: [{ key: "only", label: "Only", percentBps: 10_000, dueOffsetDays: 0 }],
          },
        },
      });
      const deliverableD = await prismaUnsafe.deliverable.create({
        data: { tenantId: tenantA.id, projectId: projectNoContact.id, title: "DD", status: "APPROVED" },
      });
      await asA(() =>
        setMilestoneDeliverables({
          projectId: projectNoContact.id,
          milestoneKey: "only",
          deliverableIds: [deliverableD.id],
          userId: null,
        }),
      );
      const outcomes = await asA(() => releaseMilestonesForDeliverable(deliverableD.id, "Dana"));
      assert.equal(outcomes.length, 1);
      assert.equal(outcomes[0]!.drafted, false);
      assert.equal(reasonOf(outcomes[0]), "no_contact");
      const invoiceCount = await prismaUnsafe.clientInvoice.count({ where: { projectId: projectNoContact.id } });
      assert.equal(invoiceCount, 0);
      const board = await asA(() => milestoneReleaseBoard(projectNoContact.id));
      const only = board.milestones.find((m) => m.key === "only")!;
      assert.equal(only.state, "ready");
    });
  } finally {
    await db.stop();
  }
});
