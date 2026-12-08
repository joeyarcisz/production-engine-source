/**
 * The public review link holds the same closed-job line as the Book, budget
 * and cinematography plan links: Wrap's Close and Delete both stamp
 * project.deletedAt and leave the link's token alone, so a closed job's
 * review link answers the same 404 a revoked link answers, takes no notes
 * and records no decision while closed, and comes back unchanged on Reopen.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("a closed job's client review link answers 404 and takes no notes or decisions, and comes back on Reopen", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { createVersion, createReviewLink, updateReviewLink } = await import("../../lib/review-space-server");
  const { GET: publicGet, POST: publicPost } = await import("../../app/api/review/public/[token]/route");
  const { POST: notesPost } = await import(
    "../../app/api/review/public/[token]/versions/[versionId]/notes/route"
  );
  const { POST: decisionPost } = await import(
    "../../app/api/review/public/[token]/versions/[versionId]/decision/route"
  );
  const { GET: contentGet } = await import(
    "../../app/api/review/public/[token]/versions/[versionId]/content/route"
  );

  try {
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "review-public-closed", name: "Review Public Closed" },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client A" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Project A", phase: "shoot" },
    });
    const deliverable = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenant.id, projectId: project.id, title: "Final Cut" },
    });

    const asTenant = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

    const version = await asTenant(() =>
      createVersion({
        deliverableId: deliverable.id,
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

    const live = await asTenant(() => createReviewLink(deliverable.id, {}));
    await asTenant(() => updateReviewLink(live.id, { publish: true }));

    const revoked = await asTenant(() => createReviewLink(deliverable.id, {}));
    await asTenant(() => updateReviewLink(revoked.id, { publish: true, revoke: true }));

    const getReq = (token: string) => new Request(`http://localhost/api/review/public/${token}`);
    const params = (token: string) => ({ params: Promise.resolve({ token }) });
    const paramsV = (token: string, versionId: string) => ({ params: Promise.resolve({ token, versionId }) });

    // a) Open job: GET 200.
    const openRes = await publicGet(getReq(live.token), params(live.token));
    assert.equal(openRes.status, 200);

    const deliverableBeforeClose = await prismaUnsafe.deliverable.findUniqueOrThrow({
      where: { id: deliverable.id },
    });
    const deliverableStatusBeforeClose = deliverableBeforeClose.status;

    // b) Close stamp, matching POST /api/wrap/projects/[id]/close.
    const closedAt = new Date("2026-09-20T00:00:00Z");
    await prismaUnsafe.project.update({
      where: { id: project.id },
      data: { phase: "closed", status: "closed", closedAt, deletedAt: closedAt },
    });

    const revokedRes = await publicGet(getReq(revoked.token), params(revoked.token));
    const closedRes = await publicGet(getReq(live.token), params(live.token));
    assert.equal(closedRes.status, 404);
    assert.deepEqual(await closedRes.json(), await revokedRes.json());

    const passphraseRes = await publicPost(
      new Request(`http://localhost/api/review/public/${live.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: "anything" }),
      }),
      params(live.token),
    );
    assert.equal(passphraseRes.status, 404);

    const noteCountBefore = await prismaUnsafe.reviewNote.count({ where: { deliverableVersionId: version.id } });
    const notesRes = await notesPost(
      new Request(`http://localhost/api/review/public/${live.token}/versions/${version.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "client note", timeMs: 1000, authorName: "A Reviewer" }),
      }),
      paramsV(live.token, version.id),
    );
    assert.equal(notesRes.status, 404);
    const noteCountAfter = await prismaUnsafe.reviewNote.count({ where: { deliverableVersionId: version.id } });
    assert.equal(noteCountAfter, noteCountBefore);

    const decisionRes = await decisionPost(
      new Request(`http://localhost/api/review/public/${live.token}/versions/${version.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "APPROVED", authorName: "A Reviewer" }),
      }),
      paramsV(live.token, version.id),
    );
    assert.equal(decisionRes.status, 404);
    const versionAfterClosedDecision = await prismaUnsafe.deliverableVersion.findUniqueOrThrow({
      where: { id: version.id },
    });
    assert.equal(versionAfterClosedDecision.decision, "PENDING");
    const deliverableAfterClosedDecision = await prismaUnsafe.deliverable.findUniqueOrThrow({
      where: { id: deliverable.id },
    });
    assert.equal(deliverableAfterClosedDecision.status, deliverableStatusBeforeClose);

    const contentRes = await contentGet(
      new Request(`http://localhost/api/review/public/${live.token}/versions/${version.id}/content`),
      paramsV(live.token, version.id),
    );
    assert.equal(contentRes.status, 404);

    const linkRowAfterClosed = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: live.id } });
    assert.equal(linkRowAfterClosed.token, live.token);

    // c) What DELETE /api/production/projects/[id] writes: deletedAt, phase kept.
    await prismaUnsafe.project.update({
      where: { id: project.id },
      data: { phase: project.phase, status: project.status, closedAt: null, deletedAt: new Date() },
    });
    const deletedOnlyRes = await publicGet(getReq(live.token), params(live.token));
    assert.equal(deletedOnlyRes.status, 404);

    // d) Reopen.
    await prismaUnsafe.project.update({
      where: { id: project.id },
      data: { phase: "wrap", status: "wrap", closedAt: null, deletedAt: null },
    });
    const reopenedRes = await publicGet(getReq(live.token), params(live.token));
    assert.equal(reopenedRes.status, 200);
    const reopenedLinkRow = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: live.id } });
    assert.equal(reopenedLinkRow.token, live.token);

    const reopenedDecisionRes = await decisionPost(
      new Request(`http://localhost/api/review/public/${live.token}/versions/${version.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "APPROVED", authorName: "A Reviewer" }),
      }),
      paramsV(live.token, version.id),
    );
    assert.ok(reopenedDecisionRes.ok, `reopened decision returned ${reopenedDecisionRes.status}`);
    const versionAfterReopenDecision = await prismaUnsafe.deliverableVersion.findUniqueOrThrow({
      where: { id: version.id },
    });
    assert.equal(versionAfterReopenDecision.decision, "APPROVED");
  } finally {
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
