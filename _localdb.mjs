// Start an ephemeral pglite Postgres for `prisma migrate diff --shadow-database-url`.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create();
const port = 55433;
const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1" });
await server.start();
console.log(`READY postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`);
// Keep alive until killed.
process.on("SIGTERM", async () => { await server.stop(); await db.close(); process.exit(0); });
setInterval(() => {}, 1 << 30);
