/**
 * `next dev` may only open a database that lives on this machine.
 *
 * This is not a hypothetical. `.env.local` in this repository is a symlink into
 * the machine secret store, and the file it points at is a `vercel env pull`
 * dump. A pull returns the *deployment's* environment, so that file names the
 * production Neon database. `.env.local` outranks `.env` for `next dev`, and on
 * this Mac only one of the 52 checkouts still had a `.env` at all, so for
 * months every local server, every `next start`, and every script that inherited
 * the shell ran against real customer data. Nothing was misconfigured and
 * nothing announced it.
 *
 * The fix that holds is `.env.development.local`, which outranks `.env.local`
 * and is loaded by `next dev` alone. It is a second row in the store manifest,
 * so `env-store link` puts it in every checkout and every worktree at once. The
 * reason this file exists anyway is that four previous rounds of the same
 * problem were "fixed" by hand-writing an env file: that repairs one directory,
 * dies at the next cleanup, and leaves the other fifty pointed at production.
 * A guard in the source cannot be lost that way.
 *
 * Keyed on NODE_ENV, never on VERCEL_ENV. The dump sets `VERCEL_ENV=production`
 * on this laptop, so a check reading that would have been switched off by the
 * exact file it exists to catch. Next.js sets NODE_ENV itself and no dotenv
 * file can reach it.
 *
 * It checks every name that can decide, not just the one Prisma reads.
 * `prisma/schema.prisma` uses POSTGRES_PRISMA_URL and POSTGRES_URL_NON_POOLING;
 * the five raw `pg.Pool` modules fall back through POSTGRES_URL and, in
 * `estimator-kb`, DATABASE_URL. A half-redirected environment (pooled URL
 * local, direct URL still production) is precisely what a hand-written file
 * looks like, so all four are checked together.
 */

/**
 * Set to "1" for a single command when you genuinely mean to develop against a
 * remote database. Deliberately awkward: an escape hatch nobody can find gets
 * replaced by deleting the guard, which is worse.
 */
const REMOTE_DEV_FLAG = "PE_ALLOW_REMOTE_DEV_DATABASE";

/** Every variable that can name the database this app opens. */
const CONNECTION_VARS = [
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "POSTGRES_URL",
  "DATABASE_URL",
] as const;

/**
 * `[::1]` is listed as well as `::1` because `URL.hostname` keeps the brackets
 * on an IPv6 literal.
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * The host a connection string names, or null when it is this machine, absent,
 * or unparseable. An unparseable value is not judged here: the driver will
 * reject it on its own, and guessing at one risks blocking a valid form.
 */
function remoteHost(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return LOOPBACK_HOSTS.has(url.hostname) ? null : url.hostname;
}

/**
 * Throws when a development server is pointed at a database that is not on
 * this machine. Called from every module in `lib/` that opens a connection,
 * which `tests/platform/dev-server-cannot-open-production.test.ts` enforces by
 * walking the directory rather than by keeping a list.
 *
 * Takes the environment rather than defaulting to `process.env` inside the
 * body so the failure can be tested without setting real variables.
 */
export function assertLocalDevelopmentDatabase(
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.NODE_ENV !== "development") return;
  if (env[REMOTE_DEV_FLAG] === "1") return;

  const remote = CONNECTION_VARS.map((name) => {
    const host = remoteHost(env[name]);
    return host ? `  ${name} -> ${host}` : null;
  }).filter((line): line is string => line !== null);

  if (remote.length === 0) return;

  // Names the host and never the connection string: these values carry
  // credentials and this message reaches a terminal and a log.
  throw new Error(
    [
      "This development server is pointed at a database that is not on this machine.",
      "",
      ...remote,
      "",
      "`.env.local` here is a symlink to a `vercel env pull` dump, which is the",
      "deployment's environment and names the production database. The override",
      "that redirects it is `.env.development.local`, and it is missing or has",
      "been replaced. Restore it with:",
      "",
      "  ~/.agent-context/secrets/env-store link production-engine-dev",
      "",
      "Do not write, copy, or edit an env file to get past this. That repairs one",
      "checkout and leaves every other one pointed at production.",
      "",
      `If you genuinely mean to develop against a remote database, set ${REMOTE_DEV_FLAG}=1`,
      "for that one command.",
    ].join("\n"),
  );
}
