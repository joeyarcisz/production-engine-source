/**
 * lib/tenant-scope.ts, the PURE arg transform at the heart of the Prisma
 * scoping extension (Layer B). Factored out of the client so the isolation
 * logic is exhaustively unit-testable with no database.
 *
 * Contract:
 *  - [PLATFORM]/[ROOT] models: args pass through untouched, no context needed.
 *  - [SCOPED] models outside a tenant scope: throw (fail closed).
 *  - Writes are stamped (caller-supplied tenantId is overridden).
 *  - List/aggregate reads get `where` AND-ed with { tenantId }.
 *  - Unique-key ops (findUnique/update/delete/upsert) are allowed only when
 *    the where clause carries the context tenantId (composite uniques include
 *    tenantId by schema design); otherwise throw and direct to lib/tenant-db.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  applyTenantScope,
  TenantScopeError,
  TenantScopeWriteError,
} from "../../lib/tenant-scope";
import { TenantContextError } from "../../lib/tenant-context";

const ctx = { tenantId: "t_a" };

function scope(model: string, operation: string, args: Record<string, unknown>, c = ctx) {
  return applyTenantScope({ model, operation, args }, c);
}

describe("platform + root models pass through", () => {
  test("PlanTier findMany is untouched and needs no context", () => {
    const args = { where: { key: "STUDIO" } };
    assert.deepEqual(applyTenantScope({ model: "PlanTier", operation: "findMany", args }, undefined), args);
  });

  test("StripeEvent create is untouched and needs no context", () => {
    const args = { data: { id: "evt_1", type: "checkout.session.completed", payload: {} } };
    assert.deepEqual(applyTenantScope({ model: "StripeEvent", operation: "create", args }, undefined), args);
  });

  test("Tenant (root) findMany is untouched", () => {
    const args = { where: { slug: "acme" } };
    assert.deepEqual(applyTenantScope({ model: "Tenant", operation: "findMany", args }, undefined), args);
  });
});

describe("fail closed", () => {
  test("scoped op without tenant context throws TenantContextError", () => {
    assert.throws(
      () => applyTenantScope({ model: "Membership", operation: "findMany", args: {} }, undefined),
      TenantContextError
    );
  });

  test("unknown model throws (forces registry membership)", () => {
    assert.throws(
      () => scope("NotARealModel", "findMany", {}),
      TenantScopeError
    );
  });

  test("unrecognized operation on a scoped model throws", () => {
    assert.throws(() => scope("Membership", "findRaw", {}), TenantScopeError);
  });
});

describe("write stamping", () => {
  test("create stamps tenantId into data", () => {
    const out = scope("Membership", "create", { data: { clerkUserId: "u1", email: "a@b.c" } });
    assert.deepEqual(out.data, { clerkUserId: "u1", email: "a@b.c", tenantId: "t_a" });
  });

  test("create overrides a caller-supplied foreign tenantId", () => {
    const out = scope("Membership", "create", { data: { tenantId: "t_evil", email: "a@b.c" } });
    assert.equal((out.data as Record<string, unknown>).tenantId, "t_a");
  });

  test("createMany stamps every element", () => {
    const out = scope("Membership", "createMany", {
      data: [{ email: "a@b.c" }, { email: "d@e.f", tenantId: "t_evil" }],
    });
    const rows = out.data as Array<Record<string, unknown>>;
    assert.equal(rows[0].tenantId, "t_a");
    assert.equal(rows[1].tenantId, "t_a");
  });
});

describe("read/aggregate filtering", () => {
  test("findMany ANDs the tenant filter with the caller where", () => {
    const out = scope("Membership", "findMany", { where: { role: "ADMIN" } });
    assert.deepEqual(out.where, { AND: [{ role: "ADMIN" }, { tenantId: "t_a" }] });
  });

  test("findMany with no where gets the tenant filter", () => {
    const out = scope("Membership", "findMany", {});
    assert.deepEqual(out.where, { AND: [{}, { tenantId: "t_a" }] });
  });

  for (const op of ["findFirst", "count", "aggregate", "groupBy", "updateMany", "deleteMany"]) {
    test(`${op} is tenant-filtered`, () => {
      const out = scope("Membership", op, { where: { email: "a@b.c" } });
      assert.deepEqual(out.where, { AND: [{ email: "a@b.c" }, { tenantId: "t_a" }] });
    });
  }

  test("a caller-supplied foreign tenantId in where cannot widen the filter", () => {
    const out = scope("Membership", "findMany", { where: { tenantId: "t_evil" } });
    // Intersection of t_evil and t_a, matches nothing, leaks nothing.
    assert.deepEqual(out.where, { AND: [{ tenantId: "t_evil" }, { tenantId: "t_a" }] });
  });
});

describe("field-producer project scope", () => {
  const restricted = {
    tenantId: "t_a",
    accessibleProjectIds: ["p_allowed"],
  };

  test("project lists are limited to assigned ids", () => {
    const out = applyTenantScope(
      { model: "Project", operation: "findMany", args: {} },
      restricted,
    );
    assert.deepEqual(out.where, {
      AND: [{}, { tenantId: "t_a" }, { id: { in: ["p_allowed"] } }],
    });
  });

  test("project-child lists are limited to assigned projects", () => {
    const out = applyTenantScope(
      { model: "CallSheet", operation: "findMany", args: {} },
      restricted,
    );
    assert.deepEqual(out.where, {
      AND: [{}, { tenantId: "t_a" }, { projectId: { in: ["p_allowed"] } }],
    });
  });

  test("unique project-child reads preserve the unique key and add scope", () => {
    const out = applyTenantScope(
      { model: "CallSheet", operation: "findUnique", args: { where: { id: "c1" } } },
      restricted,
    );
    assert.deepEqual(out.where, {
      id: "c1",
      tenantId: "t_a",
      AND: [{ projectId: { in: ["p_allowed"] } }],
    });
  });

  test("creates are allowed only inside assigned projects", () => {
    const allowed = applyTenantScope(
      {
        model: "CallSheet",
        operation: "create",
        args: { data: { projectId: "p_allowed", title: "Day 1" } },
      },
      restricted,
    );
    assert.equal((allowed.data as Record<string, unknown>).tenantId, "t_a");
    assert.throws(
      () =>
        applyTenantScope(
          {
            model: "CallSheet",
            operation: "create",
            args: { data: { projectId: "p_other", title: "Day 1" } },
          },
          restricted,
        ),
      TenantScopeError,
    );
  });

  test("tenant-wide donor-blocked models return no rows", () => {
    const out = applyTenantScope(
      { model: "Contact", operation: "findMany", args: {} },
      restricted,
    );
    assert.deepEqual(out.where, {
      AND: [{}, { tenantId: "t_a" }, { id: { in: [] } }],
    });
  });

  test("every scoped schema model with projectId is registered", () => {
    const schema = readFileSync(resolve("prisma/schema.prisma"), "utf8");
    const source = readFileSync(resolve("lib/tenant-scope.ts"), "utf8");
    const models = [...schema.matchAll(/^model\s+(\w+)\s+\{([\s\S]*?)^\}/gm)]
      .filter((match) => /^\s+projectId\s+String\??/m.test(match[2] ?? ""))
      .map((match) => match[1]);
    for (const model of models) {
      assert.match(source, new RegExp(`"${model}"`), `${model} is missing`);
    }
  });
});

describe("unique-key operations are gated", () => {
  test("findUnique passes when the composite where carries the context tenantId", () => {
    const args = {
      where: { tenantId_clerkUserId: { tenantId: "t_a", clerkUserId: "u1" } },
    };
    assert.deepEqual(scope("Membership", "findUnique", args), args);
  });

  test("findUnique with a direct tenantId unique passes (TenantConfig)", () => {
    const args = { where: { tenantId: "t_a" } };
    assert.deepEqual(scope("TenantConfig", "findUnique", args), args);
  });

  test("findUnique without tenantId in where gets the tenant INJECTED", () => {
    const out = scope("Membership", "findUnique", { where: { id: "m1" } });
    assert.deepEqual(out.where, { id: "m1", tenantId: "t_a" });
  });

  test("findUnique with a MISMATCHED tenantId throws", () => {
    assert.throws(
      () =>
        scope("Membership", "findUnique", {
          where: { tenantId_clerkUserId: { tenantId: "t_evil", clerkUserId: "u1" } },
        }),
      TenantScopeError
    );
  });

  for (const op of ["update", "delete", "findUniqueOrThrow"]) {
    test(`${op} by bare id gets the tenant INJECTED (auto-scope)`, () => {
      const out = scope("Membership", op, { where: { id: "m1" } });
      assert.deepEqual((out.where as Record<string, unknown>).tenantId, "t_a");
    });
    test(`${op} naming a FOREIGN tenant still throws`, () => {
      assert.throws(
        () => scope("Membership", op, { where: { id: "m1", tenantId: "t_evil" } }),
        TenantScopeError
      );
    });
  }

  test("upsert requires tenant-carrying where AND stamps the create side", () => {
    const out = scope("TenantConfig", "upsert", {
      where: { tenantId: "t_a" },
      create: { companyName: "Acme", homeMarket: "DFW", documentNumberPrefix: "ACME" },
      update: { companyName: "Acme 2", tenantId: "t_evil" },
    });
    assert.equal((out.create as Record<string, unknown>).tenantId, "t_a");
    // The update side may never move a row across tenants.
    assert.equal((out.update as Record<string, unknown>).tenantId, undefined);
    // Bare-unique upsert now auto-scopes (injection) rather than throwing.
    const scopedUpsert = scope("TenantConfig", "upsert", { where: { id: "c1" }, create: {}, update: {} });
    assert.deepEqual((scopedUpsert.where as Record<string, unknown>).tenantId, "t_a");
  });
});

describe("client-level billing write gate (GLM Admin clone seam)", () => {
  const RO = { tenantId: "t_a", writable: false } as const;
  const RW = { tenantId: "t_a", writable: true } as const;

  test("mutations throw TenantScopeWriteError when the context is read-only", () => {
    for (const op of ["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"]) {
      assert.throws(
        () => applyTenantScope({ model: "Contact", operation: op, args: { where: { tenantId: "t_a" }, data: {} } }, RO),
        TenantScopeWriteError,
        `${op} must be blocked read-only`
      );
    }
  });

  test("reads pass on a read-only context (read-only grace guarantee)", () => {
    const out = applyTenantScope({ model: "Contact", operation: "findMany", args: {} }, RO);
    assert.deepEqual(out.where, { AND: [{}, { tenantId: "t_a" }] });
  });

  test("writable and legacy (undefined) contexts mutate normally", () => {
    for (const ctx of [RW, { tenantId: "t_a" }]) {
      const out = applyTenantScope({ model: "Contact", operation: "create", args: { data: { name: "x" } } }, ctx);
      assert.equal((out.data as Record<string, unknown>).tenantId, "t_a");
    }
  });
});
