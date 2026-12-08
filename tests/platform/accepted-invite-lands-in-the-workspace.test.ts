/**
 * Accepting an invitation must not land the joiner on a page their invitation
 * cannot open.
 *
 * The form pushed an existing account to /app/system/users, which
 * requireSystemPageAdmin refuses to anyone below admin. An invitation cannot
 * confer OWNER (resolveMembershipInviteToken rejects it) and most confer
 * neither ADMIN nor the system section, so a new MEMBER or FIELD_PRODUCER was
 * bounced out to /app/account: they had just joined a production workspace and
 * landed on their own profile.
 *
 * The form once had two destinations because the accept route minted a session
 * only for someone already signed in, so a brand-new teammate had no cookie and
 * was sent to /sign-in to retype the password they had just chosen. The route
 * now signs in whoever it accepts, so there is one destination and the test
 * below pins the two halves together: the form may only skip /sign-in for as
 * long as the route actually hands out the session.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ADMIN_PATHS } from "../../lib/section-permissions";

const FORM = "app/join/[token]/JoinWorkspaceForm.tsx";
const ACCEPT = "app/api/auth/invites/[token]/accept/route.ts";

/** Comments stripped: this file explains the path it stopped using. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

test("the join form sends an accepted invitation somewhere it can open", () => {
  const source = code(FORM);

  const pushed = [...source.matchAll(/router\.push\(([^)]*)\)/g)]
    .flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((q) => q[1]));
  // Not a vacuous pass: a parse that found nothing would satisfy every
  // assertion below, so the destinations must have actually been read out.
  assert.ok(pushed.length >= 1, `parsed ${pushed.length} push destinations, expected at least 1`);

  const appDestinations = pushed.filter((href) => href.startsWith("/app"));
  assert.ok(
    appDestinations.length >= 1,
    "the join form no longer sends an accepted invitation into the workspace",
  );

  for (const href of appDestinations) {
    for (const entry of ADMIN_PATHS) {
      const prefix = entry.prefix;
      // The wildcard entries cannot be compared as literals; the join form
      // pushes fixed paths, so a prefix match on the literal ones is the
      // whole question.
      if (prefix.includes("*")) continue;
      const under = href === prefix || href.startsWith(`${prefix}/`);
      assert.ok(
        !under,
        `the join form sends an accepted invitation to ${href}, which sits under the admin-gated ${prefix} (${entry.reason}). An invitation cannot confer OWNER and most confer no admin role, so the joiner is redirected straight back out.`,
      );
    }
  }
});

test("no one is sent to sign in, because the accept route signs in whoever it accepts", () => {
  const accept = code(ACCEPT);
  // The session is minted for the user the transaction produced, new or
  // existing. If this narrows again to the already-signed-in caller, the form
  // below would push a brand-new teammate at a workspace page holding no
  // cookie, and they would be bounced straight back out.
  assert.match(
    accept,
    /issueSession\(\{\s*userId: accepted\.userId,/,
    "the accept route no longer mints the session for the user it just created",
  );
  assert.doesNotMatch(
    accept,
    /if \(existing && session\) \{/,
    "the accept route signs in only an already-signed-in caller again, so the form must send a new account to /sign-in",
  );

  assert.doesNotMatch(
    code(FORM),
    /router\.push\([^)]*"\/sign-in"/,
    "the join form sends an accepted invitation to /sign-in although the route already signed them in",
  );
});
