import assert from "node:assert/strict";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("immutable proposal revision and approval stay tenant-bound and idempotent", async (t) => {
  const database = await startDatabase();
  if (!database) return t.skip("No disposable database is available");

  const previous = {
    prisma: process.env.POSTGRES_PRISMA_URL,
    direct: process.env.POSTGRES_URL_NON_POOLING,
    keys: process.env.PROD_CO_BID_PROPOSAL_TOKEN_KEYS,
    active: process.env.PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION,
  };
  process.env.POSTGRES_PRISMA_URL = database.url;
  process.env.POSTGRES_URL_NON_POOLING = database.url;
  process.env.PROD_CO_BID_PROPOSAL_TOKEN_KEYS = JSON.stringify({
    1: Buffer.alloc(32, 9).toString("base64"),
  });
  process.env.PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION = "1";

  const { PrismaClient } = await import("@prisma/client");
  const direct = new PrismaClient();
  try {
    const tenant = await direct.tenant.create({
      data: { slug: "proposal-a", name: "Proposal Tenant A", status: "ACTIVE" },
    });
    const otherTenant = await direct.tenant.create({
      data: { slug: "proposal-b", name: "Proposal Tenant B", status: "ACTIVE" },
    });
    const client = await direct.client.create({
      data: { tenantId: tenant.id, name: "Synthetic Client" },
    });
    const brief = await direct.brief.create({
      data: {
        tenantId: tenant.id,
        clientId: client.id,
        title: "Synthetic Launch Film",
        rawText: "Synthetic proposal lifecycle fixture.",
        clientName: "Synthetic Client",
      },
    });
    const estimate = await direct.estimate.create({
      data: {
        tenantId: tenant.id,
        clientId: client.id,
        briefId: brief.id,
        title: "Lean launch",
        estimateNumber: "EST-QA-001",
        totalCents: 50_000,
      },
    });
    await direct.estimateLineItem.create({
      data: {
        tenantId: tenant.id,
        estimateId: estimate.id,
        name: "Producer",
        category: "CREW",
        rateType: "DAY",
        unitRateCents: 50_000,
        quantity: 1,
        days: 1,
        lineTotalCents: 50_000,
      },
    });
    const scope = await direct.scopeSnapshot.create({
      data: {
        tenantId: tenant.id,
        briefId: brief.id,
        estimateId: estimate.id,
        version: 1,
        status: "READY",
        payload: {},
        confidence: "medium",
        summary: "One synthetic production day.",
        market: "Dallas",
        projectType: "commercial",
        shootDays: 1,
        assumptions: { create: [{ tenantId: tenant.id, text: "Client supplies approved product.", sortOrder: 0 }] },
        exclusions: { create: [{ tenantId: tenant.id, text: "Paid media is excluded.", sortOrder: 0 }] },
        deliverableMatrix: {
          create: {
            tenantId: tenant.id,
            rows: [{ platform: "youtube", aspect: "16:9", runtime: "30 seconds", language: "English", versions: 1, legalCopy: null }],
          },
        },
      },
    });
    await direct.bidScenario.create({
      data: {
        tenantId: tenant.id,
        briefId: brief.id,
        label: "A",
        title: "Lean launch",
        estimateId: estimate.id,
        totalCents: 50_000,
      },
    });
    await direct.$disconnect();

    const { withTenant } = await import("../../lib/tenant-context");
    const { prisma: scopedPrisma } = await import("../../lib/prisma");
    const { createProposalRevision } = await import("../../lib/prod-co-bid/proposal-revision");
    const { recordProposalDecision } = await import("../../lib/prod-co-bid/proposal-decision");
    const idempotencyKey = "4e5d6f73-8b5c-4e27-a81a-9786e6db31ab";
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const created = await withTenant(
      { tenantId: tenant.id, writable: true },
      () => createProposalRevision({
        tenantId: tenant.id,
        actorUserId: "synthetic-owner",
        briefId: brief.id,
        idempotencyKey,
        termsText: "Synthetic QA terms only.",
        expiresAt,
        productOrigin: "https://bid.example.test",
      }),
    );
    assert.equal(created.replayed, false);
    assert.equal(created.optionCount, 1);

    const replay = await withTenant(
      { tenantId: tenant.id, writable: true },
      () => createProposalRevision({
        tenantId: tenant.id,
        actorUserId: "synthetic-owner",
        briefId: brief.id,
        idempotencyKey,
        termsText: "Synthetic QA terms only.",
        expiresAt,
        productOrigin: "https://bid.example.test",
      }),
    );
    assert.equal(replay.replayed, true);
    assert.equal(replay.revisionId, created.revisionId);

    const rawToken = new URL(created.proposalUrl).pathname.split("/").pop()!;
    const option = await withTenant(
      { tenantId: tenant.id, writable: true },
      () => scopedPrisma.proposalRevisionOption.findFirstOrThrow({
        where: { revisionId: created.revisionId },
      }),
    );
    const decisionKey = "9dc8c219-c0f5-43e4-b2a9-0c28b54c60ca";
    const decision = await recordProposalDecision({
      token: rawToken,
      request: {
        revisionId: created.revisionId,
        contentHash: created.contentHash,
        action: "APPROVE",
        optionId: option.id,
        message: null,
        idempotencyKey: decisionKey,
      },
    });
    assert.equal(decision.replayed, false);
    const decisionReplay = await recordProposalDecision({
      token: rawToken,
      request: {
        revisionId: created.revisionId,
        contentHash: created.contentHash,
        action: "APPROVE",
        optionId: option.id,
        message: null,
        idempotencyKey: decisionKey,
      },
    });
    assert.equal(decisionReplay.replayed, true);

    const stored = await withTenant(
      { tenantId: tenant.id, writable: true },
      () => scopedPrisma.clientDecision.findUniqueOrThrow({
        where: { id: decision.decisionId },
      }),
    );
    assert.equal(stored.tenantId, tenant.id);
    assert.notEqual(stored.tenantId, otherTenant.id);
    assert.equal(stored.briefId, brief.id);
    assert.equal(stored.optionId, option.id);
    assert.equal(scope.tenantId, tenant.id);
    await scopedPrisma.$disconnect();
  } finally {
    await direct.$disconnect();
    await database.stop();
    if (previous.prisma === undefined) delete process.env.POSTGRES_PRISMA_URL;
    else process.env.POSTGRES_PRISMA_URL = previous.prisma;
    if (previous.direct === undefined) delete process.env.POSTGRES_URL_NON_POOLING;
    else process.env.POSTGRES_URL_NON_POOLING = previous.direct;
    if (previous.keys === undefined) delete process.env.PROD_CO_BID_PROPOSAL_TOKEN_KEYS;
    else process.env.PROD_CO_BID_PROPOSAL_TOKEN_KEYS = previous.keys;
    if (previous.active === undefined) delete process.env.PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION;
    else process.env.PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION = previous.active;
  }
});
