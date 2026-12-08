/**
 * lib/tenant-context.ts, AsyncLocalStorage tenant context (Layer A of the
 * three-layer isolation design).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  runWithTenant,
  withTenant,
  getTenant,
  requireTenant,
  TenantContextError,
} from "../../lib/tenant-context";

/**
 * A thenable that resolves the CURRENT tenant at subscription time, models
 * Prisma's lazy PrismaPromise, which executes on await, not on call.
 */
function lazyTenantProbe(): Promise<string> {
  return {
    then(resolve: (v: string) => void, reject: (e: unknown) => void) {
      try {
        resolve(requireTenant().tenantId);
      } catch (err) {
        reject(err);
      }
    },
  } as Promise<string>;
}

describe("tenant context", () => {
  test("getTenant returns undefined outside a tenant scope", () => {
    assert.equal(getTenant(), undefined);
  });

  test("requireTenant throws TenantContextError outside a tenant scope", () => {
    assert.throws(() => requireTenant(), TenantContextError);
  });

  test("runWithTenant provides the context inside the callback", () => {
    const result = runWithTenant({ tenantId: "t_a" }, () => {
      const ctx = requireTenant();
      assert.equal(ctx.tenantId, "t_a");
      return "done";
    });
    assert.equal(result, "done");
  });

  test("context carries optional identity fields", () => {
    runWithTenant(
      { tenantId: "t_a", userId: "u_1", role: "OWNER" },
      () => {
        const ctx = requireTenant();
        assert.equal(ctx.userId, "u_1");
        assert.equal(ctx.role, "OWNER");
      }
    );
  });

  test("context propagates across await boundaries", async () => {
    await runWithTenant({ tenantId: "t_async" }, async () => {
      await new Promise((r) => setTimeout(r, 5));
      assert.equal(requireTenant().tenantId, "t_async");
    });
  });

  test("nested scopes override and restore", () => {
    runWithTenant({ tenantId: "outer" }, () => {
      runWithTenant({ tenantId: "inner" }, () => {
        assert.equal(requireTenant().tenantId, "inner");
      });
      assert.equal(requireTenant().tenantId, "outer");
    });
  });

  test("context does not leak after the scope exits", () => {
    runWithTenant({ tenantId: "t_a" }, () => undefined);
    assert.equal(getTenant(), undefined);
  });
});

describe("withTenant (async runner)", () => {
  test("awaits lazy thenables INSIDE the scope (the Prisma lazy-query case)", async () => {
    const got = await withTenant({ tenantId: "t_lazy" }, () => lazyTenantProbe());
    assert.equal(got, "t_lazy");
  });

  test("documents the runWithTenant pitfall it exists to fix", async () => {
    // Returning an un-awaited lazy query out of the sync runner executes it
    // outside the scope → fails closed.
    await assert.rejects(
      async () => await runWithTenant({ tenantId: "t_lazy" }, () => lazyTenantProbe()),
      TenantContextError
    );
  });

  test("passes through plain values and async results", async () => {
    assert.equal(await withTenant({ tenantId: "t_a" }, () => 42), 42);
    assert.equal(
      await withTenant({ tenantId: "t_a" }, async () => {
        await new Promise((r) => setTimeout(r, 1));
        return requireTenant().tenantId;
      }),
      "t_a"
    );
  });

  test("propagates rejections", async () => {
    await assert.rejects(
      withTenant({ tenantId: "t_a" }, async () => {
        throw new Error("boom");
      }),
      /boom/
    );
  });
});
