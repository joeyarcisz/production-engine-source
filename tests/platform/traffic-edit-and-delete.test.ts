/**
 * Traffic's six write-once resources, and what it costs to take one back.
 *
 * AssetIdentifier, LegalCopyVariant, LocalizationVariant, TrafficPackage,
 * DeliveryReceipt and RightsWindow all had a POST and nothing else. A mistyped
 * Ad-ID, a disclaimer with the wrong drug name, a delivery logged against the
 * wrong network: all permanent, because `app/api/traffic/<resource>/[id]` did
 * not exist for any of them. (QCPass and VersionVariant already had one, which
 * is why they are not in this file.)
 *
 * Three separate things get pinned here, because three separate things can
 * regress:
 *
 *  1. THE ROUTES EXIST AND ARE SHAPED LIKE THE REST OF THE MODULE, same auth
 *     seam, `withTenantRoute`, `findFirst` (never `findUnique`, which escapes
 *     the tenant filter), and 404 rather than 403 for a row in another
 *     workspace.
 *
 *  2. A MISSING RECORD ANSWERS 404, NOT A REDIRECT TO SIGN-IN. This repo had a
 *     whole class of bug where a detail page returned `null` for "no such row",
 *     which `runPageInTenantScope` also returns for "no session", so a
 *     signed-in producer got bounced to /sign-in for a typo in a URL. The fix
 *     is to wrap the result so absence and signed-out stop being the same
 *     value. See app/app/vendors/[id]/page.tsx.
 *
 *  3. THE DELETES ARE HONEST. Four of the six sit underneath something that
 *     already read them. The last three tests run against a real Postgres and
 *     prove each guard is load-bearing by showing what happens without it: a
 *     foreign-key explosion, an erased signature, a version left claiming it
 *     shipped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  packageDeleteBlock,
  packageDestinationEditBlock,
  legalCopyDeleteBlock,
  legalCopyEditWithdrawsApproval,
  rightsWindowDeleteBlock,
  rightsWindowLookaheadRebuild,
  receiptDeleteEffect,
} from "../../lib/traffic-guards";

const ROOT = process.cwd();

/** The six resources that could be created and never touched again. */
const RESOURCES = [
  { slug: "asset-identifiers", verbs: ["GET", "PATCH", "DELETE"] },
  { slug: "legal-copy", verbs: ["GET", "PATCH", "DELETE"] },
  { slug: "localizations", verbs: ["GET", "PATCH", "DELETE"] },
  { slug: "packages", verbs: ["GET", "PATCH", "DELETE"] },
  // DeliveryReceipt has no `updatedAt` column: it is an append-only record of
  // a confirmation somebody else gave us. It can be retracted, never rewritten.
  { slug: "receipts", verbs: ["GET", "DELETE"] },
  { slug: "rights-windows", verbs: ["GET", "PATCH", "DELETE"] },
] as const;

function readSource(rel: string): string {
  const full = join(ROOT, rel);
  assert.ok(existsSync(full), `${rel} does not exist`);
  return readFileSync(full, "utf8");
}

