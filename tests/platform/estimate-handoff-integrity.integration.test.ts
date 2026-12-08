/**
 * An estimate keeps knowing who it is for.
 *
 * Two paths create an estimate from something that already knows the client,
 * the contact, the opportunity, the project and the dates. Both used to throw
 * that away and hand the producer a form to retype it into.
 *
 * 1. DUPLICATE. app/api/estimates/[id]/duplicate wrote
 *    `contactId: null, opportunityId: null, projectId: null`, on the one
 *    action whose entire meaning is "the same as that one".
 *
 * 2. THE SCOPE-ENGINE BRIDGE. lib/scope-estimate-generation.ts created the
 *    estimate with tenant, client, brief, number, title, status and shoot-day
 *    count. The brief's contact, opportunity, project and shoot window stopped
 *    at the brief.
 *
 * Re-entry is not a papercut on a money surface. Reattaching an estimate to the
 * wrong contact is how one client receives another client's pricing.
 *
 * Both are proved here against a real database rather than by reading the
 * source, because the claim is about what lands in the row: the FKs have to
 * resolve, the columns have to exist, and a link the migration forgot would
 * read as a passing source assertion and a failing insert.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  buildScopeEstimateIdentity,
  SCOPE_HANDOFF_CARRIED_FIELDS,
} from "../../lib/scope-estimate-handoff";
import { buildDuplicateEstimateData } from "../../lib/estimate-duplicate";
import { deleteTenant } from "../../scripts/delete-tenant";

const SHOOT_START = new Date("2026-09-14T00:00:00.000Z");
const SHOOT_END = new Date("2026-09-16T00:00:00.000Z");

test("an estimate keeps its links through duplicate and through the brief handoff", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error(
        "estimate handoff integrity could not start a database. This proof is " +
          "about what lands in the ROW; source reading cannot replace it.",
      );
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { duplicateEstimate } = await import("../../lib/estimate-duplicate");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "handoff", name: "Handoff" },
    });
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenant.id,
        companyName: "Handoff",
        homeMarket: "Dallas, TX",
        documentNumberPrefix: "NFP",
      },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Northstar Energy", isDefault: false },
    });
    const contact = await prismaUnsafe.contact.create({
      data: {
        tenantId: tenant.id,
        clientId: client.id,
        name: "Maya Chen",
        email: "maya@northstar.invalid",
      },
    });
    const opportunity = await prismaUnsafe.opportunity.create({
      data: { tenantId: tenant.id, clientId: client.id, contactId: contact.id, title: "Q4 launch" },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Northstar Launch Film" },
    });

    // ── 1. Duplicate ──────────────────────────────────────────
    const source = await asTenant(() =>
      prisma.estimate.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          contactId: contact.id,
          opportunityId: opportunity.id,
          projectId: project.id,
          estimateNumber: "NFP-2026-001",
          title: "Northstar Launch Film",
          status: "SENT",
          shootDays: 2,
          shootStartDate: SHOOT_START,
          shootEndDate: SHOOT_END,
          validUntil: new Date("2026-08-01T00:00:00.000Z"),
          notes: "Producer notes",
          clientNotes: "Client notes",
          viewMode: "SUMMARY",
          totalCents: 3_747_800,
          lineItems: {
            create: [
              {
                tenantId: tenant.id,
                name: "Director of Photography",
                category: "CREW",
                rateType: "DAY",
                unitRateCents: 220_000,
                quantity: 1,
                days: 2,
                lineTotalCents: 440_000,
                sortOrder: 0,
                taxable: true,
              },
            ],
          },
        },
        select: { id: true },
      }),
    );

    const result = await asTenant(() => duplicateEstimate(source.id));
    assert.ok(result.ok, "duplicate must succeed");
    const copy = result.estimate;

    assert.equal(copy.contactId, contact.id, "the copy lost its contact");
    assert.equal(copy.opportunityId, opportunity.id, "the copy lost its opportunity");
    assert.equal(copy.projectId, project.id, "the copy lost its project");
    assert.equal(copy.clientId, client.id);
    assert.equal(copy.shootDays, 2);
    assert.deepEqual(copy.shootStartDate, SHOOT_START, "the copy lost its shoot window");
    assert.deepEqual(copy.shootEndDate, SHOOT_END);
    assert.equal(copy.notes, "Producer notes");
    assert.equal(copy.clientNotes, "Client notes");

    // Money survives the copy exactly: cents in, cents out, no dollar round
    // trip in between.
    assert.equal(copy.lineItems.length, 1);
    assert.equal(copy.lineItems[0].unitRateCents, 220_000);
    assert.equal(copy.lineItems[0].lineTotalCents, 440_000);
    assert.equal(copy.totalCents, 440_000, "the copy's total is recomputed from its own lines");

    // And what a copy must NOT inherit.
    assert.equal(copy.status, "DRAFT", "a copy of a SENT estimate is not sent");
    assert.equal(copy.validUntil, null, "a copy must not re-offer the original's expiry");
    assert.equal(copy.title, "Northstar Launch Film (Copy)");
    assert.notEqual(copy.estimateNumber, "NFP-2026-001");
    assert.equal(copy.estimateNumber, "NFP-2026-002");

    // Live 2026-09-23: the copy dropped each line's taxable flag and the
    // client's Detailed/Summary choice, and a copy of a copy read "(Copy) (Copy)".
    assert.equal(copy.lineItems[0].taxable, true, "the copy took tax off a taxable line");
    assert.equal(copy.viewMode, "SUMMARY", "the copy lost what the client sees");
    assert.equal(copy.currency, "USD");
    const again = await asTenant(() => duplicateEstimate(copy.id));
    assert.ok(again.ok);
    assert.equal(again.estimate.title, "Northstar Launch Film (Copy)");

    // ── 2. Scope-engine handoff ───────────────────────────────
    // The bridge itself calls a model, which this suite must not do. The row
    // it writes is built by buildScopeEstimateIdentity, so the identity half
    // is exercised here with the real brief and written to the real table:
    // if a column or an FK is wrong, this insert fails.
    const brief = await asTenant(() =>
      prisma.brief.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          contactId: contact.id,
          opportunityId: opportunity.id,
          projectId: project.id,
          title: "Northstar intake",
          rawText: "Two-day commercial in Dallas.",
          targetStartDate: SHOOT_START,
          targetEndDate: SHOOT_END,
          source: "CHAT",
        },
      }),
    );

    const identity = buildScopeEstimateIdentity(brief.id, brief);
    const generated = await asTenant(() =>
      prisma.estimate.create({
        data: {
          ...identity,
          tenantId: tenant.id,
          estimateNumber: "NFP-2026-900",
          title: "Northstar intake: Scenario A",
          status: "DRAFT",
          shootDays: 2,
          totalCents: 0,
        },
      }),
    );

    assert.equal(generated.briefId, brief.id);
    assert.equal(generated.clientId, client.id);
    assert.equal(generated.contactId, contact.id, "the generated estimate lost the brief's contact");
    assert.equal(generated.opportunityId, opportunity.id);
    assert.equal(generated.projectId, project.id);
    assert.deepEqual(generated.shootStartDate, SHOOT_START, "the brief's dates did not travel");
    assert.deepEqual(generated.shootEndDate, SHOOT_END);

    // Read it back the way the estimate page does, through the relations. A
    // column set to the right string but pointing nowhere would pass above and
    // fail here.
    const opened = await asTenant(() =>
      prisma.estimate.findFirst({
        where: { id: generated.id },
        include: {
          contact: { select: { name: true } },
          opportunity: { select: { title: true } },
          project: { select: { name: true } },
        },
      }),
    );
    assert.equal(opened?.contact?.name, "Maya Chen");
    assert.equal(opened?.opportunity?.title, "Q4 launch");
    assert.equal(opened?.project?.name, "Northstar Launch Film");

    // A brief with nothing filled in still generates. The handoff carries what
    // is there; it does not require it.
    const bare = await asTenant(() =>
      prisma.brief.create({
        data: {
          tenantId: tenant.id,
          clientId: client.id,
          title: "Cold inbound",
          rawText: "No details yet.",
          source: "CHAT",
        },
      }),
    );
    const bareIdentity = buildScopeEstimateIdentity(bare.id, bare);
    assert.equal(bareIdentity.contactId, null);
    assert.equal(bareIdentity.shootStartDate, null);
    assert.equal(bareIdentity.clientId, client.id);

    await deleteTenant(tenant.id);
  } finally {
    await db.stop();
  }
});

// ─────────────────────────────────────────────────────────────
// The contract, stated once
// ─────────────────────────────────────────────────────────────

test("every field the handoff is supposed to carry is carried", () => {
  const identity = buildScopeEstimateIdentity("brief_1", {
    clientId: "client_1",
    contactId: "contact_1",
    opportunityId: "opp_1",
    projectId: "prj_1",
    targetStartDate: SHOOT_START,
    targetEndDate: SHOOT_END,
  });
  // Named as a list so a field cannot be dropped one assertion at a time.
  for (const field of SCOPE_HANDOFF_CARRIED_FIELDS) {
    assert.notEqual(
      identity[field],
      null,
      `${field} is in SCOPE_HANDOFF_CARRIED_FIELDS but the handoff drops it`,
    );
  }
  assert.equal(identity.contactId, "contact_1");
  assert.equal(identity.briefId, "brief_1");
});

test("a duplicate carries every link and drops every promise", () => {
  const data = buildDuplicateEstimateData(
    {
      id: "est_1",
      tenantId: "t1",
      clientId: "client_1",
      contactId: "contact_1",
      opportunityId: "opp_1",
      projectId: "prj_1",
      title: "Northstar",
      shootDays: 2,
      shootStartDate: SHOOT_START,
      shootEndDate: SHOOT_END,
      notes: "n",
      clientNotes: "cn",
      viewMode: "SUMMARY",
      currency: "USD",
    },
    "NFP-2026-002",
  );

  assert.equal(data.contactId, "contact_1");
  assert.equal(data.opportunityId, "opp_1");
  assert.equal(data.projectId, "prj_1");
  assert.equal(data.clientId, "client_1");
  assert.deepEqual(data.shootStartDate, SHOOT_START);
  assert.deepEqual(data.shootEndDate, SHOOT_END);

  assert.equal(data.status, "DRAFT");
  assert.equal(data.validUntil, null);
  assert.equal(data.totalCents, 0, "the total is recomputed from the copied lines, never trusted");
  assert.equal(data.estimateNumber, "NFP-2026-002");
  assert.equal(data.viewMode, "SUMMARY");
});
