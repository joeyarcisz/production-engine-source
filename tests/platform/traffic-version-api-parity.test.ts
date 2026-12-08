import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("the version detail endpoint restores GLM's complete method contract", () => {
  const route = readFileSync("app/api/traffic/versions/[id]/route.ts", "utf8");

  for (const method of ["GET", "PATCH", "DELETE"]) {
    assert.match(route, new RegExp(`export const ${method} = withTenantRoute\\(${method}Inner\\)`));
  }
  assert.equal((route.match(/await requireAdminUser\(\)/g) ?? []).length, 3);
  assert.doesNotMatch(route, /adminOnly/, "Traffic edits remain shoot-section work");
  assert.doesNotMatch(route, /projectId: z\.string/);
  assert.doesNotMatch(route, /deliverableId: z\.string/);
  assert.match(route, /parentVersionId: z\.string\(\)\.nullable\(\)\.optional\(\)/);
  assert.match(route, /assertRelationTenant\(\s*prisma\.versionVariant/);
  assert.match(route, /namingFieldsChanged/);
  assert.match(route, /logActivity\(/);
  assert.match(route, /deleteTrafficVersion\(id\)/);
});

test("version detail reads and deletes stay tenant-scoped and preserve donor relations", async (t) => {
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
    const { deleteTrafficVersion, getTrafficVersion } = await import(
      "../../lib/traffic-version-detail"
    );

    const actor = await prismaUnsafe.authUser.create({
      data: {
        email: "version-reader@example.test",
        passwordHash: "not-a-login-password",
        name: "Version Reader",
      },
    });
    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "version-detail-a", name: "Version Detail A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "version-detail-b", name: "Version Detail B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });

    async function seedVersion(input: {
      tenantId: string;
      clientId: string;
      label: string;
      parentVersionId?: string;
    }) {
      const project = await prismaUnsafe.project.create({
        data: {
          tenantId: input.tenantId,
          clientId: input.clientId,
          name: `${input.label} Project`,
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
          status: "review",
          parentVersionId: input.parentVersionId,
        },
      });
      return { project, deliverable, version };
    }

    const active = await seedVersion({
      tenantId: tenantA.id,
      clientId: clientA.id,
      label: "Active A",
    });
    const child = await prismaUnsafe.versionVariant.create({
      data: {
        tenantId: tenantA.id,
        projectId: active.project.id,
        deliverableId: active.deliverable.id,
        label: "Child A Version",
        runtimeSeconds: 15,
        aspectRatio: "9x16",
        language: "es-US",
        legalState: "cleared",
        deliveryLane: "paid_social",
        parentVersionId: active.version.id,
      },
    });
    await prismaUnsafe.qCPass.create({
      data: {
        tenantId: tenantA.id,
        versionVariantId: active.version.id,
        round: "finish",
        result: "passed",
      },
    });
    await prismaUnsafe.legalCopyVariant.create({
      data: {
        tenantId: tenantA.id,
        versionVariantId: active.version.id,
        label: "Approved",
        bodyText: "Terms apply.",
        approvedByUserId: actor.id,
      },
    });
    const pkg = await prismaUnsafe.trafficPackage.create({
      data: {
        tenantId: tenantA.id,
        versionVariantId: active.version.id,
        destination: "Network",
      },
    });
    await prismaUnsafe.deliveryReceipt.create({
      data: {
        tenantId: tenantA.id,
        trafficPackageId: pkg.id,
        destination: "Network",
        confirmationToken: "CONFIRM-A",
        confirmationSource: "platform_ui",
      },
    });
    await prismaUnsafe.localizationVariant.create({
      data: {
        tenantId: tenantA.id,
        versionVariantId: active.version.id,
        language: "es-US",
        kind: "subtitle",
      },
    });
    const foreign = await seedVersion({
      tenantId: tenantB.id,
      clientId: clientB.id,
      label: "Foreign B",
    });
    const deletable = await seedVersion({
      tenantId: tenantA.id,
      clientId: clientA.id,
      label: "Delete A",
    });
    await prismaUnsafe.versionVariant.create({
      data: {
        tenantId: tenantA.id,
        projectId: deletable.project.id,
        deliverableId: deletable.deliverable.id,
        label: "Delete A Sibling",
        runtimeSeconds: 30,
        aspectRatio: "16x9",
        language: "en-US",
        legalState: "cleared",
        deliveryLane: "broadcast",
        status: "releasesafe",
      },
    });

    await withTenant({ tenantId: tenantA.id }, async () => {
      const detail = await getTrafficVersion(active.version.id);
      assert.ok(detail);
      assert.deepEqual(detail.project, {
        id: active.project.id,
        title: "Active A Project",
      });
      assert.deepEqual(detail.childVersions, [
        { id: child.id, label: child.label, versionTag: "v01", status: "wip" },
      ]);
      assert.deepEqual(detail.legalCopies[0]?.approvedByUser, {
        id: actor.id,
        name: "Version Reader",
      });
      assert.equal(detail.trafficPackages[0]?._count.deliveryReceipts, 1);
      assert.equal(detail.qcPasses.length, 1);
      assert.equal(detail.localizations.length, 1);

      assert.equal(await getTrafficVersion(foreign.version.id), null);
      assert.equal(await deleteTrafficVersion(foreign.version.id), null);

      const deleted = await deleteTrafficVersion(deletable.version.id);
      assert.equal(deleted?.id, deletable.version.id);
      assert.equal(
        await prismaUnsafe.versionVariant.findUnique({
          where: { id: deletable.version.id },
        }),
        null,
      );
      assert.equal(
        (
          await prismaUnsafe.deliverable.findUniqueOrThrow({
            where: { id: deletable.deliverable.id },
          })
        ).status,
        "APPROVED",
      );
    });
  } finally {
    await db.stop();
  }
});
