/**
 * W-9 collection is a PUBLIC, unauthenticated token endpoint. Anyone holding
 * the link can post to it, as many times as they like, from as many tabs as
 * they like, and the crew/cast projection fires on every accepted post.
 *
 * The unguarded version read the request row, checked its status, uploaded the
 * blob, and then wrote `status: RECEIVED` unconditionally. Between the read and
 * the write there is nothing: a double-submit, a retry, or a second link holder
 * both pass the check, both write, and the later one silently replaces the
 * first person's filed W-9. The producer sees one file and has no idea another
 * was overwritten.
 *
 * finalizeW9Upload closes it with the same compare-and-set precedent as
 * lib/shoot-approvals.ts: `updateMany` carries the status guard in its WHERE
 * (and, unlike a bare-id `update`, the tenant filter from lib/tenant-scope.ts),
 * so the loser changes zero rows and gets a conflict instead of a silent
 * overwrite. The projection runs in the same transaction as the claim, so it
 * cannot fire for a post that did not win.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = process.cwd();

test("isW9RequestExpired short-circuits on an already-EXPIRED row", async () => {
  const { isW9RequestExpired } = await import("../../lib/w9-requests");
  // An EXPIRED row whose expiresAt was cleared (or set into the future by a
  // later admin edit) used to read as live, so the public route accepted an
  // upload against a request the producer had already written off.
  assert.equal(
    isW9RequestExpired({ status: "EXPIRED", expiresAt: null }),
    true,
    "a row the system already marked EXPIRED is expired regardless of its date",
  );
  assert.equal(
    isW9RequestExpired({
      status: "EXPIRED",
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
    }),
    true,
  );
  assert.equal(
    isW9RequestExpired({ status: "REQUESTED", expiresAt: null }),
    false,
    "no expiry set means it does not lapse",
  );
});

test("the public upload route claims through finalizeW9Upload and cleans up on conflict", async () => {
  const source = readFileSync(
    path.join(ROOT, "app/api/w9/[token]/upload/route.ts"),
    "utf8",
  );
  assert.match(
    source,
    /finalizeW9Upload\(/,
    "the route must claim the request atomically, not update it unconditionally",
  );
  assert.doesNotMatch(
    source,
    /prisma\.w9Request\.update\(\{\s*where: \{ id: w9Request\.id \},\s*data: \{\s*status: W9RequestStatus\.RECEIVED/,
    "the unconditional RECEIVED write is what allowed the silent overwrite",
  );
  assert.match(
    source,
    /W9UploadConflictError/,
    "a losing racer must get a conflict, not a 500 and not a silent success",
  );
  assert.match(
    source,
    /instanceof W9UploadConflictError[\s\S]{0,600}status: error\.httpStatus/,
    "and the conflict must surface with its own status, not fall through to 500",
  );
  assert.match(
    source,
    /parseTaxClassification\(formData\.get\("taxClassification"\)\)[\s\S]{0,400}if \(!taxClassification\)/,
    "the declared tax type is required and must be one of the W-9's boxes",
  );
  const { W9UploadConflictError } = await import("../../lib/w9-requests");
  assert.equal(new W9UploadConflictError().httpStatus, 409);

  // The blob is written before the claim is decided, so a loser must not
  // leave an unreferenced W-9 sitting in storage.
  const conflictBranch = source.slice(source.indexOf("instanceof W9UploadConflictError"));
  assert.match(conflictBranch.slice(0, 600), /removeUnclaimedUpload\(uploadedKey, reserved\)/);
  // That helper deletes the file, and gives back the storage this request
  // reserved only once the delete went through.
  const helper = source.slice(source.indexOf("async function removeUnclaimedUpload"));
  assert.match(helper.slice(0, 500), /\.del\(key\)[\s\S]*return;[\s\S]*releaseStoredBytes\(reserved\.tenantId, reserved\.bytes\)/);
});

test("a W-9 upload is claimed exactly once", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { finalizeW9Upload, W9UploadConflictError } = await import(
      "../../lib/w9-requests"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "w9-claim-a", name: "W9 Claim A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "w9-claim-b", name: "W9 Claim B" },
    });
    const asA = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantB.id }, fn);

    async function seedRequest(
      tenantId: string,
      as: <T>(fn: () => T | Promise<T>) => Promise<T>,
      slug: string,
      overrides: Record<string, unknown> = {},
    ) {
      const person = await as(() =>
        prisma.person.create({
          data: { tenantId, displayName: `Gaffer ${slug}` },
        }),
      );
      const crew = await as(() =>
        prisma.crewMember.create({
          data: {
            tenantId,
            personId: person.id,
            name: `Gaffer ${slug}`,
            role: "Gaffer",
          },
        }),
      );
      const request = await as(() =>
        prisma.w9Request.create({
          data: {
            tenantId,
            personId: person.id,
            token: `w9-token-${slug}`,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            ...overrides,
          },
        }),
      );
      return { person, crew, request };
    }

    function uploadArgs(
      tenantId: string,
      request: { id: string; token: string; personId: string | null },
      fileUrl: string,
      uploadedByName: string,
    ) {
      return {
        requestId: request.id,
        token: request.token,
        tenantId,
        personId: request.personId,
        vendorId: null,
        receivedAt: new Date(),
        fileUrl,
        fileName: "w9.pdf",
        fileSize: 1024,
        fileType: "application/pdf",
        uploadedByName,
        uploadedIp: "127.0.0.1",
        uploadedUserAgent: "test",
      };
    }

    await t.test("two simultaneous posts: one claims, the other conflicts", async () => {
      const { crew, request } = await seedRequest(tenantA.id, asA, "race");

      const results = await Promise.allSettled([
        asA(() =>
          finalizeW9Upload(uploadArgs(tenantA.id, request, "blob://first", "First")),
        ),
        asA(() =>
          finalizeW9Upload(uploadArgs(tenantA.id, request, "blob://second", "Second")),
        ),
      ]);

      const claimed = results.filter(
        (r) => r.status === "fulfilled" && r.value.claimed,
      );
      const conflicted = results.filter(
        (r) =>
          r.status === "rejected" && r.reason instanceof W9UploadConflictError,
      );
      assert.equal(claimed.length, 1, "exactly one post may claim the request");
      assert.equal(
        conflicted.length,
        1,
        "the loser must get a W9UploadConflictError, not a silent overwrite",
      );

      const row = await prismaUnsafe.w9Request.findUnique({
        where: { id: request.id },
      });
      assert.equal(row?.status, "RECEIVED");
      assert.equal(
        row?.uploadedByName === "First" || row?.uploadedByName === "Second",
        true,
      );
      // The stored file and the stored name must come from the SAME post.
      assert.equal(
        row?.fileUrl,
        row?.uploadedByName === "First" ? "blob://first" : "blob://second",
        "a half-applied write means the producer cannot tell whose W-9 is on file",
      );

      const crewAfter = await prismaUnsafe.crewMember.findUnique({
        where: { id: crew.id },
      });
      assert.equal(crewAfter?.w9OnFile, true, "the winning claim runs the projection");
    });

    await t.test("re-posting a different file to a received request conflicts", async () => {
      const { request } = await seedRequest(tenantA.id, asA, "repost");
      await asA(() =>
        finalizeW9Upload(uploadArgs(tenantA.id, request, "blob://original", "Original")),
      );

      await assert.rejects(
        () =>
          asA(() =>
            finalizeW9Upload(
              uploadArgs(tenantA.id, request, "blob://replacement", "Impostor"),
            ),
          ),
        W9UploadConflictError,
      );

      const row = await prismaUnsafe.w9Request.findUnique({
        where: { id: request.id },
      });
      assert.equal(row?.fileUrl, "blob://original");
      assert.equal(row?.uploadedByName, "Original");
    });

    await t.test("the same blob replayed is idempotent, not a second claim", async () => {
      const { request } = await seedRequest(tenantA.id, asA, "replay");
      const args = uploadArgs(tenantA.id, request, "blob://once", "Replayer");
      const first = await asA(() => finalizeW9Upload(args));
      const second = await asA(() => finalizeW9Upload(args));
      assert.equal(first.claimed, true);
      assert.equal(
        second.claimed,
        false,
        "a network retry of the same upload must not re-fire the projection",
      );
    });

    await t.test("an expired request cannot be claimed", async () => {
      const { request } = await seedRequest(tenantA.id, asA, "expired", {
        expiresAt: new Date(Date.now() - 60 * 1000),
      });
      await assert.rejects(
        () =>
          asA(() =>
            finalizeW9Upload(uploadArgs(tenantA.id, request, "blob://late", "Late")),
          ),
        W9UploadConflictError,
      );
      const row = await prismaUnsafe.w9Request.findUnique({
        where: { id: request.id },
      });
      assert.equal(row?.status, "REQUESTED");
      assert.equal(row?.fileUrl, null);
    });

    await t.test("a cancelled request cannot be claimed", async () => {
      const { request } = await seedRequest(tenantA.id, asA, "cancelled", {
        status: "CANCELLED",
      });
      await assert.rejects(
        () =>
          asA(() =>
            finalizeW9Upload(uploadArgs(tenantA.id, request, "blob://x", "X")),
          ),
        W9UploadConflictError,
      );
      const row = await prismaUnsafe.w9Request.findUnique({
        where: { id: request.id },
      });
      assert.equal(row?.status, "CANCELLED");
      assert.equal(row?.fileUrl, null);
    });

    await t.test("a foreign tenant's scope cannot claim the request", async () => {
      const { request } = await seedRequest(tenantB.id, asB, "cross");
      await assert.rejects(
        () =>
          asA(() =>
            finalizeW9Upload(uploadArgs(tenantB.id, request, "blob://leak", "Leak")),
          ),
        (err: unknown) => err instanceof Error,
        "claiming another tenant's W-9 request must fail closed",
      );
      const row = await prismaUnsafe.w9Request.findUnique({
        where: { id: request.id },
      });
      assert.equal(row?.status, "REQUESTED");
      assert.equal(row?.fileUrl, null);
    });

    await t.test("a vendor's W-9 upload marks the vendor's W-9 on file and touches no crew", async () => {
      const vendor = await asA(() =>
        prisma.vendor.create({ data: { tenantId: tenantA.id, name: "Olympic Grip" } }),
      );
      const request = await asA(() =>
        prisma.w9Request.create({
          data: { tenantId: tenantA.id, vendorId: vendor.id, token: "w9-token-vendor" },
        }),
      );
      const result = await asA(() =>
        finalizeW9Upload({
          ...uploadArgs(tenantA.id, { ...request, personId: null }, "blob://vendor", "Olympic Grip"),
          vendorId: vendor.id,
        }),
      );
      assert.deepEqual(result, { claimed: true, crewMembersUpdated: 0, castMembersUpdated: 0 });
      const after = await prismaUnsafe.vendor.findUniqueOrThrow({ where: { id: vendor.id } });
      assert.equal(after.w9OnFile, true);
      const row = await prismaUnsafe.w9Request.findUniqueOrThrow({ where: { id: request.id } });
      assert.equal(row.status, "RECEIVED");

      // The vendor's token cannot be claimed as if it were a person's.
      const other = await asA(() =>
        prisma.w9Request.create({
          data: { tenantId: tenantA.id, vendorId: vendor.id, token: "w9-token-vendor-2" },
        }),
      );
      const { person } = await seedRequest(tenantA.id, asA, "vendor-mismatch");
      await assert.rejects(
        () =>
          asA(() =>
            finalizeW9Upload(uploadArgs(tenantA.id, { ...other, personId: person.id }, "blob://x", "X")),
          ),
        W9UploadConflictError,
      );
    });

    await t.test("the payee's declared tax type fills a blank record and never overwrites a producer's", async () => {
      // Crew: blank record takes the declared type; the request keeps it too.
      const { request: crewRequest, crew } = await seedRequest(tenantA.id, asA, "declared-crew");
      await asA(() =>
        finalizeW9Upload({
          ...uploadArgs(tenantA.id, crewRequest, "blob://declared-crew", "Gaffer"),
          taxClassification: "S_CORPORATION",
        }),
      );
      const crewAfter = await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: crew.id } });
      assert.equal(crewAfter.taxClassification, "S_CORPORATION");
      const crewRow = await prismaUnsafe.w9Request.findUniqueOrThrow({ where: { id: crewRequest.id } });
      assert.equal(crewRow.taxClassification, "S_CORPORATION");

      // Vendor with a producer-set type: the declaration is kept on the
      // request for the producer to see, the record is left alone.
      const vendor = await asA(() =>
        prisma.vendor.create({
          data: { tenantId: tenantA.id, name: "Set By Producer", taxClassification: "INDIVIDUAL" },
        }),
      );
      const vendorRequest = await asA(() =>
        prisma.w9Request.create({
          data: { tenantId: tenantA.id, vendorId: vendor.id, token: "w9-token-declared-vendor" },
        }),
      );
      await asA(() =>
        finalizeW9Upload({
          ...uploadArgs(tenantA.id, { ...vendorRequest, personId: null }, "blob://declared-vendor", "V"),
          vendorId: vendor.id,
          taxClassification: "C_CORPORATION",
        }),
      );
      const vendorAfter = await prismaUnsafe.vendor.findUniqueOrThrow({ where: { id: vendor.id } });
      assert.equal(vendorAfter.taxClassification, "INDIVIDUAL");
      assert.equal(vendorAfter.w9OnFile, true);
      const vendorRow = await prismaUnsafe.w9Request.findUniqueOrThrow({ where: { id: vendorRequest.id } });
      assert.equal(vendorRow.taxClassification, "C_CORPORATION");

    });

    await t.test("a W-9 request names exactly one payee", async () => {
      const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: tenantA.id, name: "Both Co" } });
      const { person } = await seedRequest(tenantA.id, asA, "both");
      await assert.rejects(
        () =>
          prismaUnsafe.w9Request.create({
            data: { tenantId: tenantA.id, personId: person.id, vendorId: vendor.id, token: "w9-token-both" },
          }),
        /w9_request_one_payee|check constraint/i,
      );
      await assert.rejects(
        () => prismaUnsafe.w9Request.create({ data: { tenantId: tenantA.id, token: "w9-token-none" } }),
        /w9_request_one_payee|check constraint/i,
      );
    });
  } finally {
    await db.stop();
  }
});
