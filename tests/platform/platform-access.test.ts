/**
 * lib/platform/access.ts, the platform-owner gate for the cross-tenant
 * command center. Env-based allowlist of AuthUser IDs. SECURE DEFAULT:
 * with nothing configured, nobody is an owner (fail closed).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { platformOwnerIds, isPlatformOwner } from "../../lib/platform/access";
import { requirePlatformOwnerWithDependencies } from "../../lib/platform/guard";

describe("platform owner gate", () => {
  test("no env configured → nobody is an owner", () => {
    assert.equal(platformOwnerIds({}).size, 0);
    assert.equal(isPlatformOwner("user_1", {}), false);
    assert.equal(isPlatformOwner("user_1", { PLATFORM_OWNER_USER_IDS: "" }), false);
  });

  test("parses a comma-separated list, trimming whitespace + empties", () => {
    const ids = platformOwnerIds({ PLATFORM_OWNER_USER_IDS: " user_a , user_b ,, user_c " });
    assert.deepEqual([...ids].sort(), ["user_a", "user_b", "user_c"]);
  });

  test("isPlatformOwner matches only listed ids", () => {
    const env = { PLATFORM_OWNER_USER_IDS: "user_owner,user_staff" };
    assert.equal(isPlatformOwner("user_owner", env), true);
    assert.equal(isPlatformOwner("user_staff", env), true);
    assert.equal(isPlatformOwner("user_random", env), false);
  });

  test("null/undefined userId is never an owner", () => {
    const env = { PLATFORM_OWNER_USER_IDS: "user_owner" };
    assert.equal(isPlatformOwner(null, env), false);
    assert.equal(isPlatformOwner(undefined, env), false);
  });

  test("executes denial for anonymous, invalid-current-session, and non-owner requests", async () => {
    const denied = Symbol("not-found");
    const deny = (): never => { throw denied; };
    const session = { uid: "owner-id" } as never;

    await assert.rejects(
      requirePlatformOwnerWithDependencies({
        loadSession: async () => null,
        loadCurrentContext: async () => ({}),
        ownerCheck: () => true,
        deny,
      }),
      (error) => error === denied,
    );

    for (const invalidState of ["stale-token-version", "revoked-session", "inactive-membership"]) {
      let contextChecks = 0;
      await assert.rejects(
        requirePlatformOwnerWithDependencies({
          loadSession: async () => session,
          loadCurrentContext: async () => {
            contextChecks += 1;
            return null;
          },
          ownerCheck: () => true,
          deny,
        }),
        (error) => error === denied,
        invalidState,
      );
      assert.equal(contextChecks, 1, `${invalidState} must pass through current-session validation`);
    }

    let ownerChecks = 0;
    await assert.rejects(
      requirePlatformOwnerWithDependencies({
        loadSession: async () => session,
        loadCurrentContext: async () => ({}),
        ownerCheck: () => {
          ownerChecks += 1;
          return false;
        },
        deny,
      }),
      (error) => error === denied,
    );
    assert.equal(ownerChecks, 1);

    assert.equal(await requirePlatformOwnerWithDependencies({
      loadSession: async () => session,
      loadCurrentContext: async () => ({}),
      ownerCheck: (userId) => userId === "owner-id",
      deny,
    }), "owner-id");
  });

  test("platform guard rejects stale and individually revoked sessions before owner authorization", () => {
    const guard = readFileSync(resolve(process.cwd(), "lib/platform/guard.ts"), "utf8");
    assert.match(guard, /tenantContextFromSession\(session\)/);
    assert.match(guard, /if\s*\(!currentContext\)\s*return\s+deny\(\)/);
    assert.ok(
      guard.indexOf("loadCurrentContext(session)") < guard.lastIndexOf("ownerCheck(session.uid)"),
      "persisted tokenVersion and live UserSession must be checked before platform-owner allowlisting",
    );
  });
});
