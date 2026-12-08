import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

test("GLM's crew liveness classifier preserves its source response semantics", async () => {
  const { classifyCrewLivenessResponse } = await import(
    "../../lib/crew-liveness-sweep"
  );

  assert.deepEqual(
    classifyCrewLivenessResponse({
      requestedUrl: "https://crew.example",
      finalUrl: "https://crew.example",
      status: 200,
    }),
    { status: "live", httpStatus: 200, finalUrl: "https://crew.example" },
  );
  assert.deepEqual(
    classifyCrewLivenessResponse({
      requestedUrl: "https://crew.example",
      finalUrl: "https://new-crew.example",
      status: 200,
    }),
    {
      status: "redirect",
      httpStatus: 200,
      finalUrl: "https://new-crew.example",
    },
  );
  assert.deepEqual(
    classifyCrewLivenessResponse({
      requestedUrl: "https://crew.example",
      finalUrl: "https://crew.example",
      status: 405,
    }),
    {
      status: "live",
      httpStatus: 405,
      note: "HEAD rejected, assumed live",
    },
  );
  assert.deepEqual(
    classifyCrewLivenessResponse({
      requestedUrl: "https://crew.example",
      finalUrl: "https://crew.example",
      status: 404,
    }),
    { status: "dead", httpStatus: 404 },
  );
});

test("the tenant sweep writes only the workspace it is currently processing", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { runCrewLivenessSweep } = await import("../../lib/crew-liveness-sweep");
    const tenantA = await prisma.tenant.create({
      data: { slug: "crew-liveness-a", name: "Crew Liveness A" },
    });
    const tenantB = await prisma.tenant.create({
      data: { slug: "crew-liveness-b", name: "Crew Liveness B" },
    });
    const asA = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantB.id }, fn);
    const crewA = await asA(() =>
      prisma.crewMember.create({
        data: {
          tenantId: tenantA.id,
          name: "A Crew",
          role: "Gaffer",
          website: "https://dead.example",
          priorityTier: "A",
        },
      }),
    );
    const crewB = await asB(() =>
      prisma.crewMember.create({
        data: {
          tenantId: tenantB.id,
          name: "B Crew",
          role: "Key Grip",
          website: "https://redirect.example",
          priorityTier: "B",
        },
      }),
    );

    const result = await runCrewLivenessSweep({
      now: new Date("2026-08-23T12:00:00.000Z"),
      fetcher: (async (url: string | URL | Request) => {
        const requestedUrl = String(url);
        if (requestedUrl === "https://dead.example") {
          return { status: 404, url: requestedUrl } as Response;
        }
        return { status: 200, url: "https://new-crew.example" } as Response;
      }) as typeof fetch,
    });

    assert.deepEqual(result, {
      tenants: 2,
      checked: 2,
      dead: 1,
      redirects: 1,
      live: 0,
      errors: 0,
      failed: 0,
      batchSize: 80,
      deadSamples: [
        { name: "A Crew", website: "https://dead.example", httpStatus: 404 },
      ],
    });

    const afterA = await asA(() =>
      prisma.crewMember.findFirstOrThrow({ where: { id: crewA.id } }),
    );
    const afterB = await asB(() =>
      prisma.crewMember.findFirstOrThrow({ where: { id: crewB.id } }),
    );
    assert.equal(afterA.lastVerifiedAt?.toISOString(), "2026-08-23T12:00:00.000Z");
    assert.match(afterA.notes ?? "", /site dead \(HTTP 404\)/);
    assert.equal(afterB.lastVerifiedAt?.toISOString(), "2026-08-23T12:00:00.000Z");
    assert.match(afterB.notes ?? "", /redirect to https:\/\/new-crew\.example/);
  } finally {
    await db.stop();
  }
});

test("the cron route remains machine-authenticated and scheduled at GLM's weekly cadence", () => {
  const route = readFileSync("app/api/cron/crew-liveness/route.ts", "utf8");
  const schedule = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons: Array<{ path: string; schedule: string }>;
  };

  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /runCrewLivenessSweep/);
  assert.deepEqual(
    schedule.crons.filter((cron) => cron.path === "/api/cron/crew-liveness"),
    [{ path: "/api/cron/crew-liveness", schedule: "0 6 \* \* 0" }],
  );
});
