/**
 * AN INVITATION HAS TO CARRY THE GRANT, NOT JUST THE ROLE.
 *
 * MembershipInvite held a role and nothing else, and accepting one created a
 * membership at the `permissions` column's `{}` default. So the first run for
 * every non-admin teammate this product has ever invited was: sign in, land on
 * Getting Started, read "Ask the owner of this workspace for the sections you
 * need", and have no control on the page that would ask. Zero grants was not
 * an edge case in the invite path. It was the ONLY thing the invite path could
 * produce.
 *
 * The rule is now stated once in `inviteGrantIsSufficient` and enforced in
 * three places that must agree: the create route refuses to write the row, the
 * invite form refuses to submit it, and the accept route writes whatever the
 * invitation actually carried onto the new membership.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { inviteGrantIsSufficient } from "../../lib/membership-invites";
import {
  APP_SECTION_KEYS,
  decidePathAccess,
  grantedSections,
  parseSectionGrants,
  roleHoldsAllSections,
  serializeSectionGrants,
  type AppSection,
} from "../../lib/section-permissions";

const read = (rel: string) =>
  readFileSync(path.join(process.cwd(), rel), "utf8");

describe("an invitation may not confer nothing", () => {
  test("a member or field producer needs at least one section", () => {
    for (const role of ["MEMBER", "FIELD_PRODUCER"]) {
      assert.equal(
        inviteGrantIsSufficient(role, []),
        false,
        `${role} invited with no sections would arrive unable to open anything`,
      );
      for (const section of APP_SECTION_KEYS) {
        assert.equal(
          inviteGrantIsSufficient(role, [section]),
          true,
          `${role} holding ${section} has somewhere to work`,
        );
      }
    }
  });

  test("an admin needs none, because the ROLE already holds every section", () => {
    // Not an exemption written into the invite rule: it is the section layer's
    // own answer. If `roleHoldsAllSections` ever stops being true for ADMIN,
    // this rule tightens with it rather than staying behind.
    for (const role of ["OWNER", "ADMIN"]) {
      assert.equal(roleHoldsAllSections(role), true);
      assert.equal(inviteGrantIsSufficient(role, []), true);
    }
  });

  test("an unrecognised role is not let through by the empty list", () => {
    // Deny by default, the property the whole section layer is built on.
    for (const role of ["", "member", "SUPERADMIN", null, undefined]) {
      assert.equal(
        inviteGrantIsSufficient(role, []),
        false,
        `${String(role)} must not pass with no sections`,
      );
    }
  });

  test("the create route asks the shared rule rather than its own", () => {
    const route = read("app/api/system/invites/route.ts");
    assert.match(route, /inviteGrantIsSufficient\(value\.role, value\.sections\)/);
    assert.ok(
      !/role\s*!==\s*"ADMIN"/.test(route),
      "the route must not compare role strings itself; that is the second " +
        "authority this rule exists to avoid",
    );
    // And the grant is written through the serialiser, so an unknown key can
    // never reach the column and the stored order is canonical.
    assert.match(route, /permissions: serializeSectionGrants\(sections\)/);
  });

  test("the invite form blocks before the round trip, on the same condition", () => {
    const form = read("components/system/UsersManager.tsx");
    assert.match(
      form,
      /!selectedUser && !roleGrantsEverything && sections\.length === 0/,
    );
    // The picker is SHARED with the edit panel rather than a second copy, so
    // the two paths cannot describe the same grant differently.
    assert.equal(
      form.match(/<SectionGrantPicker/g)?.length,
      2,
      "both the edit panel and the invite form must use the one picker",
    );
    assert.match(form, /body: JSON\.stringify\(\{ email, role, sections \}\)/);
  });
});

describe("what the invitation carries is what the membership gets", () => {
  test("the resolver reads the stored grants off the invite row", () => {
    const resolver = read("lib/public-tokens.ts");
    assert.match(resolver, /permissions: true/);
    assert.match(resolver, /sections: parseSectionGrants\(row\.permissions\)/);
  });

  test("accepting writes them onto the new membership", () => {
    const accept = read("app/api/auth/invites/[token]/accept/route.ts");
    assert.match(
      accept,
      /permissions: serializeSectionGrants\(resolved\.sections\)/,
      "without this the membership takes the column default and the teammate " +
        "arrives holding nothing, which is the whole defect",
    );
  });

  test("a granted invite opens exactly what it named, and nothing else", () => {
    // The round trip the two routes perform, end to end: what an owner ticks
    // is serialised onto the invite, parsed back out on accept, serialised
    // onto the membership, and read by the gate. Every step is the real
    // function, so a change to any of them fails here.
    const chosen: AppSection[] = ["production", "pre_pro"];

    const onInvite = serializeSectionGrants(chosen);
    const carried = parseSectionGrants(onInvite);
    const onMembership = serializeSectionGrants(carried);
    const held = grantedSections("MEMBER", onMembership);

    assert.deepEqual(held, carried);
    assert.deepEqual(held, ["production", "pre_pro"]);

    const authority = { role: "MEMBER", sections: held };
    assert.equal(decidePathAccess("/app/production/projects", authority).allow, true);
    assert.equal(decidePathAccess("/app/pre-pro", authority).allow, true);
    assert.equal(decidePathAccess("/app/financials", authority).allow, false);
    assert.equal(decidePathAccess("/app/estimates", authority).allow, false);
  });

  test("an admin invitation stores nothing and still holds everything", () => {
    // The row stays empty so it can never assert a grant that disagrees with
    // the role; the role does the work on every read.
    const stored = serializeSectionGrants([]);
    assert.deepEqual(parseSectionGrants(stored), []);
    assert.deepEqual(grantedSections("ADMIN", stored), [...APP_SECTION_KEYS]);
    assert.equal(
      decidePathAccess("/app/financials", {
        role: "ADMIN",
        sections: grantedSections("ADMIN", stored),
      }).allow,
      true,
    );
  });
});

test("accepting an invitation reports no further sign-in step", () => {
  const accept = readFileSync("app/api/auth/invites/[token]/accept/route.ts", "utf8");
  // Where the joiner is sent, and the route/form agreement behind it, are
  // pinned in accepted-invite-lands-in-the-workspace.test.ts. This is the
  // response body that told a caller a sign-in was still owed.
  assert.doesNotMatch(accept, /signInRequired: !existing/);
  assert.match(accept, /signInRequired: false/);
});
