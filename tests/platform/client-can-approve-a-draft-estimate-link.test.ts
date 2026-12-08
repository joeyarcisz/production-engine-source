/**
 * A producer can hand a client a live estimate link without the estimate ever
 * becoming SENT: "Open Portal", "Draft in Email" (a mailto from the producer's
 * own mail client) and the copy-link button all mint a view token and leave
 * the row DRAFT. The client page renders Approve on every live link, but the
 * response transaction gated on OPEN_OFFER_STATUSES (SENT, REVISION_REQUESTED)
 * and answered "This estimate is no longer open for a response." to a client
 * approving a draft. The donor accepts a decision from any estimate that is
 * not already decided.
 *
 * A DRAFT link now takes the same approve path as a SENT one; a decided
 * estimate is still refused.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the client response gate includes DRAFT and does not reuse the sibling-decline set", () => {
  const source = read("lib/estimate-response.ts");
  assert.match(
    source,
    /CLIENT_RESPONDABLE_STATUSES = new Set<string>\(\["DRAFT", \.\.\.OPEN_OFFER_STATUSES\]\)/,
    "a draft with a live link is answerable",
  );
  assert.match(source, /if \(!CLIENT_RESPONDABLE_STATUSES\.has\(selected\.status\)\)/);
  assert.doesNotMatch(source, /if \(!OPEN_STATUSES\.has\(selected\.status\)\)/, "the client's answer is not gated on the sibling set");
});

test("a client can approve a DRAFT estimate from its link; a decided estimate is still refused", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the draft-approve proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { respondToEstimateOption, EstimateResponseError } = await import("../../lib/estimate-response");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "draft-link", name: "Draft Link Films" } });
    await prismaUnsafe.tenantConfig.create({
      data: { tenantId: tenant.id, companyName: "Draft Link Films", homeMarket: "Austin, TX", documentNumberPrefix: "DL" },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Northstar", isDefault: true } });
    const contact = await prismaUnsafe.contact.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Maya Chen", company: "Northstar Home Energy", email: "maya@example.invalid" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);

    let seq = 0;
    async function seed(status: "DRAFT" | "DECLINED") {
      seq += 1;
      const token = seq.toString(16).padStart(64, "0");
      return prismaUnsafe.estimate.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          contactId: contact.id,
          estimateNumber: `DL-${seq}`,
          title: "Northstar Q4 brand spot",
          status,
          totalCents: 710_000,
          viewToken: token,
          lineItems: {
            create: [
              { tenantId: tenant.id, name: "Director / DP", category: "CREW", department: "Production", rateType: "DAY", unitRateCents: 150_000, quantity: 1, days: 2, lineTotalCents: 300_000, sortOrder: 0 },
              { tenantId: tenant.id, name: "Gaffer", category: "CREW", department: "Production", rateType: "DAY", unitRateCents: 85_000, quantity: 1, days: 2, lineTotalCents: 170_000, sortOrder: 1 },
              { tenantId: tenant.id, name: "Camera package", category: "GEAR", department: "Camera", rateType: "DAY", unitRateCents: 120_000, quantity: 1, days: 2, lineTotalCents: 240_000, sortOrder: 2 },
            ],
          },
          snapshots: { create: { tenantId: tenant.id, version: 1, reason: "GENERATED", payload: { draft: true } } },
        },
        select: { id: true, viewToken: true },
      });
    }

    // The producer opened the portal or drafted an email: the row is DRAFT and
    // the client holds the link. Approve must land.
    const draft = await seed("DRAFT");
    const approved = await asTenant(() =>
      respondToEstimateOption({ token: draft.viewToken!, action: "approve", message: "Approved. Send the deposit invoice." }),
    );
    assert.equal(approved.status, "ACCEPTED");
    assert.equal(approved.projectCreated, true);
    assert.ok(approved.projectId, "approving a draft link creates the production project");
    const row = await prismaUnsafe.estimate.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(row.status, "ACCEPTED");
    assert.equal(row.projectId, approved.projectId);
    const project = await prismaUnsafe.project.findUniqueOrThrow({ where: { id: approved.projectId! } });
    assert.equal(project.clientName, "Northstar Home Energy", "the header's client name is written, as the producer-side convert writes it");
    assert.equal(project.contactId, contact.id);
    const budget = await prismaUnsafe.projectBudget.findFirstOrThrow({ where: { projectId: approved.projectId! } });
    assert.equal(budget.contractedBaseCents, 710_000, "the accepted total becomes the contracted base");
    assert.equal(await prismaUnsafe.budgetLineItem.count({ where: { budgetId: budget.id } }), 3);

    // A decided estimate is still closed to a response.
    const declined = await seed("DECLINED");
    await assert.rejects(
      asTenant(() => respondToEstimateOption({ token: declined.viewToken!, action: "approve" })),
      (error: unknown) =>
        error instanceof EstimateResponseError &&
        error.code === "INVALID_STATE" &&
        /no longer open/.test(error.message),
    );
  } finally {
    await db.stop();
  }
});
