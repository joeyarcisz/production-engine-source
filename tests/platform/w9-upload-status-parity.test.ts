import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("W-9 upload route exposes the donor private status read", () => {
  const route = readFileSync("app/api/w9/[token]/upload/route.ts", "utf8");
  assert.match(route, /export async function GET\(/);
  assert.match(route, /resolveW9Token\(token\)/);
  assert.match(route, /isW9RequestExpired\(w9Request\)/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
});

test("W-9 upload status resolves only the capability token and does not mutate", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { GET } = await import("../../app/api/w9/[token]/upload/route");
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "w9-status", name: "W9 Status" },
    });
    const person = await prismaUnsafe.person.create({
      data: {
        tenantId: tenant.id,
        displayName: "Status Person",
      },
    });
    const active = await prismaUnsafe.w9Request.create({
      data: {
        tenantId: tenant.id,
        personId: person.id,
        token: "11111111-1111-4111-8111-111111111111",
        status: "VIEWED",
        fileName: "signed.pdf",
        uploadedAt: new Date("2026-08-20T12:00:00.000Z"),
      },
    });
    const expired = await prismaUnsafe.w9Request.create({
      data: {
        tenantId: tenant.id,
        personId: person.id,
        token: "22222222-2222-4222-8222-222222222222",
        status: "REQUESTED",
        expiresAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    const response = await GET(new Request("https://example.test"), {
      params: Promise.resolve({ token: active.token }),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), {
      status: "VIEWED",
      uploadedAt: "2026-08-20T12:00:00.000Z",
      fileName: "signed.pdf",
    });
    const expiredResponse = await GET(new Request("https://example.test"), {
      params: Promise.resolve({ token: expired.token }),
    });
    assert.equal((await expiredResponse.json()).status, "EXPIRED");
    assert.equal(
      (await prismaUnsafe.w9Request.findUniqueOrThrow({ where: { id: expired.id } })).status,
      "REQUESTED",
    );
    const missing = await GET(new Request("https://example.test"), {
      params: Promise.resolve({ token: "not-a-real-token" }),
    });
    assert.equal(missing.status, 404);
  } finally {
    await db.stop();
  }
});
