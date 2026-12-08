/**
 * One command from a fresh clone to a signed-in workspace: `npm run setup`.
 *
 *   1. Writes `.env.local` with a local database URL and freshly generated
 *      secrets, unless the file already exists.
 *   2. Refuses to continue unless every database URL points at this machine.
 *   3. Applies the migrations.
 *   4. Creates a "Demo Studio" workspace and an owner login for it.
 *   5. Seeds the plan catalog and the example jobs, so every page has
 *      something on it.
 *
 * Start a database first with `docker compose up -d postgres` (see docker-compose.yml),
 * or point `.env.local` at any Postgres 16 or later on this machine.
 *
 * Running it again is safe. It never overwrites `.env.local`, the seeds are
 * idempotent, and the demo owner gets a new password each run.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DEMO_WORKSPACE = {
  slug: "demo-studio",
  name: "Demo Studio",
  ownerEmail: "producer@example.com",
  ownerName: "Demo Producer",
  docPrefix: "DEMO",
} as const;

/**
 * Matches docker-compose.yml's Postgres: port 5433, so a Postgres already on
 * 5432 is left alone, or PE_DB_PORT when that moves it.
 */
const COMPOSE_DB_PORT = /^\d{1,5}$/.test(process.env.PE_DB_PORT?.trim() ?? "")
  ? process.env.PE_DB_PORT!.trim()
  : "5433";
export const COMPOSE_DATABASE_URL = `postgresql://postgres:postgres@localhost:${COMPOSE_DB_PORT}/production_engine?sslmode=disable`;

/** Every variable that can name the database the app or a script opens. */
const DATABASE_VARS = ["POSTGRES_PRISMA_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_URL", "DATABASE_URL"] as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The contents written to a new `.env.local`. */
export function localEnvFile(secret: () => string = () => randomBytes(48).toString("base64")): string {
  return [
    "# Written by `npm run setup` for local development. Every other setting",
    "# is described in .env.example; add the ones you need below.",
    "",
    "# Local Postgres from docker-compose.yml.",
    `POSTGRES_PRISMA_URL=${COMPOSE_DATABASE_URL}`,
    `POSTGRES_URL_NON_POOLING=${COMPOSE_DATABASE_URL}`,
    "",
    "# Signs the session cookie.",
    `SESSION_SECRET=${secret()}`,
    "# Encrypts two-step sign-in secrets at rest.",
    `MFA_ENCRYPTION_KEY=${secret()}`,
    "",
    "# Optional: a Vercel AI Gateway key turns on the AI estimator.",
    "# AI_GATEWAY_API_KEY=",
    "",
  ].join("\n");
}

/**
 * The variables that name a database somewhere other than this machine, as
 * "NAME -> host" lines. Never prints the URL itself: it carries a password.
 */
export function remoteDatabaseVars(env: Record<string, string | undefined>): string[] {
  const remote: string[] = [];
  for (const name of DATABASE_VARS) {
    const value = env[name]?.trim();
    if (!value) continue;
    let host: string;
    try {
      host = new URL(value).hostname;
    } catch {
      remote.push(`${name} -> (not a valid URL)`);
      continue;
    }
    if (!LOOPBACK_HOSTS.has(host)) remote.push(`${name} -> ${host}`);
  }
  return remote;
}

function fail(lines: string[]): never {
  console.error(["", ...lines, ""].join("\n"));
  process.exit(1);
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) fail([`\`${command} ${args.join(" ")}\` failed. Fix the error above and run \`npm run setup\` again.`]);
}

/**
 * Creates the Demo Studio workspace and its owner, then seeds the plan catalog
 * and the example jobs. Both `npm run setup` and the Docker image's first start
 * call it, after the database is migrated and its URL is in the environment.
 * Running it again is safe; the owner gets a new password each time.
 */
export async function createDemoWorkspace(): Promise<{ email: string; password: string; tenantId: string }> {
  // Imported only now: lib/prisma reads the database URL when it loads.
  const { generatePassword, provisionUser } = await import("./provision-user");
  const { PUBLIC_PLANS } = await import("../lib/billing/catalog");
  const { seedExampleProjectForTenant } = await import("../lib/example-project-seed");

  console.log("\nCreating the Demo Studio workspace and its owner...");
  // Passed in so a second run prints a password that works: one provisionUser
  // generates for an account that already exists is never stored.
  const owner = await provisionUser({
    password: generatePassword(),
    email: DEMO_WORKSPACE.ownerEmail,
    name: DEMO_WORKSPACE.ownerName,
    tenantSlug: DEMO_WORKSPACE.slug,
    tenantName: DEMO_WORKSPACE.name,
    role: "OWNER",
    docPrefix: DEMO_WORKSPACE.docPrefix,
    billingStatus: "ACTIVE",
    planTier: PUBLIC_PLANS[0].key,
  });

  // The seed writes the plan catalog. Its founder workspace is pointed at the
  // one just created, so it adds no second workspace.
  console.log("\nSeeding the plan catalog...");
  run("npx", ["prisma", "db", "seed"], {
    ...process.env,
    FOUNDER_TENANT_SLUG: DEMO_WORKSPACE.slug,
    FOUNDER_TENANT_NAME: DEMO_WORKSPACE.name,
    FOUNDER_EMAIL: DEMO_WORKSPACE.ownerEmail,
  });

  console.log("\nSeeding the example jobs...");
  await seedExampleProjectForTenant(owner.tenantId);
  return owner;
}

async function main(): Promise<void> {
  const root = process.cwd();
  const envLocal = path.join(root, ".env.local");

  if (!existsSync(envLocal)) {
    writeFileSync(envLocal, localEnvFile(), { mode: 0o600 });
    console.log("Wrote .env.local with a local database URL and new secrets.");
  }

  // `next dev` reads .env.development.local before .env.local, and the shell
  // before both. Loading in that order makes setup open the same database the
  // dev server will. A loaded file never overrides a value already set.
  for (const file of [".env.development.local", ".env.local"]) {
    const full = path.join(root, file);
    if (existsSync(full)) process.loadEnvFile(full);
  }

  const remote = remoteDatabaseVars(process.env);
  if (remote.length > 0) {
    fail([
      "Setup only runs against a database on this machine, and these point elsewhere:",
      ...remote.map((line) => `  ${line}`),
      "",
      "Point them at a local Postgres, for example the one in docker-compose.yml.",
    ]);
  }
  const missing = ["POSTGRES_PRISMA_URL", "POSTGRES_URL_NON_POOLING", "SESSION_SECRET", "MFA_ENCRYPTION_KEY"].filter(
    (name) => !process.env[name]?.trim(),
  );
  if (missing.length > 0) {
    fail([
      `.env.local is missing ${missing.join(", ")}.`,
      "Add them (see .env.example), or move .env.local aside and run `npm run setup` to write a new one.",
    ]);
  }

  console.log("\nApplying migrations...");
  run("npx", ["prisma", "migrate", "deploy"]);

  const owner = await createDemoWorkspace();

  console.log(
    [
      "",
      "Ready. Start the app with `npm run dev`, then sign in at",
      "http://localhost:3000/sign-in",
      "",
      `  Email     ${owner.email}`,
      `  Password  ${owner.password}`,
      "",
    ].join("\n"),
  );
}

const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/setup-local.ts");
if (invokedDirectly) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
