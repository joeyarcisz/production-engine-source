/**
 * Sign in with Saturation + one-way import against a fake Saturation: the
 * OAuth tokens are stored encrypted, an expired access token is refreshed
 * before use, an import creates one project with its budget lines, and a
 * second import of the same project points at the first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";

const TOKEN = "sat_test_token";

/** Mutable so a test can change Saturation between an import and an update. */
const live = {
  dpActual: 120_000,
  extraLine: false,
  heldLine: false,
  idFilterFails: false,
  /** Runs while an update is waiting on Saturation, to stand in for a concurrent write. */
  duringLines: null as null | (() => Promise<void>),
};

function fakeSaturation(calls: string[]): typeof fetch {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  // Saturation sends dollars; fixtures are written in cents for readability.
  const usd = (cents: number) => ({ amount: cents / 100, currency: "USD" });
  // Transactions, unlike budgets, arrive in cents (proved live 2026-09-28).
  const txnUsd = (cents: number) => ({ amount: cents, currency: "USD" });
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === "/oauth2/token") {
      const form = new URLSearchParams(String(init?.body));
      if (form.get("grant_type") !== "refresh_token" || form.get("client_id") !== "client_pe") {
        return json({ error: "invalid_request" }, 400);
      }
      if (form.get("refresh_token") !== "refresh_1") return json({ error: "invalid_grant" }, 400);
      return json({ access_token: TOKEN, refresh_token: "refresh_2", expires_in: 3600 });
    }
    const auth = new Headers(init?.headers).get("Authorization");
    if (auth !== `Bearer ${TOKEN}`) return json({ success: false, code: "unauthorized" }, 401);
    switch (url.pathname) {
      case "/v1/me":
        return json({ id: "usr_1", type: "user", workspaces: [{ workspaceId: "ws_1", workspaceName: "Paradigm Pictures" }] });
      case "/v1/projects":
        return json({
          data: [{ id: "prj_1", slug: "spot", name: "Spring Spot", status: "active", projectType: "Commercial", updatedAt: "2026-09-01T00:00:00Z" }],
          nextCursor: null,
        });
      case "/v1/projects/prj_1":
        return json({ id: "prj_1", slug: "spot", name: "Spring Spot", status: "active", projectType: "Commercial", summary: "Two-day spot", updatedAt: "2026-09-01T00:00:00Z" });
      case "/v1/projects/prj_1/budget/phases":
        return json({ data: [
          { id: "phs_est", type: "estimate", name: "Estimate", sort: 0, isHidden: false },
          { id: "phs_act", type: "actual", name: "Actual", sort: 1, isHidden: false },
        ] });
      case "/v1/projects/prj_1/budget/lines": {
        if (live.duringLines) await live.duringLines();
        // Two pages, so the cursor loop is exercised.
        if (!url.searchParams.get("cursor")) {
          return json({ data: [
            { id: "acc", parentId: null, sort: 0, type: "account", accountId: "2000", description: "Camera", phaseTotals: { phs_est: usd(300_000), phs_act: usd(120_000) } },
            { id: "l1", parentId: "acc", sort: 0, type: "line", description: "DP", phaseTotals: { phs_est: usd(200_000), phs_act: usd(live.dpActual) } },
          ], nextCursor: "page2" });
        }
        return json({ data: [
          { id: "l2", parentId: "acc", sort: 1, type: "line", description: "Camera package", phaseTotals: { phs_est: usd(100_000), phs_act: usd(0) } },
          ...(live.extraLine
            ? [{ id: "l3", parentId: "acc", sort: 2, type: "line", description: "Lens rental", phaseTotals: { phs_est: usd(30_000), phs_act: usd(25_000) } }]
            : []),
          ...(live.heldLine
            ? [{ id: "l4", parentId: "acc", sort: 3, type: "line", description: "Drone", phaseTotals: { phs_est: usd(50_000), phs_act: usd(0) } }]
            : []),
        ], nextCursor: null });
      }
      case "/v1/transactions":
        {
          const filter = url.searchParams.get("projectId");
          // Saturation's server has answered 500 to the id filter for a live project.
          if (filter === "prj_1" && live.idFilterFails) {
            return json({ success: false, code: "internal_error", message: "An unexpected error occurred." }, 500);
          }
          if (filter !== null && filter !== "prj_1" && filter !== "spot") return json({ data: [], nextCursor: null });
        }
        return json({ data: [
          { id: "txn_1", projectId: "prj_1", budgetLineId: "l1", amount: txnUsd(120_000), timestamp: "2026-09-02T00:00:00Z", merchant: "DP deal memo", status: "approved" },
          { id: "txn_2", projectId: "prj_1", budgetLineId: null, amount: txnUsd(4_550), timestamp: "2026-09-03T00:00:00Z", merchant: "Craft service" },
        ], nextCursor: null });
      case "/v1/projects/prj_1/budget/totals":
        return json({ computedAt: "2026-09-01T00:00:00Z", totals: { phs_est: usd(300_000), phs_act: usd(120_000) } });
      default:
        return json({ success: false, code: "not_found" }, 404);
    }
  }) as typeof fetch;
}

