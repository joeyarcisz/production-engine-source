/**
 * Deleting a workspace removes the workspace.
 *
 * WHAT WAS WRONG. `prisma.tenant.delete()` succeeded and deleted almost
 * nothing. Only 14 of the 240 tenant-scoped models had a foreign key to
 * Tenant; the other 226 carried `tenantId` as a bare column with no
 * constraint, so the Tenant row vanished and every project, client, estimate,
 * call sheet and invoice stayed behind pointing at a tenant that no longer
 * existed. Nothing failed, nothing logged, and the rows were unreachable
 * forever after: every query in the product is scoped by tenantId, and no
 * tenant matched. A churned customer or a "delete my data" request would have
 * looked done and removed a fraction of the data.
 *
 * It was found by accident, deleting a throwaway workspace on production after
 * an unrelated verification: the Tenant went, and 68 rows across 60 models did
 * not.
 *
 * WHAT IS PINNED HERE.
 *
 *   1. COVERAGE, derived from the schema rather than a list. Every model with
 *      a tenantId must be reachable from Tenant by cascading relations. A new
 *      model that hangs off nothing fails this the day it is added, which is
 *      the only way a guarantee like this survives contact with a growing
 *      schema.
 *   2. The delete is COMPLETE against real data. A workspace is filled across
 *      many models, including the relations that used to be missed, and after
 *      deleteTenant() not one row anywhere carries that tenantId.
 *   3. It gets past the Restrict edges. Twenty-six relations between scoped
 *      models are deliberately onDelete: Restrict (a CrewMember owed money by
 *      a CrewInvoice, a Client with Estimates). Those guards are correct and
 *      stay; the fixture below populates one on purpose, because it is exactly
 *      what made a plain cascade fail.
 *   4. No orphan can be created. Writing a row for a tenant that does not
 *      exist is now a foreign-key error rather than a silent success.
 *   5. `tenant.delete()` has ONE caller. The cascade means a direct delete now
 *      either takes the workspace or fails loudly, but "fails loudly" is still
 *      a broken cleanup in whatever called it, so the sanctioned path is the
 *      helper and this pins that nothing else reaches around it.
 *   6. ACCOUNTS, which no foreign key can decide. AuthUser is [PLATFORM] and
 *      unscoped on purpose: one login, any number of workspaces. So a cascade
 *      cannot be right either way: deleting every member would sign someone
 *      out of a workspace that still exists, and deleting none leaves a
 *      credential that authenticates and can reach nothing. The rule is "the
 *      login goes when its LAST workspace does", and both halves are pinned
 *      below, along with the SignupRequest row (an email and a password hash)
 *      that points at the deleted workspace through a back-reference nothing
 *      scoped can see.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before, describe } from "node:test";

import { Prisma } from "@prisma/client";
import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * Every source file the sanctioned-caller guard below scans, repo-relative
 * with forward slashes so the assertion reads like a path a person would type.
 *
 * Same readdirSync walk the other source scans in this suite use. Only code
 * extensions: a real `tenant.delete()` caller has to be code, and matching
 * prose in a .md the way a bare text search did would fail the guard for a
 * sentence describing the rule.
 */
function sourceFiles(dirs: readonly string[] = ["app", "lib", "scripts", "tests"]): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(path.join(ROOT, rel))) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const child = path.join(rel, entry);
      if (statSync(path.join(ROOT, child)).isDirectory()) walk(child);
      else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(child)) out.push(child.split(path.sep).join("/"));
    }
  };
  for (const dir of dirs) walk(dir);
  return out;
}

/* ── 1. Coverage, computed from prisma/schema.prisma ─────────────────────── */

interface ModelBlock {
  name: string;
  lines: string[];
}

