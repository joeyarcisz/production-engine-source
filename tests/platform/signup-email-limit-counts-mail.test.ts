/**
 * The per-address signup limit (three a day) counts submissions that send mail,
 * and the shared rate-limit ledger keeps rows for as long as its longest window.
 *
 * Both were found from a real signup on 2026-11-15: two submissions rejected
 * for a bad field each spent one of the address's three tries, and the ledger
 * cleanup deleted every row older than an hour, so a "daily" limit lasted about
 * an hour.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const runtimeRequire = createRequire(import.meta.url);

function loadWith<T>(relativePath: string, stubs: Record<string, unknown>): T {
  const file = path.resolve(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id in stubs) return stubs[id];
    if (id.startsWith("@/")) return runtimeRequire(path.resolve(id.slice(2)));
    if (id.startsWith(".")) return runtimeRequire(path.resolve(path.dirname(file), id));
    return runtimeRequire(id);
  }, exports);
  return exports as T;
}

type Outcome = Record<string, unknown>;

function signupRoute(options: { outcome: Outcome; emailBlocked?: boolean }) {
  const calls = { checked: 0, recorded: [] as string[], created: 0, mailed: 0 };
  const { POST } = loadWith<{ POST: (request: Request) => Promise<Response> }>("app/api/auth/signup/route.ts", {
    "@/lib/rate-limit": {
      RATE_LIMITS: { signup: {}, signupEmail: { action: "signup_email" } },
      rateLimitGuard: async () => ({ blocked: false, ip: "203.0.113.7" }),
      rateLimitCheckForKey: async () => {
        calls.checked += 1;
        return options.emailBlocked
          ? { blocked: true, response: new Response("{}", { status: 429 }) }
          : { blocked: false };
      },
      recordRateLimit: async (key: string, action: string) => {
        calls.recorded.push(`${action}:${key}`);
      },
    },
    "@/lib/signup/service": {
      createSignupRequest: async () => {
        calls.created += 1;
        return options.outcome;
      },
      hashIp: (value: string) => `hash(${value})`,
      sendExistingAccountEmail: async () => {
        calls.mailed += 1;
        return { id: "e1", error: null };
      },
      sendSignupVerificationEmail: async () => {
        calls.mailed += 1;
        return { id: "e2", error: null };
      },
      trialDays: () => 14,
    },
    "@/lib/resend-client": { isEmailAccepted: () => true },
    "@/lib/billing/founding": { foundingSpotsLeft: async () => 0 },
    "@/lib/server-analytics": { trackServerEvent: () => {} },
    "@/lib/logger": { logError: () => {} },
  });
  const submit = (body: Record<string, unknown> = {
    email: "Owner@Example.com",
    companyName: "Night Crew",
    password: "correct horse battery",
    homeMarket: "Dallas",
    ianaTimezone: "America/Chicago",
    planTierKey: "SOLO",
    interval: "monthly",
  }) =>
    POST(
      new Request("https://production-engine.com/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  return { submit, calls };
}

test("a submission rejected for a bad field does not spend one of the address's tries", async () => {
  const { submit, calls } = signupRoute({
    outcome: { status: "invalid", error: { field: "homeMarket", message: "Name the market." } },
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await submit();
    assert.equal(response.status, 400);
    assert.equal((await response.json()).field, "homeMarket");
  }
  assert.equal(calls.checked, 3, "the limit is still checked before anything is judged");
  assert.deepEqual(calls.recorded, []);
  assert.equal(calls.mailed, 0);
});

test("a submission the network limit refuses sends nothing and is not counted", async () => {
  const { submit, calls } = signupRoute({ outcome: { status: "network_limit" } });
  assert.equal((await submit()).status, 429);
  assert.deepEqual(calls.recorded, []);
});

test("a submission that sends a confirmation or a sign-in link counts once, keyed on the hashed address", async () => {
  for (const outcome of [
    { status: "pending", email: "owner@example.com", companyName: "Night Crew", rawToken: "raw" },
    { status: "existing_account", email: "owner@example.com" },
  ]) {
    const { submit, calls } = signupRoute({ outcome });
    const response = await submit();
    assert.equal(response.status, 200, String(outcome.status));
    assert.deepEqual(calls.recorded, ["signup_email:email:hash(owner@example.com)"], String(outcome.status));
    assert.equal(calls.mailed, 1, String(outcome.status));
  }
});

test("an address already at its limit is refused before anything is judged or sent", async () => {
  const { submit, calls } = signupRoute({ outcome: { status: "pending" }, emailBlocked: true });
  assert.equal((await submit()).status, 429);
  assert.equal(calls.created, 0);
  assert.equal(calls.mailed, 0);
  assert.deepEqual(calls.recorded, []);
});

type RateLimitModule = {
  RATE_LIMITS: Record<string, { action: string; windowMs: number }>;
  RATE_LIMIT_LEDGER_RETENTION_MS: number;
  recordRateLimit: (ip: string, action: string) => Promise<void>;
  rateLimitGuardForKey: (key: string, config: { action: string; windowMs: number; maxRequests: number }) => Promise<{ blocked: boolean }>;
};

function rateLimitModule() {
  const deleted: Array<{ createdAt: { lt: Date } }> = [];
  const created: Array<{ ip: string; action: string }> = [];
  let count = 0;
  const prisma = {
    apiRateLimit: {
      create: async ({ data }: { data: { ip: string; action: string } }) => {
        created.push(data);
      },
      count: async () => count,
      deleteMany: async ({ where }: { where: { createdAt: { lt: Date } } }) => {
        deleted.push(where);
        return { count: 0 };
      },
    },
  };
  const limits = loadWith<RateLimitModule>("lib/rate-limit.ts", {
    "@/lib/prisma": { prisma },
    "next/headers": { headers: async () => new Headers() },
  });
  return { limits, deleted, created, setCount: (value: number) => { count = value; } };
}

test("the ledger cleanup keeps every row a limit still counts", async () => {
  const { limits, deleted } = rateLimitModule();
  for (const [name, config] of Object.entries(limits.RATE_LIMITS)) {
    assert.ok(
      config.windowMs <= limits.RATE_LIMIT_LEDGER_RETENTION_MS,
      `${name} counts over ${config.windowMs} ms, longer than the ledger keeps rows`,
    );
  }
  assert.ok(limits.RATE_LIMIT_LEDGER_RETENTION_MS >= limits.RATE_LIMITS.signupEmail.windowMs);

  const random = Math.random;
  Math.random = () => 0;
  try {
    const before = Date.now();
    await limits.recordRateLimit("203.0.113.7", "signup");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(deleted.length, 1, "the forced cleanup ran");
    const kept = before - deleted[0].createdAt.lt.getTime();
    assert.ok(
      kept >= limits.RATE_LIMIT_LEDGER_RETENTION_MS - 1_000,
      `cleanup deleted rows only ${Math.round(kept / 60_000)} minutes old`,
    );
  } finally {
    Math.random = random;
  }
});

test("the keyed guard still checks and records in one call for its other callers", async () => {
  const { limits, created, setCount } = rateLimitModule();
  const config = { action: "jev-search", windowMs: 60_000, maxRequests: 2 };
  assert.deepEqual(await limits.rateLimitGuardForKey("k", config), { blocked: false });
  assert.deepEqual(created, [{ ip: "k", action: "jev-search" }]);
  setCount(2);
  assert.equal((await limits.rateLimitGuardForKey("k", config)).blocked, true);
  assert.equal(created.length, 1, "a refused request is not recorded");
});
