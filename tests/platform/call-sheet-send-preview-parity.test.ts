import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("Call Sheet send exposes GLM's read-only dry-run contract", () => {
  const route = readFileSync(
    "app/api/production/callsheets/[id]/send/route.ts",
    "utf8",
  );
  const helper = readFileSync("lib/call-sheet-send-preview.ts", "utf8");

  assert.match(route, /async function GET_inner\(/);
  assert.match(route, /const denied = await authorizeRequest\(\)/);
  assert.match(route, /getCallSheetSendPreview\(id\)/);
  assert.match(route, /\{ error: "Not found" \}, \{ status: 404 \}/);
  assert.match(route, /GET \/api\/production\/callsheets\/\[id\]\/send/);
  assert.match(route, /export const GET = withTenantRoute\(GET_inner\)/);

  assert.match(helper, /CALL_SHEET_RECIPIENT_SOURCE_INCLUDE/);
  assert.match(helper, /deriveRecipients\(callSheet\)/);
  assert.match(helper, /source: recipient\.sourceLabel/);
  assert.match(helper, /call: formatCallTime\(recipient\.personalCall\)/);
});

test("Call Sheet send preview dedupes recipients without writes or tenant leaks", async (t) => {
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
    const { getCallSheetSendPreview } = await import(
      "../../lib/call-sheet-send-preview"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "call-sheet-preview-a", name: "Call Sheet Preview A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "call-sheet-preview-b", name: "Call Sheet Preview B" },
    });
    const makeSheet = async (tenantId: string, suffix: string) => {
      const client = await prismaUnsafe.client.create({
        data: { tenantId, name: `Preview Client ${suffix}` },
      });
      const project = await prismaUnsafe.project.create({
        data: { tenantId, clientId: client.id, name: `Preview Project ${suffix}` },
      });
      return prismaUnsafe.callSheet.create({
        data: {
          tenantId,
          projectId: project.id,
          shootDate: new Date("2026-09-01T12:00:00.000Z"),
          callTime: "07:00",
        },
      });
    };
    const sheetA = await makeSheet(tenantA.id, "A");
    const sheetB = await makeSheet(tenantB.id, "B");
    await prismaUnsafe.callSheetKeyContact.createMany({
      data: [
        {
          tenantId: tenantA.id,
          callSheetId: sheetA.id,
          sortOrder: 0,
          role: "Producer",
          name: "First Snapshot",
          email: "Crew@Example.com",
        },
        {
          tenantId: tenantA.id,
          callSheetId: sheetA.id,
          sortOrder: 1,
          role: "Client",
          name: "Final Snapshot",
          email: "crew@example.com",
        },
        {
          tenantId: tenantA.id,
          callSheetId: sheetA.id,
          sortOrder: 2,
          role: "Medic",
          name: "No Email",
          email: null,
        },
        {
          tenantId: tenantB.id,
          callSheetId: sheetB.id,
          sortOrder: 0,
          role: "Foreign",
          name: "Foreign Recipient",
          email: "foreign@example.com",
        },
      ],
    });

    const asA = (callSheetId: string) =>
      withTenant({ tenantId: tenantA.id }, () =>
        getCallSheetSendPreview(callSheetId),
      );

    const beforeLedger = await prismaUnsafe.callSheetRecipient.count();
    assert.deepEqual(await asA(sheetA.id), {
      recipients: [
        {
          name: "Final Snapshot",
          email: "crew@example.com",
          source: "Client",
          call: "7:00 AM",
        },
      ],
      skipped: 1,
    });
    assert.equal(await asA(sheetB.id), null);
    assert.equal(await asA("missing-call-sheet"), null);
    assert.equal(
      await prismaUnsafe.callSheetRecipient.count(),
      beforeLedger,
      "GET must not synchronize or mutate the delivery ledger",
    );
  } finally {
    await db.stop();
  }
});