function parseModels(schema: string): Map<string, ModelBlock> {
  const models = new Map<string, ModelBlock>();
  let current: ModelBlock | null = null;
  for (const line of schema.split("\n")) {
    const open = line.match(/^\s*model\s+([A-Za-z0-9_]+)\s*\{/);
    if (open) {
      current = { name: open[1], lines: [] };
      models.set(open[1], current);
      continue;
    }
    if (current && /^\s*\}/.test(line)) {
      current = null;
      continue;
    }
    if (current) current.lines.push(line);
  }
  return models;
}

describe("every tenant-scoped model is reachable from Tenant", () => {
  const schema = readFileSync(path.join(ROOT, "prisma/schema.prisma"), "utf8");
  const models = parseModels(schema);
  const scoped = [...models.values()]
    .filter((m) => m.lines.some((l) => /^\s*tenantId\s+String/.test(l)))
    .map((m) => m.name);

  /** Models whose deletion is guaranteed by a cascading parent. */
  function cascadingParent(model: string): string | null {
    for (const line of models.get(model)!.lines) {
      const rel = line.match(
        /^\s*(\w+)\s+([A-Za-z0-9_]+)(\??)\s+@relation\(([^)]*)\)/,
      );
      if (!rel) continue;
      const [, , target, optional, args] = rel;
      if (optional === "?" || !/onDelete:\s*Cascade/.test(args)) continue;
      if (target === "Tenant") return "Tenant";
      if (scoped.includes(target)) return target;
    }
    return null;
  }

  test("the schema actually has tenant-scoped models to check", () => {
    assert.ok(scoped.length > 200, `expected 200+ scoped models, found ${scoped.length}`);
  });

  test("each one reaches Tenant through cascading relations", () => {
    const unreachable: string[] = [];
    for (const model of scoped) {
      const seen = new Set<string>([model]);
      let node: string | null = model;
      let reached = false;
      while (node) {
        const parent: string | null = cascadingParent(node);
        if (parent === "Tenant") {
          reached = true;
          break;
        }
        if (!parent || seen.has(parent)) break;
        seen.add(parent);
        node = parent;
      }
      if (!reached) unreachable.push(model);
    }
    assert.deepEqual(
      unreachable,
      [],
      `These models carry a tenantId but nothing deletes them when their ` +
        `workspace is deleted. Give each one either its own ` +
        `\`tenant Tenant @relation(..., onDelete: Cascade)\` or a required ` +
        `cascading relation to a model that has one:\n  ${unreachable.join("\n  ")}`,
    );
  });

  test("the deliberate Restrict guards are still there", () => {
    // If this number falls to zero, someone "fixed" workspace deletion by
    // deleting the protections instead, and a crew member owed money became
    // deletable. deleteTenant() exists precisely so that is never the trade.
    const restrict = schema.match(/onDelete:\s*Restrict/g) ?? [];
    assert.ok(
      restrict.length >= 20,
      `expected the Restrict guards to survive, found ${restrict.length}`,
    );
  });
});

/* ── 2. One sanctioned caller ────────────────────────────────────────────── */

