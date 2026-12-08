/**
 * The Docker image's start command (see Dockerfile and docker-compose.yml).
 *
 *   1. Keeps the session and two-step sign-in secrets in the state volume, so
 *      a restart or a rebuilt container does not sign everyone out.
 *   2. Applies the migrations.
 *   3. On a database with no workspaces yet, creates the Demo Studio workspace
 *      with its example jobs and prints the owner login. A database that
 *      already has a workspace is never seeded.
 *   4. Starts the production server.
 *
 * `npx tsx scripts/docker-start.ts --new-password` gives the Demo Studio owner a
 * new password and prints it, without starting anything.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const STATE_DIR = process.env.PE_STATE_DIR?.trim() || "/app/state";
const SECRET_NAMES = ["SESSION_SECRET", "MFA_ENCRYPTION_KEY"] as const;

/** The secrets file's contents: one fresh value for each name not already set. */
export function stateSecretsFile(
  env: Record<string, string | undefined>,
  secret: () => string = () => randomBytes(48).toString("base64"),
): string {
  const lines = ["# Written on the container's first start. Keep this file private."];
  for (const name of SECRET_NAMES) {
    if (!env[name]?.trim()) lines.push(`${name}=${secret()}`);
  }
  return `${lines.join("\n")}\n`;
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    console.error(`\`${command} ${args.join(" ")}\` failed.`);
    process.exit(1);
  }
}

async function newDemoPassword(): Promise<void> {
  const { DEMO_WORKSPACE } = await import("./setup-local");
  const { generatePassword, provisionUser } = await import("./provision-user");
  // Passed in rather than left to provisionUser: a password it generates for
  // an account that already exists is returned but never stored.
  const owner = await provisionUser({
    password: generatePassword(),
    email: DEMO_WORKSPACE.ownerEmail,
    name: DEMO_WORKSPACE.ownerName,
    tenantSlug: DEMO_WORKSPACE.slug,
    tenantName: DEMO_WORKSPACE.name,
    role: "OWNER",
    docPrefix: DEMO_WORKSPACE.docPrefix,
  });
  console.log(`\n  Email     ${owner.email}\n  Password  ${owner.password}\n`);
}

async function main(): Promise<void> {
  if (process.argv.includes("--new-password")) {
    await newDemoPassword();
    process.exit(0);
  }
  mkdirSync(STATE_DIR, { recursive: true });
  const secretsFile = path.join(STATE_DIR, "secrets.env");
  if (!existsSync(secretsFile)) {
    writeFileSync(secretsFile, stateSecretsFile(process.env), { mode: 0o600 });
  }
  process.loadEnvFile(secretsFile);

  console.log("Applying migrations...");
  run("npx", ["prisma", "migrate", "deploy"]);

  // Unscoped on purpose: the question is whether any workspace exists at all.
  const { prismaUnsafe } = await import("../lib/prisma");
  const workspaces = await prismaUnsafe.tenant.count();
  if (workspaces === 0) {
    const { createDemoWorkspace } = await import("./setup-local");
    const owner = await createDemoWorkspace();
    console.log(
      [
        "",
        `Demo Studio is ready. Sign in at ${process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000"}/sign-in`,
        "",
        `  Email     ${owner.email}`,
        `  Password  ${owner.password}`,
        "",
        "This login is shown once. To get a new password, run",
        "  docker compose exec app npx tsx scripts/docker-start.ts --new-password",
        "",
      ].join("\n"),
    );
  }
  await prismaUnsafe.$disconnect();

  const port = process.env.PORT?.trim() || "3000";
  const server = spawn("npx", ["next", "start", "-H", "0.0.0.0", "-p", port], {
    stdio: "inherit",
    env: process.env,
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => server.kill(signal));
  }
  server.on("exit", (code) => process.exit(code ?? 0));
}

const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/docker-start.ts");
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
