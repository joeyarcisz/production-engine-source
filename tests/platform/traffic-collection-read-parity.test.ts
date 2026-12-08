import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const COLLECTIONS = [
  "asset-identifiers",
  "legal-copy",
  "localizations",
  "packages",
  "qc-passes",
  "receipts",
  "rights-windows",
] as const;

test("the seven donor Traffic collection GETs use the tenant and section-auth seams", () => {
  for (const collection of COLLECTIONS) {
    const route = readFileSync(
      `app/api/traffic/${collection}/route.ts`,
      "utf8",
    );
    assert.match(route, /async function GETInner\(request: Request\)/);
    assert.match(route, /const auth = await requireAdminUser\(\)/);
    assert.doesNotMatch(
      route,
      /GETInner[\s\S]*?adminOnly/,
      `${collection} is shoot-section work under Production Engine's allowed auth seam`,
    );
    assert.match(route, /export const GET = withTenantRoute\(GETInner\)/);
    assert.match(route, /\{ error: "Server error" \}, \{ status: 500 \}/);
  }
});

test("the collection query contract retains donor filters, joins, ordering, and caps", () => {
  const source = readFileSync("lib/traffic-collection-reads.ts", "utf8");
  for (const query of [
    "listAssetIdentifiers",
    "listLegalCopy",
    "listLocalizations",
    "listTrafficPackages",
    "listQCPasses",
    "listDeliveryReceipts",
    "listRightsWindows",
  ]) {
    assert.match(source, new RegExp(`function ${query}`));
  }
  assert.equal((source.match(/take: 200/g) ?? []).length, 7);
  assert.equal((source.match(/deletedAt: null/g) ?? []).length, 7);
  assert.match(source, /orderBy: \{ createdAt: "desc" \}/);
  assert.match(source, /orderBy: \{ deliveredAt: "desc" \}/);
  assert.match(source, /orderBy: \{ endsAt: "asc" \}/);
  assert.match(source, /expirationEvents: \{ orderBy: \{ daysBefore: "asc" \} \}/);
  assert.match(source, /approvedByUser:/);
  assert.match(source, /reviewerUser:/);
  assert.match(source, /deliveredByUser:/);
  assert.match(source, /project: \{ id: project\.id, title: project\.name \}/);
});

