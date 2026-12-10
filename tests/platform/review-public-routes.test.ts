import assert from "node:assert/strict";
import test from "node:test";
import { AsyncLocalStorage } from "node:async_hooks";

(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage;

import { startDatabase } from "./helpers/ephemeral-db";

test("public review routes: request-level security boundary", async (t) => {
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
    const { createVersion, addNote, createReviewLink, updateReviewLink } = await import(
      "../../lib/review-space-server"
    );
    const { reviewCookieName } = await import("../../lib/review-public");
    // The passphrase POST now runs the IP rate limit, which reads headers().
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
    const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external.js");
    const inRequestScope = <T>(fn: () => Promise<T>) =>
      workAsyncStorage.run({ route: "/api/review/public/[token]" } as never, () =>
        workUnitAsyncStorage.run({ type: "request", phase: "action", headers: new Headers() } as never, fn),
      );
    const { GET: publicGet, POST: rawPublicPost } = await import("../../app/api/review/public/[token]/route");
    const publicPost = (...args: Parameters<typeof rawPublicPost>) => inRequestScope(() => rawPublicPost(...args));
    const { POST: notesPost } = await import(
      "../../app/api/review/public/[token]/versions/[versionId]/notes/route"
    );
    const { POST: decisionPost } = await import(
      "../../app/api/review/public/[token]/versions/[versionId]/decision/route"
    );
    const { GET: contentGet } = await import(
      "../../app/api/review/public/[token]/versions/[versionId]/content/route"
    );

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "review-public-a", name: "Review Public A" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client A" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Project A" },
    });
    const deliverable = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenant.id, projectId: project.id, title: "Final Cut" },
    });
    const otherDeliverable = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenant.id, projectId: project.id, title: "Other Cut" },
    });

    const asTenant = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

    const v1 = await asTenant(() =>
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
    const publicNote = await asTenant(() =>
      addNote(
        v1.id,
        { body: "public visible note", timeMs: 1000, endTimeMs: null, annotation: null, parentId: null, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );
    const internalNote = await asTenant(() =>
      addNote(
        v1.id,
        { body: "internal secret note", timeMs: 2000, endTimeMs: null, annotation: null, parentId: null, internal: true },
        { kind: "TEAM", name: "Joey" },
      ),
    );
    await asTenant(() =>
      addNote(
        v1.id,
        { body: "internal secret reply", timeMs: null, endTimeMs: null, annotation: null, parentId: internalNote.id, internal: false },
        { kind: "TEAM", name: "Joey" },
      ),
    );

    const v2 = await asTenant(() =>
      createVersion({
        deliverableId: deliverable.id,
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

    const otherVersion = await asTenant(() =>
      createVersion({
        deliverableId: otherDeliverable.id,
        fileName: "other_v1.mp4",
        blobUrl: "https://blob/other",
        contentType: "video/mp4",
        sizeBytes: 900,
        durationMs: 60000,
        frameRate: 24,
        width: 1920,
        height: 1080,
        uploadedByUserId: null,
        uploadedByName: "Joey",
      }),
    );

    const draft = await asTenant(() => createReviewLink(deliverable.id, {}));

    const live = await asTenant(() => createReviewLink(deliverable.id, {}));
    await asTenant(() => updateReviewLink(live.id, { publish: true }));

    const revoked = await asTenant(() => createReviewLink(deliverable.id, {}));
    await asTenant(() => updateReviewLink(revoked.id, { publish: true, revoke: true }));

    const expired = await asTenant(() =>
      createReviewLink(deliverable.id, { expiresAt: new Date(Date.now() - 1000) }),
    );
    await asTenant(() => updateReviewLink(expired.id, { publish: true }));

    const locked = await asTenant(() => createReviewLink(deliverable.id, { passphrase: "open sesame" }));
    await asTenant(() => updateReviewLink(locked.id, { publish: true }));

    const readonly = await asTenant(() => createReviewLink(deliverable.id, { allowComments: false }));
    await asTenant(() => updateReviewLink(readonly.id, { publish: true }));

    const getReq = (token: string, headers: Record<string, string> = {}) =>
      new Request(`http://localhost/api/review/public/${token}`, { headers });

    const params = (token: string) => ({ params: Promise.resolve({ token }) });
    const paramsV = (token: string, versionId: string) => ({ params: Promise.resolve({ token, versionId }) });

    await t.test("1. malformed / draft / revoked -> 404 (identical bodies); expired -> 410", async () => {
      const malformed = await publicGet(getReq("not-64-hex"), params("not-64-hex"));
      const draftRes = await publicGet(getReq(draft.token), params(draft.token));
      const revokedRes = await publicGet(getReq(revoked.token), params(revoked.token));
      const expiredRes = await publicGet(getReq(expired.token), params(expired.token));

      assert.equal(malformed.status, 404);
      assert.equal(draftRes.status, 404);
      assert.equal(revokedRes.status, 404);
      assert.equal(expiredRes.status, 410);

      const [mBody, dBody, rBody] = await Promise.all([malformed.json(), draftRes.json(), revokedRes.json()]);
      assert.deepEqual(mBody, dBody);
      assert.deepEqual(dBody, rBody);
    });

    await t.test("2. GET live -> 200; never leaks internal fields or internal note bodies", async () => {
      const res = await publicGet(getReq(live.token), params(live.token));
      assert.equal(res.status, 200);
      const text = await res.text();
      for (const forbidden of ["blobUrl", "passphraseHash", "tenantId", "authorUserId", "reviewLinkId"]) {
        assert.equal(text.includes(forbidden), false, `must not contain ${forbidden}`);
      }
      assert.equal(text.includes("internal secret note"), false);
      assert.equal(text.includes("internal secret reply"), false);
      assert.equal(text.includes("public visible note"), true);
    });

    await t.test("3. viewCount only rises with x-review-open: 1", async () => {
      const before = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: live.id } });
      await publicGet(getReq(live.token), params(live.token));
      const afterNoHeader = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: live.id } });
      assert.equal(afterNoHeader.viewCount, before.viewCount);

      await publicGet(getReq(live.token, { "x-review-open": "1" }), params(live.token));
      const afterHeader = await prismaUnsafe.reviewLink.findUniqueOrThrow({ where: { id: live.id } });
      assert.equal(afterHeader.viewCount, before.viewCount + 1);
    });

    await t.test("4. locked link: passphrase gate + cookie replay + rotation", async () => {
      const noAuth = await publicGet(getReq(locked.token), params(locked.token));
      assert.equal(noAuth.status, 401);
      assert.equal((await noAuth.json()).error, "passphrase_required");

      const wrongPost = new Request(`http://localhost/api/review/public/${locked.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: "wrong" }),
      });
      const wrongRes = await publicPost(wrongPost, params(locked.token));
      assert.equal(wrongRes.status, 401);

      const rightPost = new Request(`http://localhost/api/review/public/${locked.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: "open sesame" }),
      });
      const rightRes = await publicPost(rightPost, params(locked.token));
      assert.equal(rightRes.status, 200);
      const setCookie = rightRes.headers.get("set-cookie") ?? "";
      assert.match(setCookie, /HttpOnly/i);
      const cookieName = reviewCookieName(locked.token);
      const match = setCookie.match(new RegExp(`${cookieName}=([^;]+)`));
      assert.ok(match, "expected cookie value in set-cookie header");
      const cookieValue = match![1];

      const replayRes = await publicGet(
        getReq(locked.token, { cookie: `${cookieName}=${cookieValue}` }),
        params(locked.token),
      );
      assert.equal(replayRes.status, 200);

      await asTenant(() => updateReviewLink(locked.id, { passphrase: "new words" }));
      const staleRes = await publicGet(
        getReq(locked.token, { cookie: `${cookieName}=${cookieValue}` }),
        params(locked.token),
      );
      assert.equal(staleRes.status, 401);
    });

    await t.test("5. notes: authorName required, sanitized as CLIENT, 403 readonly, 404 cross-deliverable", async () => {
      const noName = await notesPost(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${v1.id}/notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: "hi", timeMs: 1000 }),
        }),
        paramsV(live.token, v1.id),
      );
      assert.equal(noName.status, 400);

      const withName = await notesPost(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${v1.id}/notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: "client note", timeMs: 1000, authorName: "A Reviewer", internal: true }),
        }),
        paramsV(live.token, v1.id),
      );
      assert.equal(withName.status, 201);
      const created = await withName.json();
      const stored = await prismaUnsafe.reviewNote.findUniqueOrThrow({ where: { id: created.id } });
      assert.equal(stored.internal, false);
      assert.equal(stored.authorKind, "CLIENT");
      assert.equal(stored.reviewLinkId, live.id);

      const readonlyRes = await notesPost(
        new Request(`http://localhost/api/review/public/${readonly.token}/versions/${v1.id}/notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: "client note", timeMs: 1000, authorName: "A Reviewer" }),
        }),
        paramsV(readonly.token, v1.id),
      );
      assert.equal(readonlyRes.status, 403);

      const crossDeliverable = await notesPost(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${otherVersion.id}/notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: "client note", timeMs: 1000, authorName: "A Reviewer" }),
        }),
        paramsV(live.token, otherVersion.id),
      );
      assert.equal(crossDeliverable.status, 404);
    });

    await t.test("6. decision: 409 on non-newest, 200 + status update on newest", async () => {
      const staleDecision = await decisionPost(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${v1.id}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: "APPROVED", authorName: "A Reviewer" }),
        }),
        paramsV(live.token, v1.id),
      );
      assert.equal(staleDecision.status, 409);

      const goodDecision = await decisionPost(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${v2.id}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: "APPROVED", authorName: "A Reviewer" }),
        }),
        paramsV(live.token, v2.id),
      );
      assert.equal(goodDecision.status, 200);
      const decided = await goodDecision.json();
      assert.equal(decided.decidedByName, "A Reviewer");
      const afterDeliverable = await prismaUnsafe.deliverable.findUniqueOrThrow({ where: { id: deliverable.id } });
      assert.equal(afterDeliverable.status, "APPROVED");
    });

    await t.test("7. content: ?download=1 on a no-download link -> 403", async () => {
      const res = await contentGet(
        new Request(`http://localhost/api/review/public/${live.token}/versions/${v2.id}/content?download=1`),
        paramsV(live.token, v2.id),
      );
      assert.equal(res.status, 403);
    });
  } finally {
    await db.stop();
  }
});
