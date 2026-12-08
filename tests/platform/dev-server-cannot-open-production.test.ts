/**
 * A development server must not be able to open the production database.
 *
 * Measured, not hypothetical. `.env.local` in this repository is a symlink to a
 * `vercel env pull` dump, which is the deployment's environment and names the
 * production Neon database. That file outranks `.env` for `next dev`, and only
 * one of the 52 checkouts on this machine still had a `.env`, so local servers
 * had been reading and writing real customer data for months.
 *
 * The durable fix is `.env.development.local`, delivered to every checkout by
 * `env-store link`. This suite covers the case where that file is missing
 * again, which is what the four previous hand-written "fixes" all decayed into.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { assertLocalDevelopmentDatabase } from "../../lib/development-database";

/**
 * Shaped like the real thing, with a credential that is obviously not one. The
 * guard must never put a connection string in its message, and a fixture with a
 * plausible password would make that assertion untestable.
 */
const PRODUCTION =
  "postgresql://neondb_owner:npg_NEVER_PRINT_THIS@ep-quiet-term-a4x9z1kq-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const LOCAL = "postgresql://joeyarcisz@127.0.0.1:5432/production_engine_dev";

function dev(overrides: Record<string, string | undefined>) {
  return { NODE_ENV: "development", ...overrides };
}

test("a dev server refuses a database that is not on this machine", () => {
  assert.throws(
    () => assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: PRODUCTION })),
    /not on this machine/,
  );
});

test("loopback is allowed in every spelling", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    assertLocalDevelopmentDatabase(
      dev({ POSTGRES_PRISMA_URL: `postgresql://me@${host}:5432/production_engine_dev` }),
    );
  }
});

/**
 * The pooled URL and the direct URL are separate variables, and a half-redirected
 * environment (one local, one still production) is exactly what a hand-written
 * env file looks like. `prisma migrate` runs on the direct one.
 */
test("the direct migrate URL is checked, not just the pooled one", () => {
  assert.throws(
    () =>
      assertLocalDevelopmentDatabase(
        dev({
          POSTGRES_PRISMA_URL: LOCAL,
          POSTGRES_URL_NON_POOLING: PRODUCTION,
        }),
      ),
    /POSTGRES_URL_NON_POOLING/,
  );
});

/**
 * The five raw `pg.Pool` modules fall back through POSTGRES_URL, and
 * estimator-kb falls back once more to DATABASE_URL. Guarding only the two
 * Prisma reads would leave those pools pointed at production.
 */
test("the fallback names the raw pools read are checked too", () => {
  assert.throws(
    () => assertLocalDevelopmentDatabase(dev({ POSTGRES_URL: PRODUCTION })),
    /POSTGRES_URL/,
  );
  assert.throws(
    () => assertLocalDevelopmentDatabase(dev({ DATABASE_URL: PRODUCTION })),
    /DATABASE_URL/,
  );
});

test("every offending variable is named at once, not one per run", () => {
  try {
    assertLocalDevelopmentDatabase(
      dev({ POSTGRES_PRISMA_URL: PRODUCTION, POSTGRES_URL_NON_POOLING: PRODUCTION }),
    );
    assert.fail("expected the guard to throw");
  } catch (error) {
    const message = (error as Error).message;
    assert.match(message, /POSTGRES_PRISMA_URL/);
    assert.match(message, /POSTGRES_URL_NON_POOLING/);
  }
});

/**
 * The message reaches a terminal and a log. It names the host so the reader can
 * see which database was refused, and nothing else from the URL.
 */
test("the message names the host and never the credential", () => {
  try {
    assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: PRODUCTION }));
    assert.fail("expected the guard to throw");
  } catch (error) {
    const message = (error as Error).message;
    assert.match(message, /ep-quiet-term-a4x9z1kq-pooler\.us-east-1\.aws\.neon\.tech/);
    assert.equal(message.includes("npg_NEVER_PRINT_THIS"), false);
    assert.equal(message.includes("neondb_owner"), false);
    assert.equal(message.includes("postgresql://"), false);
  }
});

/** The fix is one command, and the message has to carry it. */
test("the message names the command that restores the override", () => {
  try {
    assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: PRODUCTION }));
    assert.fail("expected the guard to throw");
  } catch (error) {
    assert.match(
      (error as Error).message,
      /env-store link production-engine-dev/,
    );
  }
});

