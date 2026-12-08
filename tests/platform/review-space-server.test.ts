import assert from "node:assert/strict";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("review space server: versions, notes, decisions, links, tenant isolation", async (t) => {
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
    const {
      createVersion,
      loadReview,
      addNote,
      setNoteResolved,
      decideVersion,
      createReviewLink,
      updateReviewLink,
      resolveReviewLink,
      recordLinkView,
      ReviewSpaceError,
    } = await import("../../lib/review-space-server");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "review-space-a", name: "Review Space A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "review-space-b", name: "Review Space B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
    });
    const deliverableA = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenantA.id, projectId: projectA.id, title: "Final Cut" },
    });

    const asA = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantA.id, writable: true }, fn);

    // (a) version numbers and carry-forward
    const v1 = await asA(() =>
      createVersion({
        deliverableId: deliverableA.id,
        fileName: "cut_v1.mp4",
        blobUrl: "https://blob/v1",
        contentType: "video/mp4",
        sizeBytes: 1000,
        durationMs: 60000,
        frameRate: 24,
        width: 1920,
        height: 1080,
        uploadedByUserId: null,
        uploadedByName: "Joey",
      }),
    );
    assert.equal(v1.versionNumber, 1);

    const topNote = await asA(() =>
      addNote(
        v1.id,
        { body: "Fix the color", timeMs: 5000, endTimeMs: null, annotation: null, parentId: null, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );
    const resolvedNote = await asA(() =>
      addNote(
        v1.id,
        { body: "Resolved already", timeMs: 1000, endTimeMs: null, annotation: null, parentId: null, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );
    await asA(() => setNoteResolved(resolvedNote.id, true, "Joey"));
    await asA(() =>
      addNote(
        v1.id,
        { body: "reply", timeMs: null, endTimeMs: null, annotation: null, parentId: topNote.id, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );

    const v2 = await asA(() =>
      createVersion({
        deliverableId: deliverableA.id,
        fileName: "cut_v2.mp4",
        blobUrl: "https://blob/v2",
        contentType: "video/mp4",
        sizeBytes: 1100,
        durationMs: 60000,
        frameRate: 24,
        width: 1920,
        height: 1080,
        uploadedByUserId: null,
        uploadedByName: "Joey",
      }),
    );
    assert.equal(v2.versionNumber, 2);

    const carried = await asA(() =>
      prismaUnsafe.reviewNote.findMany({ where: { deliverableVersionId: v2.id } }),
    );
    assert.equal(carried.length, 1);
    assert.equal(carried[0]!.body, "Fix the color");
    assert.equal(carried[0]!.carriedFromNoteId, topNote.id);
    assert.equal(carried[0]!.parentId, null);

    // (b) loadReview hides internal notes/replies and never leaks blobUrl
    const internalNote = await asA(() =>
      addNote(
        v2.id,
        { body: "internal only", timeMs: 2000, endTimeMs: null, annotation: null, parentId: null, internal: true },
        { kind: "TEAM", name: "Joey" },
      ),
    );
    await asA(() =>
      addNote(
        v2.id,
        { body: "internal reply", timeMs: null, endTimeMs: null, annotation: null, parentId: internalNote.id, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );

    const externalView = await asA(() => loadReview(deliverableA.id, { includeInternal: false }));
    const serialized = JSON.stringify(externalView);
    assert.equal(serialized.includes("blobUrl"), false);
    assert.equal(serialized.includes("internal only"), false);
    assert.equal(serialized.includes("internal reply"), false);

    const internalView = await asA(() => loadReview(deliverableA.id, { includeInternal: true }));
    assert.equal(JSON.stringify(internalView).includes("internal only"), true);

    // (c) CLIENT reply to internal parent throws bad_parent
    await assert.rejects(
      () =>
        asA(() =>
          addNote(
            v2.id,
            { body: "client reply", timeMs: null, endTimeMs: null, annotation: null, parentId: internalNote.id, internal: false },
            { kind: "CLIENT", name: "Client" },
          ),
        ),
      (err: unknown) => err instanceof ReviewSpaceError && err.code === "bad_parent",
    );

    // (d) decideVersion: old version is stale, newest updates Deliverable.status
    await assert.rejects(
      () => asA(() => decideVersion(v1.id, "APPROVED", "Joey")),
      (err: unknown) => err instanceof ReviewSpaceError && err.code === "stale_version",
    );
    await asA(() => decideVersion(v2.id, "REVISION_REQUESTED", "Joey"));
    const afterDecision = await prismaUnsafe.deliverable.findUniqueOrThrow({ where: { id: deliverableA.id } });
    assert.equal(afterDecision.status, "REVISION");

    // (e) review link lifecycle
    const link = await asA(() => createReviewLink(deliverableA.id, {}));
    const draftResolved = await resolveReviewLink(link.token);
    assert.equal(draftResolved?.state, "draft");
    assert.equal(draftResolved?.link.tenantId, tenantA.id);

    await asA(() => updateReviewLink(link.id, { publish: true }));
    const liveResolved = await resolveReviewLink(link.token);
    assert.equal(liveResolved?.state, "live");
    await asA(() => recordLinkView(link.id));
    const afterView = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: link.id } });
    assert.equal(afterView.viewCount, 1);

    await asA(() => updateReviewLink(link.id, { revoke: true }));
    const revokedResolved = await resolveReviewLink(link.token);
    assert.equal(revokedResolved?.state, "revoked");

    // (f) tenant isolation on loadReview
    const asB = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantB.id, writable: true }, fn);
    await assert.rejects(
      () => asB(() => loadReview(deliverableA.id, { includeInternal: false })),
      (err: unknown) => err instanceof ReviewSpaceError && err.code === "not_found",
    );
  } finally {
    await db.stop();
  }
});
