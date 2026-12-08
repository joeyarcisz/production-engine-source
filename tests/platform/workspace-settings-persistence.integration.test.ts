import assert from "node:assert/strict";
import test from "node:test";
import { startDatabase } from "./helpers/ephemeral-db";

test("workspace settings persistence is atomic, versioned, audited, and tenant-scoped", async (t) => {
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
    const { TenantScopeWriteError } = await import("../../lib/tenant-scope");
    const {
      WorkspaceConflictError,
      persistWorkspaceSettings,
    } = await import("../../lib/workspace-settings-persistence");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "workspace-persist", name: "Old Company" },
    });
    const originalVersion = new Date("2026-01-01T12:00:00.000Z");
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenant.id,
        companyName: "Old Company",
        legalName: "Old Company LLC",
        logoUrl: null,
        primaryColor: "#111111",
        homeMarket: "DFW",
        ianaTimezone: "America/Chicago",
        currency: "USD",
        documentNumberPrefix: "OLD",
        replyToEmail: "old@example.com",
        bccEmail: null,
        mailingAddress: null,
        showPoweredByOnPublicPages: true,
        weekStartsOn: 0,
        payrollBurdenBps: 2500,
        salesTaxBps: 825,
        updatedAt: originalVersion,
      },
    });

    const nextValues = {
      companyName: "Hardened Company",
      legalName: "Hardened Company LLC",
      logoUrl: "https://example.com/workspace-logo.png",
      primaryColor: "#334455",
      homeMarket: "Chicago",
      ianaTimezone: "America/Chicago",
      currency: "USD",
      documentNumberPrefix: "HARDENED",
      replyToEmail: "ops@example.com",
      bccEmail: "archive@example.com",
      mailingAddress: "1 Trinity St, Suite 4, Dallas TX 75201",
      showPoweredByOnPublicPages: false,
    } as const;

    const actor = {
      id: "user_workspace_admin",
      name: "Workspace Admin",
      email: "admin@example.com",
    };

    const result = await withTenant(
      { tenantId: tenant.id, writable: true },
      () =>
        persistWorkspaceSettings({
          actor,
          expectedVersion: originalVersion,
          nextValues,
        }),
    );

    assert.deepEqual(result.changedFields, [
      "companyName",
      "legalName",
      "logoUrl",
      "primaryColor",
      "homeMarket",
      "documentNumberPrefix",
      "replyToEmail",
      "bccEmail",
      "mailingAddress",
      "showPoweredByOnPublicPages",
    ]);
    assert.equal(result.lastChange?.actorEmail, actor.email);

    const [savedTenant, savedConfig, activities] = await Promise.all([
      prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenant.id } }),
      prismaUnsafe.tenantConfig.findUniqueOrThrow({
        where: { tenantId: tenant.id },
      }),
      prismaUnsafe.activity.findMany({
        where: {
          tenantId: tenant.id,
          action: "workspace.settings.updated",
        },
      }),
    ]);
    assert.equal(savedTenant.name, nextValues.companyName);
    assert.equal(savedConfig.companyName, nextValues.companyName);
    assert.equal(savedConfig.weekStartsOn, 0);
    assert.equal(savedConfig.payrollBurdenBps, 2500);
    assert.equal(savedConfig.salesTaxBps, 825);
    assert.equal(activities.length, 1);

    const metadata = activities[0]?.metadata as Record<string, unknown>;
    assert.equal(metadata.actorId, actor.id);
    assert.deepEqual(metadata.changedFields, result.changedFields);
    assert.deepEqual(
      (metadata.before as Record<string, unknown>).companyName,
      "Old Company",
    );
    assert.deepEqual(
      (metadata.after as Record<string, unknown>).companyName,
      nextValues.companyName,
    );

    await assert.rejects(
      withTenant({ tenantId: tenant.id, writable: true }, () =>
        persistWorkspaceSettings({
          actor,
          expectedVersion: originalVersion,
          nextValues: { ...nextValues, companyName: "Stale Overwrite" },
        }),
      ),
      WorkspaceConflictError,
    );

    const afterConflict = await prismaUnsafe.tenantConfig.findUniqueOrThrow({
      where: { tenantId: tenant.id },
    });
    assert.equal(afterConflict.companyName, nextValues.companyName);
    assert.equal(
      await prismaUnsafe.activity.count({
        where: {
          tenantId: tenant.id,
          action: "workspace.settings.updated",
        },
      }),
      1,
    );

    const noChange = await withTenant(
      { tenantId: tenant.id, writable: true },
      () =>
        persistWorkspaceSettings({
          actor,
          expectedVersion: afterConflict.updatedAt,
          nextValues,
        }),
    );
    assert.deepEqual(noChange.changedFields, []);
    assert.equal(noChange.lastChange, null);
    assert.equal(
      await prismaUnsafe.activity.count({
        where: {
          tenantId: tenant.id,
          action: "workspace.settings.updated",
        },
      }),
      1,
    );

    await assert.rejects(
      withTenant({ tenantId: tenant.id, writable: false }, () =>
        persistWorkspaceSettings({
          actor,
          expectedVersion: afterConflict.updatedAt,
          nextValues: { ...nextValues, companyName: "Read-only Overwrite" },
        }),
      ),
      TenantScopeWriteError,
    );
    assert.equal(
      (
        await prismaUnsafe.tenantConfig.findUniqueOrThrow({
          where: { tenantId: tenant.id },
        })
      ).companyName,
      nextValues.companyName,
    );
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // Client never came up.
    }
    await db.stop();
  }
});