/**
 * A deployment IS the production database. Keyed on NODE_ENV rather than
 * VERCEL_ENV for the same reason: the pulled dump sets `VERCEL_ENV=production`
 * on this laptop, so a check reading that would be switched off by the exact
 * file it exists to catch.
 */
test("a real deployment is untouched", () => {
  assertLocalDevelopmentDatabase({
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    POSTGRES_PRISMA_URL: PRODUCTION,
  });
});

test("a laptop carrying a pulled VERCEL_ENV=production is still refused", () => {
  assert.throws(
    () =>
      assertLocalDevelopmentDatabase(
        dev({ VERCEL_ENV: "production", POSTGRES_PRISMA_URL: PRODUCTION }),
      ),
    /not on this machine/,
  );
});

test("an empty or absent environment is not the guard's problem", () => {
  assertLocalDevelopmentDatabase(dev({}));
  assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: "" }));
  assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: "   " }));
  // Unparseable: the driver rejects it on its own, and guessing risks blocking
  // a valid connection form.
  assertLocalDevelopmentDatabase(dev({ POSTGRES_PRISMA_URL: "not-a-url" }));
});

test("the escape hatch works, and only on an exact 1", () => {
  assertLocalDevelopmentDatabase(
    dev({ POSTGRES_PRISMA_URL: PRODUCTION, PE_ALLOW_REMOTE_DEV_DATABASE: "1" }),
  );
  assert.throws(
    () =>
      assertLocalDevelopmentDatabase(
        dev({ POSTGRES_PRISMA_URL: PRODUCTION, PE_ALLOW_REMOTE_DEV_DATABASE: "true" }),
      ),
    /not on this machine/,
  );
});

/**
 * The coverage half, and the reason this walks `lib/` instead of listing its
 * files: there are six connection sites, not one. Prisma is the main path, but
 * five raw `pg.Pool` modules open their own connections from the same
 * variables, and a guard on Prisma alone would look complete while five pools
 * still reached production. A list would be walked past by the seventh.
 *
 * Scoped to `lib/` deliberately. `scripts/` and `prisma/seed.ts` also construct
 * clients, but they are operator tools run with an explicit environment and no
 * NODE_ENV=development, so the guard would never fire there anyway.
 */
const OPENS_A_CONNECTION = /new pg\.Pool\(|new PrismaClient\(/;
const GUARD_MODULE = path.join("lib", "development-database.ts");

function* walk(dir: string): Generator<string> {
  for (const child of readdirSync(dir, { withFileTypes: true })) {
    const childPath = path.join(dir, child.name);
    if (child.isDirectory()) yield* walk(childPath);
    else if (/\.tsx?$/.test(child.name)) yield childPath;
  }
}

test("every module in lib/ that opens a connection calls the guard", () => {
  const unguarded: string[] = [];
  let checked = 0;

  for (const file of walk("lib")) {
    if (file === GUARD_MODULE) continue;
    const source = readFileSync(file, "utf8");
    if (!OPENS_A_CONNECTION.test(source)) continue;
    checked += 1;
    if (!/assertLocalDevelopmentDatabase\(\)/.test(source)) unguarded.push(file);
  }

  assert.deepEqual(
    unguarded,
    [],
    `These modules open a database connection without calling ` +
      `assertLocalDevelopmentDatabase() first: ${unguarded.join(", ")}`,
  );
  // A walk that finds nothing would pass silently. Six sites exist today.
  assert.ok(checked >= 6, `expected at least 6 connection sites, found ${checked}`);
});

/**
 * Execution proof rather than source reading. The exported client is a lazy
 * proxy, so touching any property is what actually constructs the Prisma
 * client, and that is the call the guard has to interrupt.
 */
test("the guard throws out of the exported prisma client itself", async () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
  };
  // NODE_ENV is typed read-only, hence the indexed write.
  const env = process.env as Record<string, string | undefined>;
  env.NODE_ENV = "development";
  env.POSTGRES_PRISMA_URL = PRODUCTION;

  try {
    const { prisma } = await import("../../lib/prisma");
    assert.throws(
      () => (prisma as unknown as Record<string, unknown>).tenant,
      /not on this machine/,
    );
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
  }
});

/** A file with no connection site must not be able to satisfy the walk. */
test("the coverage check reads the guard call, not the import line", () => {
  const source = readFileSync(path.join("lib", "prisma.ts"), "utf8");
  assert.match(source, /^ *assertLocalDevelopmentDatabase\(\);$/m);
});
