import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("Cash position restores GLM's complete GET and POST contract", () => {
  const route = readFileSync("app/api/admin/cash-position/route.ts", "utf8");
  const helper = readFileSync("lib/cash-position.ts", "utf8");

  assert.match(route, /async function GETInner\(/);
  assert.match(route, /const auth = await requireAdminUser\(\)/);
  assert.match(route, /getLatestCashPosition\(\)/);
  assert.match(route, /return NextResponse\.json\(latest \?\? null\)/);
  assert.match(route, /export const GET = withTenantRoute\(GETInner\)/);

  assert.match(route, /balanceCents: z\.number\(\)\.int\(\)/);
  assert.doesNotMatch(route, /nonnegative\(\)/, "GLM records overdrawn cash balances");
  assert.doesNotMatch(route, /\.strict\(\)/, "GLM strips unknown request fields");
  assert.match(helper, /notes: body\.notes\?\.trim\(\) \|\| null/);
  assert.match(helper, /const \{ tenantId \} = requireTenant\(\)/);
  assert.match(route, /logActivity\(/);
  assert.match(route, /Recorded cash position:/);
  assert.match(route, /formatZodError\(error\)/);
  assert.match(route, /export const POST = withTenantRoute\(POSTInner\)/);
});

test("latest cash position and new snapshots cannot cross workspaces", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { getLatestCashPosition, recordCashPosition } = await import(
      "../../lib/cash-position"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "cash-position-a", name: "Cash Position A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "cash-position-b", name: "Cash Position B" },
    });
    await prismaUnsafe.cashPosition.createMany({
      data: [
        {
          tenantId: tenantA.id,
          balanceCents: 125_000,
          source: "manual",
          notes: "older",
          recordedAt: new Date("2026-08-20T12:00:00.000Z"),
        },
        {
          tenantId: tenantA.id,
          balanceCents: 250_000,
          source: "manual",
          notes: "latest",
          recordedAt: new Date("2026-08-21T12:00:00.000Z"),
        },
        {
          tenantId: tenantB.id,
          balanceCents: 9_999_999,
          source: "manual",
          notes: "foreign",
          recordedAt: new Date("2026-08-22T12:00:00.000Z"),
        },
      ],
    });

    await withTenant({ tenantId: tenantA.id }, async () => {
      const latest = await getLatestCashPosition();
      assert.equal(latest?.balanceCents, 250_000);
      assert.equal(latest?.notes, "latest");

      const overdrawn = await recordCashPosition({
        balanceCents: -15_025,
        notes: " overdraft captured ",
      });
      assert.equal(overdrawn.balanceCents, -15_025);
      assert.equal(overdrawn.notes, "overdraft captured");
      assert.equal((await getLatestCashPosition())?.id, overdrawn.id);

      assert.equal(
        await prismaUnsafe.cashPosition.count({
          where: { tenantId: tenantB.id },
        }),
        1,
        "recording in tenant A must not touch tenant B",
      );
    });
  } finally {
    await db.stop();
  }
});
