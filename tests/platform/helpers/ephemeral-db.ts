/**
 * Shared test-database bootstrap.
 *
 * Resolution order:
 *  1. TEST_DATABASE_URL env (any reachable Postgres, e.g. a Neon branch)
 *  2. In-process ephemeral Postgres via @electric-sql/pglite + pglite-socket
 *  3. Neither works → returns null; callers t.skip() with a clear message.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export type EphemeralDb = {
  url: string;
  stop: () => Promise<void>;
  kind: string;
};

export async function startDatabase(): Promise<EphemeralDb | null> {
  if (process.env.TEST_DATABASE_URL) {
    return { url: process.env.TEST_DATABASE_URL, stop: async () => {}, kind: "TEST_DATABASE_URL" };
  }
  try {
    const { PGlite } = await import("@electric-sql/pglite");
    const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
    const db = await PGlite.create();
    // Apply EVERY migration in order, the same DDL `prisma migrate deploy`
    // runs against Neon.
    const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
    const migrationDirs = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const dir of migrationDirs) {
      await db.exec(readFileSync(path.join(migrationsDir, dir, "migration.sql"), "utf8"));
    }
    // Port 0 lets the kernel hand out a free port. A random port in a fixed
    // range collided when ~90 db-backed suites ran in parallel: a suite would
    // connect to a neighbour's server and then see "Server has closed the
    // connection" when that neighbour finished first.
    const server = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" });
    // The bound port is private on the server; start() announces it.
    const listening = new Promise<number>((resolve) => {
      server.addEventListener(
        "listening",
        (event) => resolve((event as CustomEvent<{ port: number }>).detail.port),
        { once: true },
      );
    });
    await server.start();
    const port = await listening;
    return {
      // PGlite is a single session: pin Prisma to one connection.
      url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?connection_limit=1&sslmode=disable`,
      stop: async () => {
        await server.stop();
        await db.close();
      },
      kind: "pglite-socket",
    };
  } catch (err) {
    console.warn(
      `[ephemeral-db] no database available (${(err as Error).message}); ` +
        `set TEST_DATABASE_URL to run DB-backed suites against a real Postgres.`
    );
    return null;
  }
}
