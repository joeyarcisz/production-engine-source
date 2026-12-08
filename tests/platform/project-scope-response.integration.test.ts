import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("GLM's project scope-response API keeps its exact request and lifecycle contract", () => {
  const route = read("app/api/production/projects/[id]/scope-response/route.ts");
  const helper = read("lib/project-client-scope-response.ts");

  assert.match(route, /z\.enum\(\["confirm", "approve", "revise"\]\)/);
  assert.match(route, /z\.string\(\)\.trim\(\)\.max\(5000\)\.optional\(\)\.default\(""\)/);
  assert.match(route, /recordProjectClientScopeResponse\(\{/);
  assert.match(route, /status: 201/);
  assert.match(route, /\{ error: "Project not found" \}, \{ status: 404 \}/);
  assert.match(route, /export const POST = withTenantRoute\(POSTInner\)/);
  assert.match(helper, /action === "revise" \? "revise" : "confirm"/);
  assert.match(helper, /Revision notes are required/);
  assert.match(helper, /DEFAULT_SCOPE_CONFIRM_TASK_TITLE/);
  assert.match(helper, /DEFAULT_SCOPE_REVISION_TASK_TITLE/);
  assert.match(helper, /status: confirmationStatus/);
  assert.match(helper, /status: "To Do"/);
});

test("scope responses persist the GLM activity and task lifecycle inside one workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const {
      ProjectClientScopeResponseError,
      recordProjectClientScopeResponse,
    } = await import("../../lib/project-client-scope-response");

    const tenantA = await prisma.tenant.create({
      data: { slug: "scope-response-a", name: "Scope Response A" },
    });
    const tenantB = await prisma.tenant.create({
      data: { slug: "scope-response-b", name: "Scope Response B" },
    });
    const asA = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantB.id }, fn);

    const client = await asA(() =>
      prisma.client.create({
        data: { tenantId: tenantA.id, name: "North Star Client" },
      }),
    );
    const project = await asA(() =>
      prisma.project.create({
        data: {
          tenantId: tenantA.id,
          clientId: client.id,
          clientName: "North Star Client",
          name: "North Star Campaign",
        },
      }),
    );

    const confirmed = await asA(() =>
      recordProjectClientScopeResponse({
        projectId: project.id,
        tenantId: tenantA.id,
        action: "confirm",
        message: "  Approved   as scoped. ",
        source: "project_engine_scope_response",
        sourceLabel: "Project Engine",
        sourceUrl: "https://tenant.example/scope/north-star",
        clientLabel: "Morgan Lee",
      }),
    );
    assert.deepEqual(confirmed, {
      success: true,
      projectId: project.id,
      action: "confirm",
    });

    const afterConfirm = await asA(() =>
      prisma.taskBoard.findFirstOrThrow({
        where: { projectId: project.id },
        include: { tasks: { orderBy: { position: "asc" } } },
      }),
    );
    assert.equal(afterConfirm.tenantId, tenantA.id);
    assert.equal(afterConfirm.tasks.length, 1);
    assert.deepEqual(
      afterConfirm.tasks.map((task) => ({
        title: task.title,
        status: task.status,
        isCritical: task.isCritical,
      })),
      [{ title: "Confirm client scope response", status: "Done", isCritical: false }],
    );

    const activity = await asA(() =>
      prisma.activity.findFirstOrThrow({
        where: { projectId: project.id },
        orderBy: { createdAt: "asc" },
      }),
    );
    assert.equal(activity.tenantId, tenantA.id);
    assert.equal(activity.type, "note");
    assert.equal(activity.description, "Morgan Lee confirmed scope from Project Engine.");
    assert.deepEqual(activity.metadata, {
      source: "project_engine_scope_response",
      action: "confirm",
      rawAction: "confirm",
      message: "Approved as scoped.",
      publicScopeUrl: "https://tenant.example/scope/north-star",
      sourceUrl: "https://tenant.example/scope/north-star",
      submittedAt: (activity.metadata as { submittedAt: string }).submittedAt,
      responderLabel: "Morgan Lee",
    });

    const approved = await asA(() =>
      recordProjectClientScopeResponse({
        projectId: project.id,
        tenantId: tenantA.id,
        action: "approve",
        source: "project_engine_scope_response",
        sourceLabel: "Project Engine",
      }),
    );
    assert.equal(approved?.action, "confirm", "approve is GLM's confirm alias");

    const revised = await asA(() =>
      recordProjectClientScopeResponse({
        projectId: project.id,
        tenantId: tenantA.id,
        action: "revise",
        message: "Please change the voiceover in the opening frame.",
        source: "client_portal",
        sourceLabel: "Client Portal",
        clientLabel: "Morgan Lee",
      }),
    );
    assert.equal(revised?.action, "revise");

    const afterRevision = await asA(() =>
      prisma.taskBoard.findFirstOrThrow({
        where: { projectId: project.id },
        include: { tasks: { orderBy: [{ status: "asc" }, { position: "asc" }] } },
      }),
    );
    assert.deepEqual(
      afterRevision.tasks.map((task) => ({
        title: task.title,
        status: task.status,
        priority: task.priority,
        isCritical: task.isCritical,
        description: task.description,
      })),
      [
        {
          title: "Confirm client scope response",
          status: "In Progress",
          priority: "high",
          isCritical: false,
          description: "Client scope response recorded for this project.",
        },
        {
          title: "Handle client scope revisions",
          status: "To Do",
          priority: "high",
          isCritical: true,
          description: "Please change the voiceover in the opening frame.",
        },
      ],
    );

    await assert.rejects(
      () =>
        asA(() =>
          recordProjectClientScopeResponse({
            projectId: project.id,
            tenantId: tenantA.id,
            action: "revise",
            message: "  ",
            source: "client_portal",
          }),
        ),
      (error: unknown) =>
        error instanceof ProjectClientScopeResponseError && error.status === 400,
    );

    const foreignResult = await asB(() =>
      recordProjectClientScopeResponse({
        projectId: project.id,
        tenantId: tenantB.id,
        action: "confirm",
        source: "project_engine_scope_response",
      }),
    );
    assert.equal(foreignResult, null, "foreign projects are indistinguishable from missing ones");
    assert.equal(
      await asB(() => prisma.activity.count()),
      0,
      "the rejected foreign request leaves no tenant-B activity",
    );
  } finally {
    await db.stop();
  }
});