test("Saturation connect and import create one budgeted project, once", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the Saturation import proof could not start a database; do not skip it in CI.");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.MCP_CREDENTIAL_KEY = randomBytes(32).toString("base64");

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { _resetKeyCacheForTests } = await import("../../lib/mcp-credentials");
    const sat = await import("../../lib/saturation/import");
    const { SaturationError } = await import("../../lib/saturation/client");
    _resetKeyCacheForTests();

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "sat-import", name: "Sat Import" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "sat-other", name: "Other" } });
    const calls: string[] = [];
    const fake = fakeSaturation(calls);
    const asTenant = <T>(tenantId: string, fn: () => Promise<T>) =>
      withTenant({ tenantId, writable: true }, fn);

    // The sign-in lands with an access token that is already expired; the
    // label lookup fails with it, which must not block the connection.
    const connected = await asTenant(tenant.id, () =>
      sat.saveSaturationSignIn(
        { accessToken: "expired_token", refreshToken: "refresh_1", expiresAt: new Date(Date.now() - 1000) },
        "client_pe",
        fake,
      ),
    );
    assert.equal(connected.workspaceName, null);
    const row = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    assert.equal(row.slug, "saturation");
    assert.equal(row.authType, "saturation-oauth");
    assert.ok(row.encryptedCredentials);
    const raw = Buffer.from(row.encryptedCredentials).toString("utf8");
    assert.ok(!raw.includes("expired_token") && !raw.includes("refresh_1"), "tokens are not stored in plaintext");

    // Another tenant sees no connection.
    await assert.rejects(
      asTenant(other.id, () => sat.listSaturationProjects(fake)),
      (error: unknown) => error instanceof SaturationError && error.status === 409,
    );

    // The first real call refreshes the token, then uses the new one.
    const listed = await asTenant(tenant.id, () => sat.listSaturationProjects(fake));
    assert.equal(calls.filter((path) => path === "/oauth2/token").length, 1);
    const { decryptCredentials } = await import("../../lib/mcp-credentials");
    const refreshed = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    assert.equal(decryptCredentials(refreshed.encryptedCredentials!).refreshToken, "refresh_2");
    assert.deepEqual(listed.map((p) => [p.id, p.importedProjectId]), [["prj_1", null]]);

    const result = await asTenant(tenant.id, () => sat.importSaturationProject("prj_1", fake));
    assert.equal(result.status, "imported");
    if (result.status !== "imported") return;
    assert.equal(result.lineCount, 2);
    assert.equal(result.uncategorized, 1);
    assert.equal(result.estimateTotalCents, 300_000);
    assert.equal(result.saturationTotalCents, 300_000, "imported total matches Saturation's own total");
    assert.equal(result.actualTotalCents, 120_000);

    const project = await prismaUnsafe.project.findUniqueOrThrow({
      where: { id: result.projectId },
      include: { budgets: false },
    });
    assert.equal(project.tenantId, tenant.id);
    assert.equal(project.name, "Spring Spot");
    const budget = await prismaUnsafe.projectBudget.findFirstOrThrow({
      where: { projectId: project.id },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    });
    assert.deepEqual(
      budget.lineItems.map((line) => [line.category, line.description, line.rateType, line.unitRateCents, Number(line.quantity), Number(line.days), line.actualCents]),
      [
        // "Camera" places nothing and "DP" places nothing, so it lands in I;
        // "Camera package" places itself in G (Equipment).
        ["I", "DP", "FLAT", 200_000, 1, 1, 120_000],
        ["G", "Camera package", "FLAT", 100_000, 1, 1, 0],
      ],
    );

    // Transactions come back pointed at the PE line their Saturation line
    // became, and a coded one matches that line's actual to the cent.
    const txns = await asTenant(tenant.id, () => sat.listSaturationTransactions(result.projectId, fake));
    const dpLine = await prismaUnsafe.budgetLineItem.findFirstOrThrow({ where: { budgetId: budget.id, description: "DP" } });
    assert.equal(txns.matchedBy, "id");
    assert.deepEqual(
      txns.transactions.map((row) => [row.id, row.amountCents, row.budgetLineItemId]),
      [["txn_1", 120_000, dpLine.id], ["txn_2", 4_550, null]],
    );
    assert.equal(txns.transactions[0].amountCents, dpLine.actualCents);
    // A 500 on the id filter is retried once with the project's slug.
    live.idFilterFails = true;
    const bySlug = await asTenant(tenant.id, () => sat.listSaturationTransactions(result.projectId, fake));
    assert.equal(bySlug.matchedBy, "slug");
    assert.equal(bySlug.transactions.length, 2);
    live.idFilterFails = false;
    // The workspace read takes one unfiltered page and still maps imported lines.
    const recent = await asTenant(tenant.id, () => sat.recentSaturationTransactions(fake));
    assert.deepEqual(recent.map((row) => [row.id, row.budgetLineItemId]), [["txn_1", dpLine.id], ["txn_2", null]]);
    await assert.rejects(
      asTenant(tenant.id, () => sat.listSaturationTransactions("not-imported", fake)),
      /not imported from Saturation/,
    );

    // The Budget tab finds its Saturation source from the PE project id.
    assert.equal(await asTenant(tenant.id, () => sat.saturationSourceFor(result.projectId)), "prj_1");
    assert.equal(await asTenant(tenant.id, () => sat.saturationSourceFor("not-imported")), null);

    // Update from Saturation: a changed actual is rewritten, a new line is
    // added, and an estimate edited here is kept (and counted).
    await prismaUnsafe.budgetLineItem.updateMany({
      where: { budgetId: budget.id, description: "Camera package" },
      data: { unitRateCents: 90_000 },
    });
    live.dpActual = 150_000;
    live.extraLine = true;
    const update = await asTenant(tenant.id, () => sat.updateSaturationProject("prj_1", fake));
    assert.deepEqual(
      { ...update, projectId: undefined, at: undefined },
      { projectId: undefined, at: undefined, actualsUpdated: 1, linesAdded: 1, linesHeld: 0, estimatesDiffer: 1, actualTotalCents: 175_000 },
    );
    // The result is kept, so the Budget tab still shows it after a reload.
    const kept = await asTenant(tenant.id, () => sat.saturationLastUpdateFor(update.projectId));
    assert.deepEqual(kept, update);
    const afterUpdate = await prismaUnsafe.budgetLineItem.findMany({
      where: { budgetId: budget.id },
      orderBy: { sortOrder: "asc" },
    });
    assert.deepEqual(
      afterUpdate.map((line) => [line.description, line.unitRateCents, line.actualCents]),
      [["DP", 200_000, 150_000], ["Camera package", 90_000, 0], ["Lens rental", 30_000, 25_000]],
    );
    // Running it again changes nothing and adds nothing.
    const again1 = await asTenant(tenant.id, () => sat.updateSaturationProject("prj_1", fake));
    assert.equal(again1.actualsUpdated + again1.linesAdded, 0);

    // Another import linking a project while an update waits on Saturation
    // survives the update's metadata write.
    const connection = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    live.duringLines = async () => {
      live.duringLines = null;
      const now = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({ where: { id: connection.id } });
      const meta = now.metadata as { importedProjects: Record<string, string> };
      await prismaUnsafe.tenantIntegration.update({
        where: { id: connection.id },
        data: { metadata: { ...meta, importedProjects: { ...meta.importedProjects, prj_concurrent: "pe_concurrent" } } as never },
      });
    };
    await asTenant(tenant.id, () => sat.updateSaturationProject("prj_1", fake));
    const afterRace = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({ where: { id: connection.id } });
    const raced = afterRace.metadata as { importedProjects: Record<string, string> };
    assert.equal(raced.importedProjects.prj_concurrent, "pe_concurrent", "a concurrent link is not overwritten");
    delete raced.importedProjects.prj_concurrent;
    await prismaUnsafe.tenantIntegration.update({ where: { id: connection.id }, data: { metadata: raced as never } });

    // A locked accepted baseline takes actuals but holds new lines back.
    const estimate = await prismaUnsafe.estimate.create({
      data: { tenantId: tenant.id, clientId: project.clientId, title: "Accepted" },
    });
    await prismaUnsafe.projectBudget.update({
      where: { id: budget.id },
      data: { acceptedEstimateId: estimate.id, baselineLockedAt: new Date() },
    });
    live.heldLine = true;
    const held = await asTenant(tenant.id, () => sat.updateSaturationProject("prj_1", fake));
    assert.equal(held.linesAdded, 0);
    assert.equal(held.linesHeld, 1);
    assert.equal(await prismaUnsafe.budgetLineItem.count({ where: { budgetId: budget.id } }), 3);
    await prismaUnsafe.projectBudget.update({
      where: { id: budget.id },
      data: { acceptedEstimateId: null, baselineLockedAt: null },
    });
    live.heldLine = false;

    // The nightly sweep updates every live import in the workspace.
    assert.deepEqual(
      await asTenant(tenant.id, () => sat.updateAllSaturationProjects(fake)),
      { updated: 1, failed: 0 },
    );
    const synced = await asTenant(tenant.id, () => sat.saturationStatus());
    assert.ok(synced.lastSyncedAt, "the sweep records when it ran, for the Integrations card");
    const integration = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    assert.ok((integration.metadata as { importedLines?: object }).importedLines, "the line map survives the stamp");

    // A project imported before line maps existed is recognized by
    // description and note, so an update does not duplicate its lines.
    const withMap = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    const legacy = { ...(withMap.metadata as Record<string, unknown>) };
    delete legacy.importedLines;
    await prismaUnsafe.tenantIntegration.update({ where: { id: withMap.id }, data: { metadata: legacy as never } });
    live.dpActual = 160_000;
    const legacyUpdate = await asTenant(tenant.id, () => sat.updateSaturationProject("prj_1", fake));
    assert.equal(legacyUpdate.linesAdded, 0);
    assert.equal(legacyUpdate.actualsUpdated, 1);
    assert.equal(await prismaUnsafe.budgetLineItem.count({ where: { budgetId: budget.id } }), 3);

    // Importing again points at the first project instead of duplicating it.
    const again = await asTenant(tenant.id, () => sat.importSaturationProject("prj_1", fake));
    assert.deepEqual(again, { status: "already_imported", projectId: project.id });
    assert.equal(await prismaUnsafe.project.count({ where: { tenantId: tenant.id } }), 1);

    // Once that project is deleted, the Saturation project can come in again.
    await prismaUnsafe.project.update({ where: { id: project.id }, data: { deletedAt: new Date() } });
    const relisted = await asTenant(tenant.id, () => sat.listSaturationProjects(fake));
    assert.equal(relisted[0]?.importedProjectId, null);

    // A fresh token is not refreshed again.
    assert.equal(calls.filter((path) => path === "/oauth2/token").length, 1);

    // Disconnect drops the token but keeps the import map.
    await asTenant(tenant.id, () => sat.disconnectSaturation());
    const after = await prismaUnsafe.tenantIntegration.findFirstOrThrow({ where: { tenantId: tenant.id } });
    assert.equal(after.encryptedCredentials, null);
    assert.equal(after.enabled, false);
    assert.ok(calls.includes("/v1/projects/prj_1/budget/lines"));
  } finally {
    await db.stop();
  }
});
