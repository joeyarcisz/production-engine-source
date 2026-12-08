/**
 * External links (US2, FR-015, FR-020): a partner points a project, or one of
 * its deliverables, at an asset in its own system. https only, one link per
 * (project, provider, external_id), a deliverable from the same project only,
 * metadata a small JSON object that cannot carry secrets or money. Only the
 * token that made a link can change or delete it.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ALL_READ_SCOPES, bootApiV1, seedWorkspace } from "./harness";

test("a partner links its storage to a job, and only its own links can change", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry, resetWriteBurst } = env;
  try {
    const a = await seedWorkspace(prisma, "links-a");
    const b = await seedWorkspace(prisma, "links-b");
    const shade = await makeToken(a.tenant.id, a.adminUserId, "Shade", [...ALL_READ_SCOPES, "links:write"]);
    const other = await makeToken(a.tenant.id, a.adminUserId, "Other tool", [...ALL_READ_SCOPES, "links:write"]);
    const token = shade.token;
    const linkSchema = registry.v1Route("createProjectLink" as never).response!;

    const body = {
      provider: "shade",
      external_id: "drive_8f2k",
      url: "https://app.shade.inc/example/drive_8f2k",
      label: "Selects drive",
      metadata: { folder: "selects", asset_count: 42, nested: { path: ["a", "b"] } },
      deliverable_id: a.deliverable.id,
    };
    const created = await call("POST", `/api/v1/projects/${a.project.id}/links`, { token, body });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.ok(linkSchema.safeParse(created.body).success);
    assert.equal(created.body.provider, "shade");
    assert.equal(created.body.deliverable_id, a.deliverable.id);
    assert.equal(created.body.created_via, "api");
    assert.deepEqual(created.body.metadata, body.metadata);
    const row = await prisma.externalLink.findUniqueOrThrow({ where: { id: created.body.id } });
    assert.equal(row.createdByCredentialId, shade.id);

    const listed = await call("GET", `/api/v1/projects/${a.project.id}/links`, { token });
    assert.ok(listed.body.data.some((link: { id: string }) => link.id === created.body.id));
    const project = await call("GET", `/api/v1/projects/${a.project.id}`, { token });
    assert.ok(project.body.external_links.some((link: { id: string }) => link.id === created.body.id));

    // One link per (project, provider, external_id).
    const duplicate = await call("POST", `/api/v1/projects/${a.project.id}/links`, { token, body: { ...body, label: "Again" } });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.type, "conflict");
    assert.equal(duplicate.body.error.code, "link_exists");
    assert.ok(duplicate.body.error.message.includes(created.body.id), "the existing link's id is named");
    const otherProject = await prisma.project.create({ data: { tenantId: a.tenant.id, clientId: a.client.id, name: "Second job" } });
    const elsewhere = await call("POST", `/api/v1/projects/${otherProject.id}/links`, { token, body: { ...body, deliverable_id: undefined } });
    assert.equal(elsewhere.status, 201, "the same asset can link to another project");

    await resetWriteBurst();
    // Validation: https only, a slug provider, a small metadata object with no secrets or money.
    const bigValue = "x".repeat(4100);
    const invalid: [Record<string, unknown>, string][] = [
      [{ url: "http://app.shade.inc/x" }, "url"],
      [{ url: "javascript:alert(1)" }, "url"],
      [{ url: "https://user:pass@app.shade.inc/x" }, "url"],
      [{ provider: "Shade Inc" }, "provider"],
      [{ external_id: "" }, "external_id"],
      [{ metadata: ["not", "an", "object"] }, "metadata"],
      [{ metadata: { big: bigValue } }, "metadata"],
      [{ metadata: { api_token: "abc" } }, "metadata"],
      [{ metadata: { nested: { clientSecret: "abc" } } }, "metadata"],
      [{ metadata: { password: "abc" } }, "metadata"],
      [{ metadata: { budget_cents: 100 } }, "metadata"],
      [{ metadata: { note: "pe_EXAMPLEtokenvalue0000000000000000" } }, "metadata"],
      [{ metadata: { auth: "Bearer abc.def" } }, "metadata"],
      [{ created_via: "app" }, "created_via"],
    ];
    for (const [change, param] of invalid) {
      const res = await call("POST", `/api/v1/projects/${a.project.id}/links`, {
        token,
        body: { ...body, external_id: `bad_${param}_${Math.random()}`, deliverable_id: undefined, ...change },
      });
      assert.equal(res.status, 422, `${JSON.stringify(change).slice(0, 80)}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error.param, param, JSON.stringify(res.body));
    }

    await resetWriteBurst();
    // FR-020: the deliverable must be this project's; another workspace's is a 404.
    for (const deliverableId of [b.deliverable.id, a.deletedProjectDeliverable.id]) {
      const res = await call("POST", `/api/v1/projects/${a.project.id}/links`, { token, body: { ...body, external_id: `x_${deliverableId}`, deliverable_id: deliverableId } });
      assert.equal(res.status, 404, JSON.stringify(res.body));
      assert.equal(res.body.error.param, "deliverable_id");
    }
    const sibling = await prisma.deliverable.create({ data: { tenantId: a.tenant.id, projectId: otherProject.id, title: "Other job cut" } });
    const crossProject = await call("POST", `/api/v1/projects/${a.project.id}/links`, { token, body: { ...body, external_id: "cross", deliverable_id: sibling.id } });
    assert.equal(crossProject.status, 404);
    assert.equal(crossProject.body.error.param, "deliverable_id");
    for (const projectId of [b.project.id, a.deletedProject.id]) {
      assert.equal((await call("POST", `/api/v1/projects/${projectId}/links`, { token, body })).status, 404);
    }

    await resetWriteBurst();
    // Update: own links only.
    const patched = await call("PATCH", `/api/v1/links/${created.body.id}`, { token, body: { label: "Final selects", deliverable_id: null, metadata: { folder: "final" } } });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.ok(registry.v1Route("updateLink" as never).response!.safeParse(patched.body).success);
    assert.equal(patched.body.label, "Final selects");
    assert.equal(patched.body.deliverable_id, null);
    assert.deepEqual(patched.body.metadata, { folder: "final" });
    const badPatch = await call("PATCH", `/api/v1/links/${created.body.id}`, { token, body: { url: "http://nope.test" } });
    assert.equal(badPatch.status, 422);
    const moveProvider = await call("PATCH", `/api/v1/links/${created.body.id}`, { token, body: { provider: "frameio" } });
    assert.equal(moveProvider.status, 422, "provider and external_id are fixed once made");

    const notMine = await call("PATCH", `/api/v1/links/${created.body.id}`, { token: other.token, body: { label: "Mine now" } });
    assert.equal(notMine.status, 403);
    assert.equal(notMine.body.error.code, "not_link_owner");
    const appLink = await call("DELETE", `/api/v1/links/${a.link.id}`, { token });
    assert.equal(appLink.status, 403, "a link made in the app is not the token's to delete");
    assert.equal((await call("PATCH", `/api/v1/links/${b.link.id}`, { token, body: { label: "x" } })).status, 404);
    assert.equal((await call("DELETE", `/api/v1/links/${a.deletedProjectLink.id}`, { token })).status, 404);

    // Delete.
    const deleted = await call("DELETE", `/api/v1/links/${created.body.id}`, { token });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.deepEqual(deleted.body, { id: created.body.id, deleted: true });
    assert.equal(await prisma.externalLink.count({ where: { id: created.body.id } }), 0);
    assert.equal((await call("DELETE", `/api/v1/links/${created.body.id}`, { token })).status, 404);

    // FR-011: create, update and delete each logged with the actor.
    const logged = await prisma.activity.findMany({ where: { tenantId: a.tenant.id }, orderBy: { createdAt: "asc" } });
    const shadeRows = logged.filter((entry) => (entry.metadata as Record<string, unknown> | null)?.actor === "api:Shade");
    assert.equal(shadeRows.length, 4, JSON.stringify(shadeRows.map((entry) => entry.description)));

    // Scopes: links:write is needed to write, projects:read is enough to read.
    const reader = await makeToken(a.tenant.id, a.adminUserId, "Reader", ["projects:read"]);
    const denied = await call("POST", `/api/v1/projects/${a.project.id}/links`, { token: reader.token, body: { ...body, external_id: "denied" } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.param, "links:write");
  } finally {
    await db.stop();
  }
});

test("the project page lists a job's external links", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { default: ExternalLinksPanel } = await import("../../../app/app/production/projects/[id]/book/ExternalLinksPanel");
  const html = renderToStaticMarkup(
    createElement(ExternalLinksPanel, {
      links: [
        { id: "l1", provider: "shade", label: "Selects drive", url: "https://app.shade.inc/example/drive_8f2k", deliverableTitle: "Hero :30", createdVia: "api" },
        { id: "l2", provider: "frameio", label: null, url: "https://next.frame.io/project/abc", deliverableTitle: null, createdVia: "api" },
      ],
    }),
  );
  assert.match(html, /Selects drive/);
  assert.match(html, /href="https:\/\/app\.shade\.inc\/example\/drive_8f2k"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /Hero :30/);
  assert.match(html, /frameio/);
  assert.equal(renderToStaticMarkup(createElement(ExternalLinksPanel, { links: [] })), "", "no links, no panel");
});
