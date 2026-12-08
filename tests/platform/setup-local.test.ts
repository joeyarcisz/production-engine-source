/**
 * `npm run setup` (scripts/setup-local.ts) writes credentials into a new
 * `.env.local` and then migrates and seeds whatever database that file names.
 * These pin the two things that keep it safe: the file it writes points only
 * at this machine, and a remote database is refused by name, without ever
 * printing the connection string.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { COMPOSE_DATABASE_URL, localEnvFile, remoteDatabaseVars } from "../../scripts/setup-local";

test("the written .env.local names only the compose database and fresh secrets", () => {
  let calls = 0;
  const body = localEnvFile(() => `secret-${++calls}`);
  const env = Object.fromEntries(
    body
      .split("\n")
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  assert.equal(env.POSTGRES_PRISMA_URL, COMPOSE_DATABASE_URL);
  assert.equal(env.POSTGRES_URL_NON_POOLING, COMPOSE_DATABASE_URL);
  assert.equal(env.SESSION_SECRET, "secret-1");
  assert.equal(env.MFA_ENCRYPTION_KEY, "secret-2");
  assert.deepEqual(remoteDatabaseVars(env), []);
});

test("the compose database URL matches docker-compose.yml's port and credentials", () => {
  const compose = readFileSync("docker-compose.yml", "utf8");
  const url = new URL(COMPOSE_DATABASE_URL);
  assert.match(compose, new RegExp(`"127\\.0\\.0\\.1:\\$\\{PE_DB_PORT:-${url.port}\\}:5432"`));
  assert.match(compose, new RegExp(`POSTGRES_USER: ${url.username}`));
  assert.match(compose, new RegExp(`POSTGRES_PASSWORD: ${url.password}`));
  assert.match(compose, new RegExp(`POSTGRES_DB: ${url.pathname.slice(1)}`));
});

test("a remote database is reported by variable and host, never by URL", () => {
  const remote = remoteDatabaseVars({
    POSTGRES_PRISMA_URL: "postgresql://user:hunter2@db.example.net:5432/prod",
    POSTGRES_URL_NON_POOLING: "postgresql://postgres:postgres@127.0.0.1:5433/local",
    POSTGRES_URL: "postgresql://u:p@[::1]:5432/local",
    DATABASE_URL: "not a url",
  });
  assert.deepEqual(remote, ["POSTGRES_PRISMA_URL -> db.example.net", "DATABASE_URL -> (not a valid URL)"]);
  assert.ok(!remote.join("\n").includes("hunter2"));
});

test("both demo logins hand provisionUser the password they print", () => {
  // provisionUser keeps an existing account's password when it generates one
  // itself, so a printed password only works if the caller supplied it.
  for (const file of ["scripts/setup-local.ts", "scripts/docker-start.ts"]) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.match(source, /provisionUser\(\{\s*(?:\/\/[^\n]*\n\s*)*password: generatePassword\(\),/, file);
  }
});