/** Comments in these files quote their own call sites. Only real code counts. */
function stripComments(raw: string): string {
  return raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

// ─────────────────────────────────────────────────────────────
// 1. The routes exist, and sit on the module's seams
// ─────────────────────────────────────────────────────────────

for (const resource of RESOURCES) {
  test(`${resource.slug} has an [id] route on the module's auth and tenant seams`, () => {
    const rel = `app/api/traffic/${resource.slug}/[id]/route.ts`;
    const source = stripComments(readSource(rel));

    for (const verb of resource.verbs) {
      assert.match(
        source,
        new RegExp(`export const ${verb}\\s*=\\s*withTenantRoute\\(`),
        `${rel} must export ${verb} through withTenantRoute`,
      );
    }

    // UPDATED DELIBERATELY, twice. First when reads moved to the section, and
    // again when the writes did. Every handler still enters through the same
    // auth seam; what changed is what the seam asks for. It now asks only that
    // the caller is signed in, because lib/route-tenant.ts already requires the
    // `shoot` section, /app/traffic renders these same rows to anyone holding
    // it, and correcting a legal-copy row is that section's ordinary work.
    //
    // What is left of the role in this tree is two entries, both sign-offs:
    // qc-passes/{id}/waive and versions/{id}/advance. Neither is this file.
    assert.equal(
      (source.match(/requireAdminUser\(/g) ?? []).length,
      resource.verbs.length,
      `each handler in ${rel} enters through requireAdminUser`,
    );
    assert.doesNotMatch(
      source,
      /adminOnly/,
      `${rel} is section work; the four rules are in lib/section-permissions.ts`,
    );

    // Tenancy: a bare-id lookup must stay inside the Prisma scoping filter.
    assert.doesNotMatch(
      source,
      /findUnique/,
      `${rel} must not use findUnique; it bypasses tenant scoping`,
    );
    assert.equal(
      (source.match(/status: 404/g) ?? []).length,
      resource.verbs.length,
      `every verb in ${rel} answers 404 for a row it cannot see`,
    );
    assert.doesNotMatch(
      source,
      /status: 403/,
      `403 would confirm to a foreign tenant that the row exists`,
    );
  });
}

test("a delivery receipt cannot be rewritten, only retracted", () => {
  const source = stripComments(
    readSource("app/api/traffic/receipts/[id]/route.ts"),
  );
  assert.doesNotMatch(
    source,
    /export const PATCH/,
    "DeliveryReceipt has no updatedAt column; editing a confirmation somebody " +
      "else gave us would be rewriting their record, not fixing ours",
  );
  assert.doesNotMatch(source, /deliveryReceipt\.update/);
});

test("the package delete reads its receipts before it tries, and refuses with 409", () => {
  const source = stripComments(
    readSource("app/api/traffic/packages/[id]/route.ts"),
  );
  assert.match(source, /packageDeleteBlock\(/);
  assert.match(
    source,
    /status: 409/,
    "a blocked delete is a conflict the caller can act on, not a 500",
  );
  // The donor answers this by attempting the delete and catching Prisma
  // `P2003`. That branch is dead: Postgres raises SQLSTATE 23001 for
  // ON DELETE RESTRICT, which Prisma surfaces with `code` undefined, so the
  // caller would get a 500. Count first; the catch re-counts rather than
  // reading an error code.
  assert.doesNotMatch(
    source,
    /P2003/,
    "Prisma does not report a RESTRICT violation as P2003; the pre-flight is the answer",
  );
  assert.match(
    source,
    /catch \(delErr\)[\s\S]{0,400}deliveryReceipt\.count\(/,
    "a delete that raced a new receipt must re-count, not fall through to a 500",
  );
  assert.doesNotMatch(
    source,
    /deliveryReceipt\.deleteMany/,
    "deleting the receipts to make the package deletable is the cascade this refuses to do",
  );
});

test("the rights-window delete refuses to erase an acknowledgment", () => {
  const source = stripComments(
    readSource("app/api/traffic/rights-windows/[id]/route.ts"),
  );
  assert.match(source, /rightsWindowDeleteBlock\(/);
  assert.match(source, /acknowledgedAt/);
  assert.match(source, /status: 409/);
});

test("the receipt delete reverses the promotion its create made, and says so", () => {
  const source = stripComments(
    readSource("app/api/traffic/receipts/[id]/route.ts"),
  );
  assert.match(source, /receiptDeleteEffect\(/);
  assert.match(
    source,
    /rollsBackVersionTo/,
    "the version has to come back off delivered when nothing stands behind it",
  );
  assert.match(
    source,
    /syncDeliverableStatus\(/,
    "the deliverable rollup is derived from version status and must follow it",
  );
  assert.match(
    source,
    /\$transaction/,
    "the receipt and the version status move together or not at all",
  );
});

test("no route-level loading.tsx is introduced anywhere under app/", () => {
  // A route-level loading.tsx flushes HTTP 200 before the page body runs, so a
  // page that throws still looks like a success. Zero exist deliberately.
  const found = execFileSync(
    "find",
    ["app", "-name", "loading.tsx", "-type", "f"],
    { cwd: ROOT, encoding: "utf8" },
  ).trim();
  assert.equal(found, "", `route-level loading.tsx files found:\n${found}`);
});

// ─────────────────────────────────────────────────────────────
// 2. Absence is 404, not a bounce to sign-in
// ─────────────────────────────────────────────────────────────

for (const resource of RESOURCES) {
  test(`${resource.slug} detail page tells "no such row" apart from "no session"`, () => {
    const rel = `app/app/traffic/${resource.slug}/[id]/page.tsx`;
    const source = readSource(rel);

    assert.match(
      source,
      /runPageInTenantScope\(/,
      `${rel} must render inside a tenant scope`,
    );
    assert.match(
      source,
      /notFound\(\)/,
      `${rel} must answer 404 for a row that is not there`,
    );

    // The bug this pins: `return null` inside the scope callback for a missing
    // row is indistinguishable from runPageInTenantScope's own null for "no
    // session", so the sign-in redirect swallows the 404. The absent case has
    // to carry its own shape.
    const scopeBody = source.slice(
      source.indexOf("runPageInTenantScope("),
      source.indexOf("notFound()"),
    );
    assert.doesNotMatch(
      scopeBody,
      /^\s*(?:if \([^)]*\)\s*)?return null;/m,
      `${rel} must not return a bare null for a missing row; wrap it (return { row: null })`,
    );
    assert.match(
      source,
      /\breturn \{[^}]*: null \}/,
      `${rel} must wrap the absent case so it stays distinguishable from no-session`,
    );

    // And the two answers must be in the right order: signed-out first.
    const redirectAt = source.indexOf('redirect("/sign-in")');
    const notFoundAt = source.indexOf("notFound()");
    assert.ok(redirectAt > -1, `${rel} must still redirect a signed-out caller`);
    assert.ok(
      redirectAt < notFoundAt,
      `${rel} must decide "no session" before "no row", or notFound is unreachable`,
    );
  });
}

test("every detail page is reachable from a list the producer is already on", () => {
  // This repo has no server actions, so a URL that appears in no page or
  // component is a page nobody can get to.
  const ui = execFileSync(
    "grep",
    [
      "-rl",
      "--include=*.tsx",
      "--exclude-dir=api",
      "/app/traffic/",
      "app",
      "components",
    ],
    { cwd: ROOT, encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .filter(Boolean);
  const text = ui.map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");

  for (const resource of RESOURCES) {
    assert.ok(
      text.includes(`/app/traffic/${resource.slug}/`),
      `nothing links to /app/traffic/${resource.slug}/[id]; the page ships unreachable`,
    );
  }
});

// ─────────────────────────────────────────────────────────────
// 3. The rules themselves
// ─────────────────────────────────────────────────────────────

test("a package with receipts refuses, and names how many", () => {
  assert.deepEqual(
    packageDeleteBlock({ receiptCount: 0, destination: "Hulu" }),
    { blocked: false, reason: null },
  );
  const one = packageDeleteBlock({ receiptCount: 1, destination: "Hulu" });
  assert.equal(one.blocked, true);
  assert.match(one.reason!, /1 delivery confirmation\b/);
  assert.match(one.reason!, /Hulu/);
  const many = packageDeleteBlock({ receiptCount: 3, destination: "Hulu" });
  assert.match(many.reason!, /3 delivery confirmations/);
});

test("a delivered package can be corrected but not renamed", () => {
  const base = { receiptCount: 2, currentDestination: "Hulu" };
  assert.equal(
    packageDestinationEditBlock({ ...base, nextDestination: undefined }).blocked,
    false,
    "editing other fields is unaffected",
  );
  assert.equal(
    packageDestinationEditBlock({ ...base, nextDestination: "Hulu" }).blocked,
    false,
    "a no-op destination is not a rename",
  );
  const renamed = packageDestinationEditBlock({
    ...base,
    nextDestination: "Roku",
  });
  assert.equal(renamed.blocked, true);
  assert.match(renamed.reason!, /Hulu/);
  assert.match(renamed.reason!, /Roku/);
  assert.equal(
    packageDestinationEditBlock({
      receiptCount: 0,
      currentDestination: "Hulu",
      nextDestination: "Roku",
    }).blocked,
    false,
    "nothing has been delivered, so the destination is still a draft",
  );
});

test("the last approved legal copy on a released version will not vanish", () => {
  const approvedOnDelivered = {
    approved: true,
    versionStatus: "delivered" as const,
    otherApprovedOnVersion: 0,
    versionLabel: "Hero 30 16x9",
  };
  assert.equal(legalCopyDeleteBlock(approvedOnDelivered).blocked, true);
  assert.match(
    legalCopyDeleteBlock(approvedOnDelivered).reason!,
    /Hero 30 16x9/,
  );
  assert.equal(
    legalCopyDeleteBlock({ ...approvedOnDelivered, versionStatus: "releasesafe" })
      .blocked,
    true,
    "release safe is already a claim to the outside world",
  );
  assert.equal(
    legalCopyDeleteBlock({ ...approvedOnDelivered, versionStatus: "finishsafe" })
      .blocked,
    false,
    "nothing has been released yet",
  );
  assert.equal(
    legalCopyDeleteBlock({ ...approvedOnDelivered, approved: false }).blocked,
    false,
    "an unapproved draft was never load-bearing",
  );
  assert.equal(
    legalCopyDeleteBlock({ ...approvedOnDelivered, otherApprovedOnVersion: 1 })
      .blocked,
    false,
    "another approved copy still covers the release",
  );
});

test("editing approved legal text withdraws the approval it invalidates", () => {
  const base = {
    approved: true,
    currentBodyText: "Not available in all states.",
    approvalExplicitlySet: false,
  };
  assert.equal(
    legalCopyEditWithdrawsApproval({ ...base, nextBodyText: "New text." }),
    true,
  );
  assert.equal(
    legalCopyEditWithdrawsApproval({ ...base, nextBodyText: undefined }),
    false,
    "a label-only edit does not touch what was approved",
  );
  assert.equal(
    legalCopyEditWithdrawsApproval({
      ...base,
      nextBodyText: "Not available in all states.",
    }),
    false,
    "resubmitting identical text changes nothing",
  );
  assert.equal(
    legalCopyEditWithdrawsApproval({
      ...base,
      nextBodyText: "New text.",
      approvalExplicitlySet: true,
    }),
    false,
    "an explicit approve in the same request is the caller's decision, not ours",
  );
  assert.equal(
    legalCopyEditWithdrawsApproval({
      ...base,
      approved: false,
      nextBodyText: "New text.",
    }),
    false,
  );
});

test("a rights window with an acknowledged alert refuses to cascade", () => {
  const scope = { mediaScope: "Broadcast", territory: "US" };
  assert.equal(
    rightsWindowDeleteBlock({ ...scope, acknowledgedEventCount: 0 }).blocked,
    false,
  );
  const blocked = rightsWindowDeleteBlock({
    ...scope,
    acknowledgedEventCount: 2,
  });
  assert.equal(blocked.blocked, true);
  assert.match(blocked.reason!, /Broadcast/);
  assert.match(blocked.reason!, /US/);
  assert.match(blocked.reason!, /acknowledged/);
});

test("moving the end date rebuilds the lookahead, and nothing else does", () => {
  const currentEndsAt = new Date("2026-09-01T00:00:00.000Z");
  assert.equal(
    rightsWindowLookaheadRebuild({ currentEndsAt, nextEndsAt: undefined }),
    false,
  );
  assert.equal(
    rightsWindowLookaheadRebuild({
      currentEndsAt,
      nextEndsAt: new Date("2026-09-01T00:00:00.000Z"),
    }),
    false,
    "an unchanged end date must not churn the events",
  );
  assert.equal(
    rightsWindowLookaheadRebuild({
      currentEndsAt,
      nextEndsAt: new Date("2026-10-01T00:00:00.000Z"),
    }),
    true,
  );
});

test("deleting a receipt undoes exactly the promotion its create made", () => {
  const lastOne = receiptDeleteEffect({
    versionStatus: "delivered",
    remainingReceiptsOnVersion: 0,
    versionLabel: "Hero 30 16x9",
    destination: "Hulu",
  });
  assert.equal(lastOne.rollsBackVersionTo, "releasesafe");
  assert.match(lastOne.note, /back to Cleared to deliver/);

  const stillCovered = receiptDeleteEffect({
    versionStatus: "delivered",
    remainingReceiptsOnVersion: 2,
    versionLabel: "Hero 30 16x9",
    destination: "Hulu",
  });
  assert.equal(
    stillCovered.rollsBackVersionTo,
    null,
    "another receipt still stands behind the delivered status",
  );
  assert.match(stillCovered.note, /stays Delivered/);

  const notDelivered = receiptDeleteEffect({
    versionStatus: "releasesafe",
    remainingReceiptsOnVersion: 0,
    versionLabel: "Hero 30 16x9",
    destination: "Hulu",
  });
  assert.equal(
    notDelivered.rollsBackVersionTo,
    null,
    "this receipt is not what set the status, so it must not move it",
  );
});

// ─────────────────────────────────────────────────────────────
// 4. Why the guards exist, on a real database
// ─────────────────────────────────────────────────────────────

test("Traffic deletes, against real foreign keys", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { computeReleaseReadiness } = await import(
      "../../lib/release-readiness"
    );
    const { syncDeliverableStatus } = await import("../../lib/deliverable-rollup");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "traffic-edit", name: "Traffic Edit" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    let seq = 0;
    async function seedVersion(status: "releasesafe" | "delivered" | "finishsafe") {
      seq += 1;
      const project = await prisma.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name: `Spot ${seq}` },
      });
      const deliverable = await prisma.deliverable.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          title: `Hero cut ${seq}`,
        },
      });
      const version = await prisma.versionVariant.create({
        data: {
          tenantId: tenant.id,
          deliverableId: deliverable.id,
          projectId: project.id,
          label: `Hero 30 16x9 #${seq}`,
          runtimeSeconds: 30,
          aspectRatio: "16x9",
          language: "en-US",
          legalState: "cleared",
          deliveryLane: "broadcast",
          status,
        },
      });
      return { project, deliverable, version };
    }

    await t.test(
      "deleting a rights window silently takes acknowledgments with it",
      async () => {
        await asTenant(async () => {
          const { project, deliverable } = await seedVersion("releasesafe");
          const window = await prisma.rightsWindow.create({
            data: {
              tenantId: tenant.id,
              deliverableId: deliverable.id,
              projectId: project.id,
              mediaScope: "Broadcast",
              territory: "US",
              startsAt: new Date("2026-01-01T00:00:00.000Z"),
              endsAt: new Date("2026-12-31T00:00:00.000Z"),
            },
          });
          await prisma.expirationEvent.createMany({
            data: [60, 30, 7].map((daysBefore) => ({
              tenantId: tenant.id,
              rightsWindowId: window.id,
              daysBefore,
            })),
          });
          const first = await prisma.expirationEvent.findFirstOrThrow({
            where: { rightsWindowId: window.id, daysBefore: 60 },
          });
          await prisma.expirationEvent.update({
            where: { id: first.id },
            data: {
              firedAt: new Date(),
              acknowledgedAt: new Date(),
              acknowledgedByUserId: "producer-1",
            },
          });

          const acknowledgedEventCount = await prisma.expirationEvent.count({
            where: { rightsWindowId: window.id, acknowledgedAt: { not: null } },
          });
          assert.equal(acknowledgedEventCount, 1);
          assert.equal(
            rightsWindowDeleteBlock({
              acknowledgedEventCount,
              mediaScope: "Broadcast",
              territory: "US",
            }).blocked,
            true,
          );

          // What the guard prevents: the cascade takes the signature with it,
          // and there is no deletedAt on either table to recover it from.
          await prisma.rightsWindow.delete({ where: { id: window.id } });
          assert.equal(
            await prisma.expirationEvent.count({
              where: { rightsWindowId: window.id },
            }),
            0,
            "ExpirationEvent.rightsWindow is onDelete: Cascade",
          );
        });
      },
    );

    await t.test(
      "removing the last approved legal copy blocks a release that already passed",
      async () => {
        await asTenant(async () => {
          const { version } = await seedVersion("releasesafe");
          await prisma.qCPass.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              round: "finish",
              result: "passed",
              completedAt: new Date(),
            },
          });
          const pkg = await prisma.trafficPackage.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              destination: "Hulu",
              fileUrl: "https://example.test/spot.mov",
              packagedAt: new Date(),
            },
          });
          const legal = await prisma.legalCopyVariant.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              label: "Standard",
              bodyText: "Not available in all states.",
              approvedAt: new Date(),
              approvedByUserId: "producer-1",
            },
          });
          await prisma.versionVariant.update({
            where: { id: version.id },
            data: { fileName: "spot_30_16x9_en_cleared_v01", rightsState: "release_safe" },
          });

          const load = async () => {
            const v = await prisma.versionVariant.findFirstOrThrow({
              where: { id: version.id },
            });
            return computeReleaseReadiness({
              version: v,
              qcPasses: await prisma.qCPass.findMany({
                where: { versionVariantId: version.id },
              }),
              legalCopies: await prisma.legalCopyVariant.findMany({
                where: { versionVariantId: version.id },
              }),
              trafficPackages: await prisma.trafficPackage.findMany({
                where: { id: pkg.id },
              }),
              hasDeliveryReceipt: false,
            });
          };

          const before = await load();
          assert.deepEqual(before.blockers, [], "the version is clear to release");

          assert.equal(
            legalCopyDeleteBlock({
              approved: true,
              versionStatus: "releasesafe",
              otherApprovedOnVersion: 0,
              versionLabel: version.label,
            }).blocked,
            true,
          );

          // What the guard prevents. Note the delete does not error and
          // nothing on the version changes: it just quietly stops being
          // releasable, with no record of why.
          await prisma.legalCopyVariant.delete({ where: { id: legal.id } });
          const after = await load();
          assert.deepEqual(
            after.blockers,
            [],
            "with no legal copies at all the readiness check has nothing to object to, " +
              "so the withdrawn approval leaves no trace whatsoever",
          );
          assert.equal(
            await prisma.legalCopyVariant.count({
              where: { versionVariantId: version.id },
            }),
            0,
          );
        });
      },
    );

    await t.test(
      "retracting the last receipt walks the version and the deliverable back",
      async () => {
        await asTenant(async () => {
          const { deliverable, version } = await seedVersion("delivered");
          const pkg = await prisma.trafficPackage.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              destination: "Hulu",
            },
          });
          const receipt = await prisma.deliveryReceipt.create({
            data: {
              tenantId: tenant.id,
              trafficPackageId: pkg.id,
              destination: "Hulu",
              confirmationToken: "HULU-9931",
              confirmationSource: "Aspera",
            },
          });
          await syncDeliverableStatus(deliverable.id, "test");
          assert.equal(
            (
              await prisma.deliverable.findFirstOrThrow({
                where: { id: deliverable.id },
              })
            ).status,
            "DELIVERED",
          );

          const remaining = await prisma.deliveryReceipt.count({
            where: {
              id: { not: receipt.id },
              trafficPackage: { versionVariantId: version.id },
            },
          });
          const effect = receiptDeleteEffect({
            versionStatus: version.status,
            remainingReceiptsOnVersion: remaining,
            versionLabel: version.label,
            destination: "Hulu",
          });
          assert.equal(effect.rollsBackVersionTo, "releasesafe");

          // The route's transaction body.
          await prisma.$transaction(async (tx) => {
            await tx.deliveryReceipt.delete({ where: { id: receipt.id } });
            await tx.versionVariant.update({
              where: { id: version.id },
              data: { status: effect.rollsBackVersionTo! },
            });
          });
          await syncDeliverableStatus(deliverable.id, "test");

          assert.equal(
            (
              await prisma.versionVariant.findFirstOrThrow({
                where: { id: version.id },
              })
            ).status,
            "releasesafe",
            "without this the version keeps claiming it shipped",
          );
          assert.equal(
            (
              await prisma.deliverable.findFirstOrThrow({
                where: { id: deliverable.id },
              })
            ).status,
            "APPROVED",
            "and the deliverable rollup has to follow the version back",
          );
        });
      },
    );

    await t.test(
      "retracting one of two receipts leaves the version delivered",
      async () => {
        await asTenant(async () => {
          const { version } = await seedVersion("delivered");
          const hulu = await prisma.trafficPackage.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              destination: "Hulu",
            },
          });
          const roku = await prisma.trafficPackage.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              destination: "Roku",
            },
          });
          const first = await prisma.deliveryReceipt.create({
            data: {
              tenantId: tenant.id,
              trafficPackageId: hulu.id,
              destination: "Hulu",
              confirmationToken: "HULU-9931",
              confirmationSource: "Aspera",
            },
          });
          await prisma.deliveryReceipt.create({
            data: {
              tenantId: tenant.id,
              trafficPackageId: roku.id,
              destination: "Roku",
              confirmationToken: "ROKU-2210",
              confirmationSource: "Signiant",
            },
          });

          const remaining = await prisma.deliveryReceipt.count({
            where: {
              id: { not: first.id },
              trafficPackage: { versionVariantId: version.id },
            },
          });
          assert.equal(remaining, 1);
          assert.equal(
            receiptDeleteEffect({
              versionStatus: version.status,
              remainingReceiptsOnVersion: remaining,
              versionLabel: version.label,
              destination: "Hulu",
            }).rollsBackVersionTo,
            null,
            "the Roku delivery still stands behind the delivered status",
          );
        });
      },
    );

    // LAST on purpose. This is the only subtest that lets a statement fail at
    // the database, and the RESTRICT violation drops the pglite session, so
    // anything after it would fail on a closed connection.
    await t.test(
      "without the pre-flight the producer gets a 500, not an answer",
      async () => {
        await asTenant(async () => {
          const { version } = await seedVersion("delivered");
          const pkg = await prisma.trafficPackage.create({
            data: {
              tenantId: tenant.id,
              versionVariantId: version.id,
              destination: "Hulu",
            },
          });
          await prisma.deliveryReceipt.create({
            data: {
              tenantId: tenant.id,
              trafficPackageId: pkg.id,
              destination: "Hulu",
              confirmationToken: "HULU-9931",
              confirmationSource: "Aspera",
            },
          });

          const receiptCount = await prisma.deliveryReceipt.count({
            where: { trafficPackageId: pkg.id },
          });
          assert.equal(receiptCount, 1);
          assert.equal(
            packageDeleteBlock({ receiptCount, destination: "Hulu" }).blocked,
            true,
            "the route answers 409 here and never reaches the delete below",
          );

          // What the guard replaces. Postgres raises SQLSTATE 23001
          // (restrict_violation) for ON DELETE RESTRICT, and Prisma hands that
          // back as PrismaClientUnknownRequestError with `code` UNDEFINED. The
          // donor's `P2003` catch would miss it and return a 500 with no
          // guidance, which is why the receipt count is read up front instead.
          await assert.rejects(
            () => prisma.trafficPackage.delete({ where: { id: pkg.id } }),
            (err: unknown) => {
              const e = err as { code?: string; message?: string };
              assert.notEqual(
                e.code,
                "P2003",
                "sniffing for P2003 would let this fall through to a 500",
              );
              assert.match(String(e.message), /23001|restrict/i);
              return true;
            },
            "DeliveryReceipt.trafficPackage is onDelete: Restrict",
          );
        });
      },
    );
  } finally {
    await db.stop();
  }
});
