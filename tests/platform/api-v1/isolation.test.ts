/**
 * Read isolation: the tenant comes only from the token. Every GET that takes
 * an id answers 404 for another workspace's id, lists never mix workspaces,
 * and a deleted project or contact is not found anywhere, nested lists
 * included (the deleted-project leak class).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, bootApiV1, concretePath, seedWorkspace } from "./harness";

test("a token reads only its own workspace, and never a deleted record", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry } = env;
  try {
    const a = await seedWorkspace(prisma, "iso-a");
    const b = await seedWorkspace(prisma, "iso-b");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", ALL_READ_SCOPES);

    // Every route with an id, pointed at workspace B's row, is a 404.
    // Reads here; the write routes' foreign-id refusals are in writes-*.test.ts and links.test.ts.
    // Webhook endpoints answer only to the token that created them; webhook-endpoints.test.ts proves their 404s.
    const byId = registry.V1_ROUTES.filter(
      (route) => route.method === "GET" && route.path.includes("{id}") && !route.path.startsWith("/api/v1/webhook-endpoints"),
    );
    assert.ok(byId.length >= 12);
    for (const route of byId) {
      const theirs = await call(route.method, concretePath(route.path, b), { token });
      assert.equal(theirs.status, 404, `${route.method} ${route.path} answered for another workspace`);
      assert.equal(theirs.body.error.type, "not_found");
      const mine = await call(route.method, concretePath(route.path, a), { token });
      assert.equal(mine.status, 200, `${route.method} ${route.path} did not answer for its own workspace`);
    }

    // A query string cannot pick the tenant.
    const spoof = await call("GET", "/api/v1/projects", { token, query: { tenant_id: b.tenant.id } });
    assert.equal(spoof.status, 422, "unknown query parameters are rejected, not ignored");
    assert.equal(spoof.body.error.param, "tenant_id");

    // Lists hold only workspace A, and never the deleted rows.
    const ids = async (url: string) => (await call("GET", url, { token })).body.data.map((row: { id: string }) => row.id);
    assert.deepEqual(await ids("/api/v1/projects"), [a.project.id]);
    assert.deepEqual(await ids("/api/v1/clients"), [a.client.id]);
    assert.deepEqual(await ids("/api/v1/contacts"), [a.contact.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/shoot-days`), [a.shootDay.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/deliverables`), [a.deliverable.id]);
    assert.deepEqual(await ids(`/api/v1/deliverables/${a.deliverable.id}/versions`), [a.version.id]);
    assert.deepEqual(await ids(`/api/v1/versions/${a.version.id}/notes`), [a.clientNote.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/locations`), [a.projectLocation.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/crew`), [a.crew.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/media-drives`), [a.drive.id]);
    assert.deepEqual(await ids(`/api/v1/projects/${a.project.id}/links`), [a.link.id]);

    const project = await call("GET", `/api/v1/projects/${a.project.id}`, { token });
    assert.deepEqual(project.body.external_links.map((row: { id: string }) => row.id), [a.link.id]);

    // A deleted project, and everything reached through it, is not found.
    const gone = [
      `/api/v1/projects/${a.deletedProject.id}`,
      `/api/v1/projects/${a.deletedProject.id}/shoot-days`,
      `/api/v1/projects/${a.deletedProject.id}/deliverables`,
      `/api/v1/projects/${a.deletedProject.id}/locations`,
      `/api/v1/projects/${a.deletedProject.id}/crew`,
      `/api/v1/projects/${a.deletedProject.id}/media-drives`,
      `/api/v1/projects/${a.deletedProject.id}/links`,
      `/api/v1/shoot-days/${a.deletedProjectDay.id}`,
      `/api/v1/deliverables/${a.deletedProjectDeliverable.id}`,
      `/api/v1/deliverables/${a.deletedProjectDeliverable.id}/versions`,
      `/api/v1/versions/${a.deletedProjectVersion.id}/notes`,
      `/api/v1/contacts/${a.deletedContact.id}`,
    ];
    for (const url of gone) {
      assert.equal((await call("GET", url, { token })).status, 404, `${url} answered for a deleted record`);
    }

    // Deleting a project later hides it at once, links included.
    await prisma.project.update({ where: { id: a.project.id }, data: { deletedAt: new Date() } });
    assert.deepEqual(await ids("/api/v1/projects"), []);
    assert.equal((await call("GET", `/api/v1/projects/${a.project.id}/links`, { token })).status, 404);
  } finally {
    await db.stop();
  }
});
