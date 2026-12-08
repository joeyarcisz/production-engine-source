import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("assistant draft-action exposes the donor POST contract without a send path", () => {
  const route = read(
    "app/api/production/projects/[id]/assistant/draft-action/route.ts",
  );
  const helper = read("lib/assistant-action.ts");

  assert.match(route, /export const maxDuration = 60/);
  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /actionIndex: z\.number\(\)\.int\(\)\.min\(0\)\.max\(50\)/);
  assert.match(route, /Invalid request body\. Expected \{ runId, actionIndex \}\./);
  assert.match(route, /draftActionMessage\(/);
  assert.match(route, /export const POST = withTenantRoute\(POSTInner\)/);
  assert.doesNotMatch(helper, /sendEmail|resend|RESEND_API_KEY/);
  assert.doesNotMatch(helper, /joey@|gearedlikeamachine\.com|\bGLM\b/);
});

test("assistant action drafting preserves tenant, project, recipient, and branding boundaries", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { ActionError, draftActionMessage } = await import(
      "../../lib/assistant-action"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "draft-action-a", name: "Draft Action A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "draft-action-b", name: "Draft Action B" },
    });
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenantA.id,
        companyName: "Northstar Pictures",
        homeMarket: "Austin",
        documentNumberPrefix: "NSP",
      },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: {
        tenantId: tenantA.id,
        clientId: clientA.id,
        name: "Launch Film",
        clientName: "Acme",
        shootLocation: "Austin",
        startDate: new Date("2026-09-10T00:00:00.000Z"),
      },
    });
    const projectA2 = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Other Film" },
    });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Foreign Film" },
    });
    const contactA = await prismaUnsafe.contact.create({
      data: {
        tenantId: tenantA.id,
        name: "Dana Client",
        email: "dana@example.com",
        company: "Acme",
      },
    });
    const output = {
      next_actions: [
        {
          title: "Request client approval",
          action_type: "request_approval",
          required_inputs: ["final scope"],
        },
        { title: "Contact client", action_type: "contact_client" },
      ],
      contacts_to_reach: [
        {
          entity_type: "client",
          contact_id: contactA.id,
          display_name: "Dana Client",
        },
      ],
    };
    const runA = await prismaUnsafe.assistantRun.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        decisionMode: "rank_next_actions",
        inputPacket: {},
        output,
      },
    });
    const runA2 = await prismaUnsafe.assistantRun.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA2.id,
        decisionMode: "rank_next_actions",
        inputPacket: {},
        output,
      },
    });
    const runB = await prismaUnsafe.assistantRun.create({
      data: {
        tenantId: tenantB.id,
        projectId: projectB.id,
        decisionMode: "rank_next_actions",
        inputPacket: {},
        output,
      },
    });

    const prompts: Array<{ system: string; prompt: string }> = [];
    const generate = async (request: { system: string; prompt: string }) => {
      prompts.push(request);
      return {
        subject: "Approval needed",
        body: "Please review the final scope.",
        format: "email" as const,
        audience: "internal" as const,
      };
    };
    const asA = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, work);
    const base = {
      projectId: projectA.id,
      runId: runA.id,
      internalRecipient: {
        name: "Pat Producer",
        email: "pat@northstar.example",
      },
    };

    const internal = await asA(() =>
      draftActionMessage({ ...base, actionIndex: 0 }, generate),
    );
    assert.equal(internal.actionTitle, "Request client approval");
    assert.deepEqual(internal.recipients, [
      {
        entityType: "internal",
        id: null,
        name: "Pat Producer",
        email: "pat@northstar.example",
        role: "Producer",
      },
    ]);
    assert.match(prompts[0].system, /Northstar Pictures/);
    assert.match(prompts[0].prompt, /Project: Launch Film \(Acme\)/);
    assert.doesNotMatch(prompts[0].system + prompts[0].prompt, /GLM|Joey/);

    const external = await asA(() =>
      draftActionMessage({ ...base, actionIndex: 1 }, generate),
    );
    assert.equal(external.recipients[0]?.email, "dana@example.com");

    await assert.rejects(
      asA(() =>
        draftActionMessage({ ...base, runId: runB.id, actionIndex: 0 }, generate),
      ),
      (error: unknown) => error instanceof ActionError && error.status === 404,
    );
    await assert.rejects(
      asA(() =>
        draftActionMessage({ ...base, runId: runA2.id, actionIndex: 0 }, generate),
      ),
      (error: unknown) => error instanceof ActionError && error.status === 403,
    );
    await assert.rejects(
      asA(() => draftActionMessage({ ...base, actionIndex: 9 }, generate)),
      (error: unknown) => error instanceof ActionError && error.status === 404,
    );
  } finally {
    await db.stop();
  }
});
