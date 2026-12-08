/**
 * Phase B deliverable writes (US3, FR-011, FR-012, FR-020, FR-024):
 * deliverable create and update through the app's deliverable service, link
 * versions through createLinkVersion and review notes through addNote, never
 * internal. Each logs one activity row with the `api:<token name>` actor,
 * refuses another workspace's or another project's parent with a 404 and
 * writes nothing, and a job closed through Wrap refuses every write.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, bootApiV1, seedWorkspace } from "./harness";

test("deliverable, version and note writes use the review services and stay inside the project", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry, withTenant, resetWriteBurst } = env;
  try {
    const a = await seedWorkspace(prisma, "write-del-a");
    const b = await seedWorkspace(prisma, "write-del-b");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Shade sync", [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES]);
    const schema = (id: string) => registry.v1Route(id as never).response!;
    const actorRows = () =>
      prisma.activity.findMany({ where: { tenantId: a.tenant.id }, orderBy: { createdAt: "asc" }, select: { description: true, metadata: true, projectId: true } });

    // Deliverable create.
    const created = await call("POST", `/api/v1/projects/${a.project.id}/deliverables`, {
      token,
      body: { title: "Cutdown :15", status: "IN_EDIT", due_date: "2026-12-05", client_visible: true, external_url: "https://app.shade.test/cut" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.ok(schema("createDeliverable").safeParse(created.body).success);
    assert.equal(created.body.title, "Cutdown :15");
    assert.equal(created.body.status, "IN_EDIT");
    assert.equal(created.body.due_date, "2026-12-05");
    assert.equal(created.body.client_visible, true);
    assert.equal(created.body.sort_order, 1, "appended the way the app appends");

    // Deliverable update, with the status vocabulary enforced.
    const patched = await call("PATCH", `/api/v1/deliverables/${created.body.id}`, { token, body: { status: "IN_REVIEW", client_visible: false, due_date: null } });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.ok(schema("updateDeliverable").safeParse(patched.body).success);
    assert.equal(patched.body.status, "IN_REVIEW");
    assert.equal(patched.body.client_visible, false);
    assert.equal(patched.body.due_date, null);
    const badStatus = await call("PATCH", `/api/v1/deliverables/${created.body.id}`, { token, body: { status: "SHIPPED" } });
    assert.equal(badStatus.status, 422);
    assert.equal(badStatus.body.error.param, "status");
    assert.match(badStatus.body.error.message, /NOT_STARTED/, "the allowed values are listed");
    for (const body of [{ notes: "private" }, { title: "" }, { external_url: "http://insecure.test" }]) {
      assert.equal((await call("PATCH", `/api/v1/deliverables/${created.body.id}`, { token, body })).status, 422, JSON.stringify(body));
    }

    // Link version: the next number, and the deliverable goes back to review.
    await prisma.deliverable.update({ where: { id: a.deliverable.id }, data: { status: "APPROVED" } });
    const version = await call("POST", `/api/v1/deliverables/${a.deliverable.id}/versions`, {
      token,
      body: { url: "https://vimeo.com/123456789", file_name: "hero_v2.mov" },
    });
    assert.equal(version.status, 201, JSON.stringify(version.body));
    assert.ok(schema("createDeliverableVersion").safeParse(version.body).success);
    assert.equal(version.body.version_number, 2);
    assert.equal(version.body.kind, "link");
    assert.equal(version.body.file_name, "hero_v2.mov");
    assert.equal(version.body.external_url, "https://vimeo.com/123456789");
    assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: a.deliverable.id } })).status, "IN_REVIEW", "the rollup the app runs");
    for (const url of ["http://vimeo.com/1", "javascript:alert(1)", "not a url"]) {
      const bad = await call("POST", `/api/v1/deliverables/${a.deliverable.id}/versions`, { token, body: { url } });
      assert.equal(bad.status, 422, url);
      assert.equal(bad.body.error.param, "url");
    }

    // Review note on the new version, never internal.
    const note = await call("POST", `/api/v1/versions/${version.body.id}/notes`, {
      token,
      body: { body: "Logo two frames late", author_kind: "CLIENT", author_name: "Riley at Northstar" },
    });
    assert.equal(note.status, 201, JSON.stringify(note.body));
    assert.ok(schema("createVersionNote").safeParse(note.body).success);
    assert.equal(note.body.author_kind, "CLIENT");
    assert.equal(note.body.time_ms, null, "a note on a link cut is a general note, as in the app");
    const stored = await prisma.reviewNote.findUniqueOrThrow({ where: { id: note.body.id } });
    assert.equal(stored.internal, false);
    const reply = await call("POST", `/api/v1/versions/${version.body.id}/notes`, {
      token,
      body: { body: "Fixed in v3", author_kind: "TEAM", author_name: "Editor", parent_id: note.body.id },
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.body.parent_id, note.body.id);

    // The review room shows what the API wrote.
    const { loadReview } = await import("../../../lib/review-space-server");
    const room = await withTenant({ tenantId: a.tenant.id }, () => loadReview(a.deliverable.id, { includeInternal: false }));
    assert.equal(room.deliverable.status, "IN_REVIEW");
    assert.equal(room.versions[0]!.id, version.body.id);
    const roomNotes = room.notes[version.body.id] as { id: string }[];
    assert.ok(roomNotes.some((shown) => shown.id === note.body.id), "the review room shows the API note beside the notes carried forward");

    // FR-020: another workspace's parent, another version's note, an internal
    // note, or a deleted job is a 404, and nothing is written.
    await resetWriteBurst();
    const notesBefore = await prisma.reviewNote.count();
    const versionsBefore = await prisma.deliverableVersion.count();
    const deliverablesBefore = await prisma.deliverable.count();
    const foreign: [string, string, unknown, string?][] = [
      ["POST", `/api/v1/projects/${b.project.id}/deliverables`, { title: "Nope" }],
      ["POST", `/api/v1/projects/${a.deletedProject.id}/deliverables`, { title: "Nope" }],
      ["PATCH", `/api/v1/deliverables/${b.deliverable.id}`, { title: "Nope" }],
      ["PATCH", `/api/v1/deliverables/${a.deletedProjectDeliverable.id}`, { title: "Nope" }],
      ["POST", `/api/v1/deliverables/${b.deliverable.id}/versions`, { url: "https://vimeo.com/1" }],
      ["POST", `/api/v1/versions/${b.version.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X" }],
      ["POST", `/api/v1/versions/${a.deletedProjectVersion.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X" }],
      ["POST", `/api/v1/versions/${a.version.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X", parent_id: b.clientNote.id }, "parent_id"],
      ["POST", `/api/v1/versions/${a.version.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X", parent_id: a.internalNote.id }, "parent_id"],
      ["POST", `/api/v1/versions/${version.body.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X", parent_id: a.clientNote.id }, "parent_id"],
    ];
    for (const [method, url, body, param] of foreign) {
      const res = await call(method, url, { token, body });
      assert.equal(res.status, 404, `${method} ${url} ${JSON.stringify(body)}: ${JSON.stringify(res.body)}`);
      if (param) assert.equal(res.body.error.param, param);
    }
    assert.equal(await prisma.reviewNote.count(), notesBefore);
    assert.equal(await prisma.deliverableVersion.count(), versionsBefore);
    assert.equal(await prisma.deliverable.count(), deliverablesBefore);
    const internalNote = await call("POST", `/api/v1/versions/${version.body.id}/notes`, {
      token,
      body: { body: "Sneaky", author_kind: "TEAM", author_name: "X", internal: true },
    });
    assert.equal(internalNote.status, 422, "internal is not a writable field");
    const replyToReply = await call("POST", `/api/v1/versions/${version.body.id}/notes`, {
      token,
      body: { body: "Deep", author_kind: "TEAM", author_name: "X", parent_id: reply.body.id },
    });
    assert.equal(replyToReply.status, 422);

    // A closed job refuses every write, as the app does.
    await resetWriteBurst();
    const closedAt = new Date("2026-09-20T00:00:00Z");
    const closedJob = await prisma.project.create({
      data: { tenantId: a.tenant.id, clientId: a.client.id, name: "Closed job", phase: "closed", status: "closed", closedAt, deletedAt: closedAt },
    });
    const closedDeliverable = await prisma.deliverable.create({ data: { tenantId: a.tenant.id, projectId: closedJob.id, title: "Closed cut" } });
    const closedVersion = await prisma.deliverableVersion.create({
      data: { tenantId: a.tenant.id, deliverableId: closedDeliverable.id, versionNumber: 1, fileName: "c.mp4", blobUrl: "https://private.blob.test/c.mp4", contentType: "video/mp4", uploadedByName: "E" },
    });
    for (const [method, url, body] of [
      ["POST", `/api/v1/projects/${closedJob.id}/deliverables`, { title: "Nope" }],
      ["PATCH", `/api/v1/deliverables/${closedDeliverable.id}`, { title: "Nope" }],
      ["POST", `/api/v1/deliverables/${closedDeliverable.id}/versions`, { url: "https://vimeo.com/1" }],
      ["POST", `/api/v1/versions/${closedVersion.id}/notes`, { body: "Nope", author_kind: "TEAM", author_name: "X" }],
    ] as const) {
      const res = await call(method, url, { token, body });
      assert.equal(res.status, 409, `${method} ${url}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.code, "project_closed");
    }

    // FR-011: one activity row per API write, each naming the token.
    const rows = await actorRows();
    const actors = rows.filter((row) => (row.metadata as Record<string, unknown> | null)?.actor === "api:Shade sync");
    assert.equal(actors.length, 5, JSON.stringify(rows.map((row) => row.description)));
    assert.ok(actors.every((row) => row.projectId === a.project.id));
  } finally {
    await db.stop();
  }
});
