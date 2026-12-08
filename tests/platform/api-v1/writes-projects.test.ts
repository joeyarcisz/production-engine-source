/**
 * Phase B project writes (FR-011, FR-012, FR-020, FR-024): create and update
 * run through the app's project service, log one activity row with the
 * `api:<token name>` actor, refuse another workspace's client or contact with
 * a 404 and write nothing, accept only the status and phase values the app's
 * forms offer, and refuse a job closed through Wrap the way the app does.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, bootApiV1, seedWorkspace } from "./harness";

test("project writes run through the app's service, log the API actor and refuse foreign ids", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry, resetWriteBurst } = env;
  try {
    const a = await seedWorkspace(prisma, "write-proj-a");
    const b = await seedWorkspace(prisma, "write-proj-b");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Shade sync", [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES]);
    const schema = (id: string) => registry.v1Route(id as never).response!;
    const projectCount = () => prisma.project.count({ where: { tenantId: a.tenant.id } });

    // Create.
    const created = await call("POST", "/api/v1/projects", {
      token,
      body: { name: " Summer Spot ", status: "production", phase: "shoot", start_date: "2026-11-02", end_date: "2026-11-03", contact_id: a.contact.id, client_id: a.client.id },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.ok(schema("createProject").safeParse(created.body).success, "the body matches the project schema");
    assert.equal(created.body.name, "Summer Spot");
    assert.equal(created.body.status, "production");
    assert.equal(created.body.phase, "shoot");
    assert.equal(created.body.start_date, "2026-11-02");
    assert.equal(created.body.end_date, "2026-11-03");
    assert.equal(created.body.client_id, a.client.id);
    assert.equal(created.body.contact_id, a.contact.id);
    const read = await call("GET", `/api/v1/projects/${created.body.id}`, { token });
    assert.equal(read.body.start_date, "2026-11-02", "a written date reads back the same");
    const createdRow = await prisma.project.findUniqueOrThrow({ where: { id: created.body.id }, include: { boards: true } });
    assert.equal(createdRow.boards.length, 1, "the app's create path ran: the project has its board");
    const createActivity = await prisma.activity.findMany({ where: { projectId: created.body.id } });
    assert.equal(createActivity.length, 1);
    assert.equal(createActivity[0]!.description, 'Created project "Summer Spot"');
    assert.equal((createActivity[0]!.metadata as Record<string, unknown>).actor, "api:Shade sync");

    const plain = await call("POST", "/api/v1/projects", { token, body: { name: "Plain" } });
    assert.equal(plain.status, 201);
    assert.equal(plain.body.status, "pre_production");
    const unassigned = await prisma.client.findFirstOrThrow({ where: { tenantId: a.tenant.id, isDefault: true } });
    assert.equal(plain.body.client_id, unassigned.id, "no client_id lands on the Unassigned client, as in the app");

    // Refusals write nothing.
    const before = await projectCount();
    const refusals: [unknown, number, string][] = [
      [{ name: "Foreign client", client_id: b.client.id }, 404, "client_id"],
      [{ name: "Foreign contact", contact_id: b.contact.id }, 404, "contact_id"],
      [{ name: "Deleted contact", contact_id: a.deletedContact.id }, 404, "contact_id"],
      [{ name: "Old status", status: "archived" }, 422, "status"],
      [{ name: "Budget", budget_low: 1000 }, 422, "budget_low"],
      [{ name: "" }, 422, "name"],
      [{ status: "production" }, 422, "name"],
      [{ name: "Backwards", start_date: "2026-11-05", end_date: "2026-11-01" }, 422, "end_date"],
      [{ name: "Bad date", start_date: "11/02/2026" }, 422, "start_date"],
    ];
    for (const [body, status, param] of refusals) {
      const res = await call("POST", "/api/v1/projects", { token, body });
      assert.equal(res.status, status, `${JSON.stringify(body)}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.param, param, JSON.stringify(res.body));
    }
    const oldStatus = await call("POST", "/api/v1/projects", { token, body: { name: "Old status", status: "archived" } });
    assert.match(oldStatus.body.error.message, /pre_production, production, post_production, wrap, closed/, "the allowed values are listed");
    const notJson = await call("POST", "/api/v1/projects", { token, rawBody: "{nope" });
    assert.equal(notJson.status, 422);
    assert.equal(notJson.body.error.code, "invalid_body");
    assert.equal(await projectCount(), before, "no refused create wrote a project");

    // Update.
    await resetWriteBurst();
    const moved = await call("PATCH", `/api/v1/projects/${a.project.id}`, { token, body: { phase: "shoot", name: "Spring Spot v2", end_date: null } });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.ok(schema("updateProject").safeParse(moved.body).success);
    assert.equal(moved.body.phase, "shoot");
    assert.equal(moved.body.name, "Spring Spot v2");
    assert.equal(moved.body.end_date, null);
    const phaseRow = await prisma.activity.findFirstOrThrow({ where: { projectId: a.project.id }, orderBy: { createdAt: "asc" } });
    assert.equal(phaseRow.description, "Phase moved: pre_pro to shoot");
    assert.equal(phaseRow.action, "phase_change");
    assert.equal((phaseRow.metadata as Record<string, unknown>).actor, "api:Shade sync");

    const reclient = await call("PATCH", `/api/v1/projects/${a.project.id}`, { token, body: { client_id: unassigned.id, contact_id: null } });
    assert.equal(reclient.status, 200);
    assert.equal(reclient.body.client_id, unassigned.id);
    assert.equal(reclient.body.contact_id, null);

    await resetWriteBurst();
    const untouched = await prisma.project.findUniqueOrThrow({ where: { id: a.project.id } });
    const patchRefusals: [string, unknown, number, string, string?][] = [
      [a.project.id, {}, 422, "invalid_body"],
      [a.project.id, { contact_id: b.contact.id }, 404, "not_found", "contact_id"],
      [a.project.id, { client_id: b.client.id }, 404, "not_found", "client_id"],
      [a.project.id, { client_id: null }, 422, "invalid_parameter", "client_id"],
      [a.project.id, { phase: "wrapped" }, 422, "invalid_parameter", "phase"],
      [a.project.id, { notes: "private" }, 422, "invalid_parameter", "notes"],
      [a.deletedProject.id, { name: "Nope" }, 404, "not_found"],
      [b.project.id, { name: "Nope" }, 404, "not_found"],
    ];
    for (const [id, body, status, code, param] of patchRefusals) {
      const res = await call("PATCH", `/api/v1/projects/${id}`, { token, body });
      assert.equal(res.status, status, `${JSON.stringify(body)}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.code, code);
      if (param) assert.equal(res.body.error.param, param);
    }
    const after = await prisma.project.findUniqueOrThrow({ where: { id: a.project.id } });
    assert.equal(after.updatedAt.getTime(), untouched.updatedAt.getTime(), "no refused update wrote");

    // A job closed through Wrap is refused the way the app refuses it.
    const closedAt = new Date("2026-09-20T00:00:00Z");
    const closedJob = await prisma.project.create({
      data: { tenantId: a.tenant.id, clientId: a.client.id, name: "Closed job", phase: "closed", status: "closed", closedAt, deletedAt: closedAt },
    });
    const closedPatch = await call("PATCH", `/api/v1/projects/${closedJob.id}`, { token, body: { name: "Reopen?" } });
    assert.equal(closedPatch.status, 409);
    assert.equal(closedPatch.body.error.code, "project_closed");

    // Scopes: a read-only token cannot write.
    const reader = await makeToken(a.tenant.id, a.adminUserId, "Reader", ALL_READ_SCOPES);
    const denied = await call("POST", "/api/v1/projects", { token: reader.token, body: { name: "Nope" } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.param, "projects:write");
  } finally {
    await db.stop();
  }
});
