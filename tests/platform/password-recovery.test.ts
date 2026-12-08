import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { hashResetToken } from "../../lib/password-recovery";

const read = (path: string) => readFileSync(path, "utf8");

test("password reset tokens are stored as deterministic SHA-256 hashes", () => {
  const raw = "a-private-one-time-reset-token";
  const hash = hashResetToken(raw);
  assert.equal(hash.length, 64);
  assert.notEqual(hash, raw);
  assert.equal(hash, hashResetToken(raw));
  assert.notEqual(hash, hashResetToken(`${raw}-different`));
});

test("password reset schema is single-use and cascades with AuthUser", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read(
    "prisma/migrations/20260723000000_native_password_recovery/migration.sql",
  );
  assert.match(schema, /model PasswordResetToken/);
  assert.match(schema, /tokenHash String\s+@unique/);
  assert.match(schema, /usedAt\s+DateTime\?/);
  assert.match(migration, /ON DELETE CASCADE/);
});

test("set-password consumes once, rotates the session epoch, and signs in", () => {
  const route = read("app/api/auth/set-password/route.ts");
  assert.match(route, /usedAt: null/);
  assert.match(route, /expiresAt: \{ gt: new Date\(\) \}/);
  assert.match(route, /tokenVersion: \{ increment: 1 \}/);
  assert.match(route, /SESSION_COOKIE/);
  assert.match(route, /httpOnly: true/);
});

test("forgot-password remains an account-enumeration non-oracle", () => {
  const route = read("app/api/auth/forgot-password/route.ts");
  const helper = read("lib/password-recovery.ts");
  const form = read("app/app/forgot-password/ForgotPasswordForm.tsx");
  assert.match(
    route,
    /if \(!user\) return NextResponse\.json\(\{ ok: true \}\)/,
  );
  assert.match(route, /return NextResponse\.json\(\{ ok: true \}\);/);
  assert.match(helper, /throwOnError: true/);
  assert.match(form, /and delivery is available/);
  assert.doesNotMatch(form, /a reset link is on its way/);
  const proxy = read("proxy.ts");
  assert.match(proxy, /pathname === "\/app\/forgot-password"/);
});

test("asking for a reset link and setting the new password count against separate limits", async () => {
  const { RATE_LIMITS } = await import("../../lib/rate-limit");
  assert.notEqual(RATE_LIMITS.setPassword.action, RATE_LIMITS.forgotPassword.action);
  // No two limits may share an action name: the ledger is keyed on it, so a
  // shared name silently merges two budgets.
  const actions = Object.values(RATE_LIMITS).map((limit) => limit.action);
  assert.equal(new Set(actions).size, actions.length);
  assert.match(read("app/api/auth/set-password/route.ts"), /rateLimitGuard\(RATE_LIMITS\.setPassword\)/);
  assert.match(read("app/api/auth/forgot-password/route.ts"), /rateLimitGuard\(RATE_LIMITS\.forgotPassword\)/);
});
