/**
 * The route-scope wrapper (lib/route-tenant) is the LOAD-BEARING tenant scope
 * for every cloned API route: Node 22's AsyncLocalStorage.enterWith does not
 * propagate across the callee's awaits (verified empirically during module-1
 * review, the imperative seam left every route querying outside any scope).
 * These tests pin the wrapper's mechanics with an injected resolver.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { withTenantRoute } from "../../lib/route-tenant";
import { getTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";

const CTX = {
  tenantId: "t_route",
  userId: "u1",
  role: "OWNER",
  status: "ACTIVE",
} as unknown as NonNullable<ResolvedRouteContext>;

test("the handler body runs INSIDE the tenant scope with writable stamped", async () => {
  let seen: ReturnType<typeof getTenant>;
  const handler = withTenantRoute(
    async () => {
      seen = getTenant();
      return new Response("ok");
    },
    async () => CTX
  );
  const res = await handler();
  assert.equal(res.status, 200);
  assert.equal(seen?.tenantId, "t_route");
  assert.equal(seen?.writable, true);
});

test("a SUSPENDED tenant's scope is stamped read-only", async () => {
  let seen: ReturnType<typeof getTenant>;
  const handler = withTenantRoute(
    async () => {
      seen = getTenant();
      return new Response("ok");
    },
    async () => ({ ...CTX, status: "SUSPENDED" } as unknown as NonNullable<ResolvedRouteContext>)
  );
  await handler();
  assert.equal(seen?.writable, false);
});

test("no session → handler runs UNSCOPED (its own auth guard 401s)", async () => {
  let seen: ReturnType<typeof getTenant>;
  const handler = withTenantRoute(
    async () => {
      seen = getTenant();
      return new Response("unauthorized", { status: 401 });
    },
    async () => null
  );
  const res = await handler();
  assert.equal(res.status, 401);
  assert.equal(seen, undefined);
});

/**
 * THE ROLE HALF OF THE GATE, through the wrapper rather than through the
 * decision function it calls.
 *
 * 136 route files carried a workspace-admin requirement that used to live only
 * inside the handler. It is now declared in ADMIN_PATHS and enforced here,
 * which means the wrapper has to get two things right that the unit tests
 * cannot see: it must read the METHOD off the request, and it must not refuse
 * work the member's section already covers. `/api/crew-invoices` is the sharp
 * case: submitting, reading and withdrawing an invoice all belong to the
 * section, and PATCH is how one gets approved.
 */
const member = (sections: string[]) =>
  async () =>
    ({
      tenantId: "t_route",
      userId: "u1",
      role: "MEMBER",
      status: "ACTIVE",
      sections,
    }) as unknown as NonNullable<ResolvedRouteContext>;

/**
 * A route that answers 200 whenever the gate above it lets the call through.
 * It takes the request, because that is what the gate reads the method off.
 */
const openHandler = (resolve: () => Promise<ResolvedRouteContext>) =>
  withTenantRoute(async (_request: Request) => new Response("ok"), resolve);

test("a granted member does the ordinary work of their section", async () => {
  const handler = openHandler(member(["crew_invoices"]));
  for (const method of ["GET", "POST", "DELETE"]) {
    const res = await handler(
      new Request("https://x/api/crew-invoices", { method }),
    );
    assert.equal(res.status, 200, `${method} is what the section is for`);
  }
});

test("the same member is refused the SIGN-OFF, and told which requirement failed", async () => {
  const handler = openHandler(member(["crew_invoices"]));
  const res = await handler(
    new Request("https://x/api/crew-invoices", { method: "PATCH" }),
  );
  assert.equal(res.status, 403);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "This action needs a workspace owner or admin.");
  assert.ok(
    !/access to this section/.test(body.error),
    "they DO have the section; saying otherwise sends them to fix the wrong thing",
  );
});

test("a member without the section is refused for the section, not the role", async () => {
  const handler = openHandler(member([]));
  const res = await handler(
    new Request("https://x/api/crew-invoices", { method: "PATCH" }),
  );
  assert.equal(res.status, 403);
  const body = (await res.json()) as { error: string; section: string };
  assert.match(body.error, /access to this section/);
  assert.equal(body.section, "crew_invoices");
});

test("an administrator is refused neither", async () => {
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const handler = openHandler(async () => CTX); // CTX is an OWNER
    const res = await handler(
      new Request("https://x/api/crew-invoices", { method }),
    );
    assert.equal(res.status, 200, `an owner must not be refused ${method}`);
  }
});

