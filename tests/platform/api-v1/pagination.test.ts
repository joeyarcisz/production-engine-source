/**
 * Cursor pagination (FR-007): newest first by createdAt then id, `limit`
 * defaults to 25 and caps at 100, `next_cursor` is null on the last page, a
 * cursor round-trips, ties on createdAt split by id, bad input is a 422 that
 * names the parameter, and the status and updated_since filters apply.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";

test("lists page newest first with an opaque cursor", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken } = env;
  try {
    const a = await seedWorkspace(prisma, "page-a");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", ["projects:read", "contacts:read"]);

    // 30 more projects; pairs share a createdAt so the id tiebreak is exercised.
    const base = Date.parse("2026-01-01T00:00:00.000Z");
    for (let i = 0; i < 30; i += 1) {
      await prisma.project.create({
        data: {
          tenantId: a.tenant.id,
          clientId: a.client.id,
          name: `Job ${i}`,
          status: i % 2 === 0 ? "production" : "wrap",
          createdAt: new Date(base + Math.floor(i / 2) * 60_000),
        },
      });
    }
    const all = await prisma.project.findMany({
      where: { tenantId: a.tenant.id, deletedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
    assert.equal(all.length, 31);

    const first = await call("GET", "/api/v1/projects", { token });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.length, 25, "limit defaults to 25");
    assert.equal(typeof first.body.next_cursor, "string");
    const second = await call("GET", "/api/v1/projects", { token, query: { cursor: first.body.next_cursor } });
    assert.equal(second.body.data.length, 6);
    assert.equal(second.body.next_cursor, null);
    assert.deepEqual(
      [...first.body.data, ...second.body.data].map((row: { id: string }) => row.id),
      all.map((row) => row.id),
      "two pages are the whole list, in createdAt desc, id desc order",
    );

    // Small pages walk the same order.
    const walked: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { body: { data: { id: string }[]; next_cursor: string | null } } = await call("GET", "/api/v1/projects", {
        token,
        query: cursor ? { limit: "7", cursor } : { limit: "7" },
      });
      assert.ok(page.body.data.length <= 7);
      walked.push(...page.body.data.map((row) => row.id));
      cursor = page.body.next_cursor;
    } while (cursor);
    assert.deepEqual(walked, all.map((row) => row.id));

    assert.equal((await call("GET", "/api/v1/projects", { token, query: { limit: "100" } })).body.data.length, 31);

    // Bad input names the parameter.
    for (const [query, param] of [
      [{ limit: "101" }, "limit"],
      [{ limit: "0" }, "limit"],
      [{ limit: "ten" }, "limit"],
      [{ cursor: "not-a-cursor" }, "cursor"],
      [{ status: "bogus" }, "status"],
      [{ updated_since: "yesterday" }, "updated_since"],
      [{ page: "2" }, "page"],
    ] as const) {
      const res = await call("GET", "/api/v1/projects", { token, query });
      assert.equal(res.status, 422, JSON.stringify(query));
      assert.equal(res.body.error.type, "invalid_request");
      assert.equal(res.body.error.param, param);
    }

    // Filters.
    const production = await call("GET", "/api/v1/projects", { token, query: { status: "production", limit: "100" } });
    assert.equal(production.body.data.length, 15);
    assert.ok(production.body.data.every((row: { status: string }) => row.status === "production"));
    const cutoff = new Date();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await prisma.project.update({ where: { id: a.project.id }, data: { name: "Renamed" } });
    const recent = await call("GET", "/api/v1/projects", { token, query: { updated_since: cutoff.toISOString() } });
    assert.deepEqual(recent.body.data.map((row: { id: string }) => row.id), [a.project.id]);

    // The empty state.
    const nothing = await call("GET", "/api/v1/projects", { token, query: { updated_since: new Date(Date.now() + 60_000).toISOString() } });
    assert.deepEqual(nothing.body, { data: [], next_cursor: null });
  } finally {
    await db.stop();
  }
});

test("the cursor codec round-trips and rejects junk", async () => {
  const { encodeCursor, decodeCursor } = await import("../../../lib/api-v1/pagination");
  const at = new Date("2026-03-04T05:06:07.089Z");
  const cursor = encodeCursor({ createdAt: at, id: "ckabc123" });
  assert.match(cursor, /^[A-Za-z0-9_-]+$/, "base64url");
  assert.deepEqual(decodeCursor(cursor), { createdAt: at, id: "ckabc123" });
  assert.equal(decodeCursor("%%%"), null);
  assert.equal(decodeCursor(Buffer.from(JSON.stringify({ c: "nope", i: "x" })).toString("base64url")), null);
  assert.equal(decodeCursor(Buffer.from(JSON.stringify({ c: at.toISOString() })).toString("base64url")), null);
});
