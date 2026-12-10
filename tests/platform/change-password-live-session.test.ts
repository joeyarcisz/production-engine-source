/**
 * Change password used to accept any cookie with a valid signature. Signing
 * out revokes the session row but leaves that signature valid, so a cookie
 * kept after sign-out could guess the current password without limit and,
 * on a hit, get a fresh session. The route now:
 *
 *  1. requires the session row to be live (not revoked, not expired), the same
 *     check every signed-in request makes in lib/app-auth.ts;
 *  2. counts wrong guesses against sign-in's per-email lockout;
 *  3. retires any reset link still outstanding once the password changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const source = readFileSync(
  path.join(process.cwd(), "app/api/auth/change-password/route.ts"),
  "utf8",
);

test("change password requires a live session row before reading the request", () => {
  const live = source.indexOf("prisma.userSession.findFirst(");
  assert.ok(live !== -1, "expected a userSession lookup");
  const lookup = source.slice(live, live + 300);
  assert.match(lookup, /id: session\.sid/);
  assert.match(lookup, /userId: session\.uid/);
  assert.match(lookup, /revokedAt: null/);
  assert.match(lookup, /expiresAt: \{ gt: new Date\(\) \}/);
  assert.match(source, /if \(!live\) \{\s*return NextResponse\.json\(\{ error: "Sign in to continue\." \}, \{ status: 401 \}\);/);
  assert.ok(live < source.indexOf("request.json()"), "the live check must run first");
});

test("wrong guesses count against the sign-in lockout", () => {
  const locked = source.indexOf("isLoginLocked(user.email)");
  const verify = source.indexOf("verifyPassword(currentPassword");
  assert.ok(locked !== -1 && verify !== -1);
  assert.ok(locked < verify, "a locked email must be refused before the password is checked");
  const failBranch = source.slice(verify, verify + 250);
  assert.match(failBranch, /recordLoginFailure\(user\.email\)/, "a wrong guess must be recorded");
  assert.ok(source.indexOf("clearLoginFailures(user.email)") > verify, "a right guess clears the count");
});

test("a successful change retires outstanding reset links", () => {
  const update = source.indexOf("prisma.authUser.update(");
  const retire = source.indexOf("prisma.passwordResetToken.updateMany(");
  assert.ok(retire !== -1 && retire > update, "reset links must be retired after the password changes");
  assert.match(source.slice(retire, retire + 200), /usedAt: null/);
});