describe("tenant.delete() is not reached around", () => {
  test("only scripts/delete-tenant.ts calls it", () => {
    // Walked in Node rather than shelled out to ripgrep. This used to run
    // `rg`, which is not installed on the CI runner: the call threw
    // `spawnSync rg ENOENT`, so from the day the unit job started running this
    // file the guard reported a failure without ever checking anything. A
    // guard that cannot run is worse than no guard, because the red is
    // indistinguishable from a real violation and gets treated as noise.
    const hits = sourceFiles()
      .filter((rel) => /tenant\.delete\(/.test(readFileSync(path.join(ROOT, rel), "utf8")))
      // This file states the banned call in its own assertion and message, so
      // it matches itself. Excluded by name rather than by softening the
      // pattern, which would let a real caller hide behind the same trick.
      .filter((f) => f !== "tests/platform/tenant-delete-cascade.integration.test.ts")
      .sort();
    assert.deepEqual(
      hits,
      ["scripts/delete-tenant.ts"],
      "Call deleteTenant() from scripts/delete-tenant.ts instead: a bare " +
        "tenant.delete() cannot get past the Restrict edges between scoped " +
        "models, so it either fails or leaves the caller thinking it worked.",
    );
  });
});

/* ── 3 & 4. Against a real database ──────────────────────────────────────── */

describe("deleting a workspace removes every row in it", () => {
  let db: EphemeralDb | null = null;
  let prismaUnsafe: typeof import("../../lib/prisma").prismaUnsafe;
  let deleteTenant: typeof import("../../scripts/delete-tenant").deleteTenant;
  let pruneOrphanedAccounts:
    typeof import("../../scripts/delete-tenant").pruneOrphanedAccounts;

  before(async () => {
    db = await startDatabase();
    if (!db) return;
    // Set before the first import of lib/prisma: the client reads the URL at
    // construction, and deleteTenant() closes over that same module instance.
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    ({ prismaUnsafe } = await import("../../lib/prisma"));
    ({ deleteTenant, pruneOrphanedAccounts } = await import("../../scripts/delete-tenant"));
  });

  after(async () => {
    await db?.stop();
  });

  test("a filled workspace leaves nothing behind, Restrict edges included", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `cascade-${Date.now()}`, name: "Cascade Fixture", status: "ACTIVE" },
      select: { id: true },
    });
    const tenantId = tenant.id;

    // Two Restrict edges on purpose, because they are what a plain cascade
    // cannot get past: Project.client and ProjectLocation.location are both
    // onDelete: Restrict, so neither the Client nor the Location can go until
    // the rows referencing them have. Deleting in one sweep fails here; this
    // is the ordering the helper exists to do.
    const client = await prismaUnsafe.client.create({
      data: { tenantId, name: "Fixture Client" },
      select: { id: true },
    });
    const project = await prismaUnsafe.project.create({
      data: { tenantId, name: "Fixture Project", clientId: client.id },
      select: { id: true },
    });
    const location = await prismaUnsafe.location.create({
      data: { tenantId, name: "Fixture Location" },
      select: { id: true },
    });
    await prismaUnsafe.projectLocation.create({
      data: { tenantId, projectId: project.id, locationId: location.id },
      select: { id: true },
    });

    const before = await countRowsFor(tenantId);
    assert.ok(before > 0, "the fixture wrote nothing");

    const result = await deleteTenant(tenantId);
    // `totalRows` counts only what the function deleted ITSELF. A child the
    // database cascaded away is gone before its own deleteMany runs, so it is
    // reported as zero. The count is a report, not the guarantee; the row
    // sweep below is the guarantee.
    assert.ok(result.totalRows > 0, "reported deleting nothing at all");

    const after = await countRowsFor(tenantId);
    assert.equal(after, 0, "rows survived their workspace");

    const stillThere = await prismaUnsafe.tenant.findUnique({ where: { id: tenantId } });
    assert.equal(stillThere, null, "the tenant row survived");
  });

  /* ── Accounts, which no foreign key can decide for us ──────────────────── */

  test("a login whose last workspace goes is removed with it", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const solo = await makeWorkspace("solo");
    const user = await makeAccount("solo-member@example.test");
    await joinWorkspace(solo, user);

    // An outstanding recovery token. It hangs off AuthUser with
    // onDelete: Cascade, so it must not outlive the login it recovers.
    await prismaUnsafe.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: `hash-${user.id}`,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const result = await deleteTenant(solo);

    assert.deepEqual(result.accountsDeleted, ["solo-member@example.test"]);
    assert.deepEqual(result.accountsKept, []);
    assert.equal(
      await prismaUnsafe.authUser.count({ where: { id: user.id } }),
      0,
      "the login outlived its only workspace: it can still authenticate and " +
        "can never reach anything",
    );
    assert.equal(
      await prismaUnsafe.passwordResetToken.count({ where: { userId: user.id } }),
      0,
      "a live password-reset token outlived the account it recovers",
    );
  });

  test("a login that is in another workspace survives", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const doomed = await makeWorkspace("doomed");
    const survivor = await makeWorkspace("survivor");
    const user = await makeAccount("two-workspaces@example.test");
    await joinWorkspace(doomed, user);
    await joinWorkspace(survivor, user);

    const result = await deleteTenant(doomed);

    assert.deepEqual(result.accountsKept, ["two-workspaces@example.test"]);
    assert.deepEqual(result.accountsDeleted, []);
    assert.equal(
      await prismaUnsafe.authUser.count({ where: { id: user.id } }),
      1,
      "deleting one workspace signed the person out of the other one too",
    );

    await deleteTenant(survivor);
    assert.equal(
      await prismaUnsafe.authUser.count({ where: { id: user.id } }),
      0,
      "the login survived after its LAST workspace went as well",
    );
  });

  test("the signup that created the workspace goes with it", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    const tenantId = await makeWorkspace("from-signup");
    await prismaUnsafe.signupRequest.create({
      data: {
        email: "signup@example.test",
        companyName: "From Signup",
        // A real scrypt hash. The point of removing this row is that a
        // password hash for a deleted workspace should not persist.
        passwordHash: "scrypt$fake$fake",
        tokenHash: `signup-token-${tenantId}`,
        homeMarket: "Chicago",
        expiresAt: new Date(Date.now() + 60_000),
        createdTenantId: tenantId,
      },
    });
    // A second signup for a DIFFERENT workspace, which must not be touched.
    const other = await makeWorkspace("other-signup");
    await prismaUnsafe.signupRequest.create({
      data: {
        email: "other@example.test",
        companyName: "Other",
        passwordHash: "scrypt$fake$fake",
        tokenHash: `signup-token-${other}`,
        homeMarket: "Chicago",
        expiresAt: new Date(Date.now() + 60_000),
        createdTenantId: other,
      },
    });

    const result = await deleteTenant(tenantId);

    assert.equal(result.signupRequestsDeleted, 1);
    assert.equal(
      await prismaUnsafe.signupRequest.count({ where: { createdTenantId: tenantId } }),
      0,
      "a password hash for a deleted workspace is still on disk",
    );
    assert.equal(
      await prismaUnsafe.signupRequest.count({ where: { createdTenantId: other } }),
      1,
      "deleting one workspace took another workspace's signup with it",
    );
  });

  /* ── The sweep for accounts orphaned before any of this existed ────────── */

  test("the prune finds a login left behind by an earlier delete", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    // Exactly the production case: a workspace deleted before deleteTenant()
    // handled accounts, so the login is stranded with no tenant to reach it.
    const stranded = await makeAccount("stranded@example.test");
    await prismaUnsafe.authUser.update({
      where: { id: stranded.id },
      data: { createdAt: daysAgo(30) },
    });

    // A login that still has a workspace, which must never be swept.
    const inUse = await makeAccount("in-use@example.test");
    await prismaUnsafe.authUser.update({
      where: { id: inUse.id },
      data: { createdAt: daysAgo(30) },
    });
    await joinWorkspace(await makeWorkspace("prune-keeps"), inUse);

    // Inclusion rather than a whole-list match: the prune reads every account
    // in the database, so pinning the exact list would make this test fail
    // whenever an unrelated one leaves an account behind.
    const dry = await pruneOrphanedAccounts();
    assert.ok(dry.orphaned.includes("stranded@example.test"));
    assert.ok(!dry.orphaned.includes("in-use@example.test"));
    assert.equal(dry.dryRun, true);
    assert.equal(
      await prismaUnsafe.authUser.count({ where: { id: stranded.id } }),
      1,
      "the default run deleted something: it is supposed to only report",
    );

    const wet = await pruneOrphanedAccounts({ dryRun: false });
    assert.ok(wet.orphaned.includes("stranded@example.test"));
    assert.equal(await prismaUnsafe.authUser.count({ where: { id: stranded.id } }), 0);
    assert.equal(
      await prismaUnsafe.authUser.count({ where: { id: inUse.id } }),
      1,
      "swept a login that still belongs to a workspace",
    );
  });

  test("a just-created login is held back, not swept", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");

    // scripts/provision-user.ts writes AuthUser and Membership as two separate
    // statements, so mid-provision an account really does exist with no
    // membership. Without the age floor a prune running at that moment would
    // delete the account out from under it. This is that instant.
    const midProvision = await makeAccount("mid-provision@example.test");

    const result = await pruneOrphanedAccounts({ dryRun: false });

    assert.ok(
      !result.orphaned.includes("mid-provision@example.test"),
      "pruned an account created seconds ago, which is a live provision",
    );
    assert.ok(result.tooRecent >= 1, "the held-back account was not reported");
    assert.equal(await prismaUnsafe.authUser.count({ where: { id: midProvision.id } }), 1);

    // The floor is a delay, not an exemption: a provision that died halfway
    // leaves a real orphan, and tomorrow's sweep takes it.
    await prismaUnsafe.authUser.update({
      where: { id: midProvision.id },
      data: { createdAt: daysAgo(2) },
    });
    const later = await pruneOrphanedAccounts({ dryRun: false });
    assert.ok(later.orphaned.includes("mid-provision@example.test"));
    assert.equal(await prismaUnsafe.authUser.count({ where: { id: midProvision.id } }), 0);
  });

  let seq = 0;

  function daysAgo(days: number): Date {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  }

  async function makeWorkspace(label: string): Promise<string> {
    seq += 1;
    const { id } = await prismaUnsafe.tenant.create({
      data: { slug: `acct-${label}-${seq}`, name: `Account ${label}`, status: "ACTIVE" },
      select: { id: true },
    });
    return id;
  }

  async function makeAccount(email: string): Promise<{ id: string; email: string }> {
    return prismaUnsafe.authUser.create({
      data: { email, passwordHash: "scrypt$fake$fake" },
      select: { id: true, email: true },
    });
  }

  /** Membership.clerkUserId holds the AuthUser id for native logins. */
  async function joinWorkspace(
    tenantId: string,
    user: { id: string; email: string },
  ): Promise<void> {
    await prismaUnsafe.membership.create({
      data: { tenantId, clerkUserId: user.id, email: user.email, role: "OWNER" },
    });
  }

  /**
   * KEEP THIS LAST. The foreign-key violation is fatal to the pglite socket:
   * the server drops the connection and every query after it fails with
   * "Server has closed the connection", whatever it was testing. Adding a test
   * below this one silently breaks that test rather than this one.
   */
  test("a row cannot be written for a tenant that does not exist", async (t) => {
    if (!db) return t.skip("no database available (pglite-socket unavailable)");
    await assert.rejects(
      () =>
        prismaUnsafe.client.create({
          data: { tenantId: "no-such-tenant-at-all", name: "Orphan" },
        }),
      /Foreign key constraint|violates foreign key/i,
      "an orphan was accepted, so the Tenant foreign key is missing",
    );
  });

  /** Rows carrying this tenantId across every scoped model. */
  async function countRowsFor(tenantId: string): Promise<number> {
    const scoped = Prisma.dmmf.datamodel.models.filter((m) =>
      m.fields.some((f) => f.name === "tenantId"),
    );
    type Countable = { count(args: { where: { tenantId: string } }): Promise<number> };
    let total = 0;
    for (const model of scoped) {
      const key = model.name.charAt(0).toLowerCase() + model.name.slice(1);
      const delegate = (prismaUnsafe as unknown as Record<string, Partial<Countable>>)[key];
      if (!delegate?.count) continue;
      total += await delegate.count({ where: { tenantId } });
    }
    return total;
  }
});