test("a method-specific requirement does not leak onto its siblings", async () => {
  // Running QC is the `shoot` section's. Waiving a failure is a decision to
  // deliver something that failed, and lives one segment deeper.
  const handler = openHandler(member(["shoot"]));
  for (const [url, method, status] of [
    ["/api/traffic/qc-passes", "POST", 200],
    ["/api/traffic/qc-passes/abc", "PATCH", 200],
    ["/api/traffic/qc-passes/abc/waive", "POST", 403],
  ] as const) {
    assert.equal(
      (await handler(new Request("https://x" + url, { method }))).status,
      status,
      `${method} ${url}`,
    );
  }
});

test("an ADMIN is refused the two handlers that demand the OWNER", async () => {
  // The route gate no longer fast-paths admins, because PATCH and DELETE on
  // /api/system/users/{id} call requireSystemAdmin({ ownerOnly: true }). An
  // admin used to skip the gate and be refused by the handler a moment later;
  // now the two answers agree, and the message says which role was missing.
  const handler = openHandler(
    async () => ({ ...CTX, role: "ADMIN" }) as unknown as NonNullable<ResolvedRouteContext>,
  );
  const res = await handler(
    new Request("https://x/api/system/users/abc", { method: "DELETE" }),
  );
  assert.equal(res.status, 403);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "This action needs the workspace owner.");
  // The rest of the same tree is still open to them.
  assert.equal(
    (await handler(new Request("https://x/api/system/users"))).status,
    200,
  );
  // And an owner is refused none of it.
  const owner = openHandler(async () => CTX);
  assert.equal(
    (
      await owner(
        new Request("https://x/api/system/users/abc", { method: "DELETE" }),
      )
    ).status,
    200,
  );
});

test("a request whose method cannot be read is denied, not waved through", async () => {
  // Naming a method no ADMIN_PATHS entry lists would SKIP the role check, so
  // the gate refuses instead. A real Request always carries one; this is the
  // fail-closed path for anything that does not.
  const handler = openHandler(member(["crew_invoices"]));
  const res = await handler({ url: "https://x/api/crew-invoices" } as Request);
  assert.equal(res.status, 403);
});

/*
 * BILLING GATE.
 *
 * A workspace that is not writable (SUSPENDED after an expired trial, or
 * CANCELED) keeps its reads and refuses its writes. Enforcement already
 * worked: the Prisma extension throws TenantNotWritableError on any mutation,
 * but it threw inside the handler, where 168 route files catch everything
 * and answer 500. A producer whose trial had lapsed read "Internal server
 * error" on every save, while the 402 and the sentence explaining what to do
 * sat unread on the error object.
 */

const SUSPENDED = {
  ...CTX,
  status: "SUSPENDED",
} as unknown as NonNullable<ResolvedRouteContext>;

function req(method: string) {
  return new Request("http://localhost/api/production/projects", { method });
}

for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
  test(`a read-only workspace refuses ${method} with 402, and says why`, async () => {
    let ran = false;
    const route = withTenantRoute(
      async (_request: Request) => {
        ran = true;
        return new Response("created", { status: 201 });
      },
      async () => SUSPENDED,
    );

    const res = await route(req(method));
    assert.equal(res.status, 402, `${method} should be refused with 402, not run`);
    assert.equal(ran, false, "the handler must not run: it would fail at the database instead");

    const body = (await res.json()) as { error?: string; status?: string };
    // The producer has to be able to act on this. "Internal server error"
    // is what it said before, and it is what the route's own catch says if
    // the refusal is ever moved back below the handler.
    assert.match(String(body.error), /read-only/i);
    assert.match(String(body.error), /billing/i);
    assert.equal(body.status, "SUSPENDED");
  });
}

test("a read-only workspace still serves its reads", async () => {
  let ran = false;
  const route = withTenantRoute(
    async (_request: Request) => {
      ran = true;
      return new Response("ok", { status: 200 });
    },
    async () => SUSPENDED,
  );

  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    ran = false;
    const res = await route(req(method));
    assert.equal(res.status, 200, `${method} must still be served`);
    assert.equal(ran, true, `${method} must reach the handler`);
  }
});

test("the owner is refused too, and a writable workspace is untouched", async () => {
  // The authority gate above this one skips owners outright. This gate must
  // not: an owner is precisely the person who can resolve the billing it
  // asks for, and letting them write would break the read-only guarantee for
  // the one account that matters most.
  assert.equal(SUSPENDED.role, "OWNER");
  const refused = await withTenantRoute(
    async (_request: Request) => new Response("created", { status: 201 }),
    async () => SUSPENDED,
  )(req("POST"));
  assert.equal(refused.status, 402);

  let ran = false;
  const allowed = await withTenantRoute(
    async (_request: Request) => {
      ran = true;
      return new Response("created", { status: 201 });
    },
    async () => CTX,
  )(req("POST"));
  assert.equal(CTX.status, "ACTIVE");
  assert.equal(allowed.status, 201, "an ACTIVE workspace must be unaffected");
  assert.equal(ran, true);
});