test("Traffic collection reads exclude deleted and foreign projects and preserve donor wire fields", async (t) => {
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
    const reads = await import("../../lib/traffic-collection-reads");

    const actor = await prismaUnsafe.authUser.create({
      data: {
        email: "traffic-reader@example.test",
        passwordHash: "not-a-login-password",
        name: "Traffic Reader",
      },
    });
    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "traffic-read-a", name: "Traffic Read A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "traffic-read-b", name: "Traffic Read B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });

    async function seedChain(input: {
      tenantId: string;
      clientId: string;
      label: string;
      deleted?: boolean;
    }) {
      const project = await prismaUnsafe.project.create({
        data: {
          tenantId: input.tenantId,
          clientId: input.clientId,
          name: `${input.label} Project`,
          deletedAt: input.deleted ? new Date("2026-08-01T00:00:00.000Z") : null,
        },
      });
      const deliverable = await prismaUnsafe.deliverable.create({
        data: {
          tenantId: input.tenantId,
          projectId: project.id,
          title: `${input.label} Deliverable`,
        },
      });
      const version = await prismaUnsafe.versionVariant.create({
        data: {
          tenantId: input.tenantId,
          projectId: project.id,
          deliverableId: deliverable.id,
          label: `${input.label} Version`,
          runtimeSeconds: 30,
          aspectRatio: "16x9",
          language: "en-US",
          legalState: "cleared",
          deliveryLane: "broadcast",
          status: "releasesafe",
        },
      });
      await prismaUnsafe.assetIdentifier.create({
        data: {
          tenantId: input.tenantId,
          deliverableId: deliverable.id,
          kind: "Ad-ID",
          value: `${input.label}-ADID`,
        },
      });
      await prismaUnsafe.legalCopyVariant.create({
        data: {
          tenantId: input.tenantId,
          versionVariantId: version.id,
          label: `${input.label} Legal`,
          bodyText: "Offer terms apply.",
          approvedByUserId: actor.id,
        },
      });
      await prismaUnsafe.localizationVariant.create({
        data: {
          tenantId: input.tenantId,
          versionVariantId: version.id,
          language: "es-US",
          kind: "subtitle",
        },
      });
      const pkg = await prismaUnsafe.trafficPackage.create({
        data: {
          tenantId: input.tenantId,
          versionVariantId: version.id,
          destination: "Network",
        },
      });
      await prismaUnsafe.qCPass.create({
        data: {
          tenantId: input.tenantId,
          versionVariantId: version.id,
          round: "finish",
          result: "passed",
          reviewerUserId: actor.id,
        },
      });
      await prismaUnsafe.deliveryReceipt.create({
        data: {
          tenantId: input.tenantId,
          trafficPackageId: pkg.id,
          destination: "Network",
          confirmationToken: `${input.label}-CONFIRM`,
          confirmationSource: "platform_ui",
          deliveredAt: new Date("2026-08-20T12:00:00.000Z"),
          deliveredByUserId: actor.id,
        },
      });
      const window = await prismaUnsafe.rightsWindow.create({
        data: {
          tenantId: input.tenantId,
          projectId: project.id,
          deliverableId: deliverable.id,
          mediaScope: "Broadcast",
          territory: "US",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          endsAt: new Date("2027-01-01T00:00:00.000Z"),
        },
      });
      await prismaUnsafe.expirationEvent.createMany({
        data: [60, 7, 30].map((daysBefore) => ({
          tenantId: input.tenantId,
          rightsWindowId: window.id,
          daysBefore,
        })),
      });
      return { project, deliverable, version, pkg };
    }

    const active = await seedChain({
      tenantId: tenantA.id,
      clientId: clientA.id,
      label: "Active A",
    });
    await seedChain({
      tenantId: tenantA.id,
      clientId: clientA.id,
      label: "Deleted A",
      deleted: true,
    });
    await seedChain({
      tenantId: tenantB.id,
      clientId: clientB.id,
      label: "Foreign B",
    });

    await withTenant({ tenantId: tenantA.id }, async () => {
      const identifiers = await reads.listAssetIdentifiers({ kind: "Ad-ID" });
      assert.equal(identifiers.length, 1);
      assert.equal(identifiers[0]?.deliverable.projectId, active.project.id);

      const legal = await reads.listLegalCopy({
        versionVariantId: active.version.id,
      });
      assert.equal(legal.length, 1);
      assert.deepEqual(legal[0]?.approvedByUser, {
        id: actor.id,
        name: "Traffic Reader",
      });

      assert.equal((await reads.listLocalizations({})).length, 1);

      const packages = await reads.listTrafficPackages({ destination: "Network" });
      assert.equal(packages.length, 1);
      assert.equal(packages[0]?._count.deliveryReceipts, 1);
      assert.equal(packages[0]?.versionVariant.projectId, active.project.id);

      const qc = await reads.listQCPasses({
        round: "finish",
        result: "passed",
        since: "2026-01-01T00:00:00.000Z",
      });
      assert.equal(qc.length, 1);
      assert.deepEqual(qc[0]?.reviewerUser, {
        id: actor.id,
        name: "Traffic Reader",
      });

      const receipts = await reads.listDeliveryReceipts({
        trafficPackageId: active.pkg.id,
        since: "2026-08-01T00:00:00.000Z",
      });
      assert.equal(receipts.length, 1);
      assert.deepEqual(receipts[0]?.deliveredByUser, {
        id: actor.id,
        name: "Traffic Reader",
      });

      const windows = await reads.listRightsWindows({
        active: true,
        now: new Date("2026-08-23T12:00:00.000Z"),
      });
      assert.equal(windows.length, 1);
      assert.deepEqual(windows[0]?.project, {
        id: active.project.id,
        title: "Active A Project",
      });
      assert.deepEqual(
        windows[0]?.expirationEvents.map((event) => event.daysBefore),
        [7, 30, 60],
      );
    });
  } finally {
    await db.stop();
  }
});
