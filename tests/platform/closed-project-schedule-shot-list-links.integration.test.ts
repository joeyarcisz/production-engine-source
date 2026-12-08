/**
 * Closing a job shuts its shoot day schedule and shot list links, the same
 * gap the budget, cinematography plan, treatment and Book pages already had
 * (tests/platform/closed-project-public-link-pages.integration.test.ts).
 *
 * /sds/[token] (ShootDaySchedule.shareToken) and /sl/[token]
 * (ShotList.shareToken) resolve their token with no look at the job, so a
 * closed job's schedule and shot list kept serving to anyone holding the
 * URL. Both scoped reads now also require `project: { deletedAt: null }`.
 *
 * The token is not cleared by Close, so the link comes back when the job is
 * reopened. Four claims against the real page modules, the real Close and
 * Reopen routes and a real database:
 *
 *   open      both pages render, each carrying its row
 *   Close     both pages 404, and both tokens are still on their rows
 *   Reopen    both pages serve again at the same URL
 *   Delete    a job moved to Deleted (the stamp alone, no close) 404s them all
 *
 * The pages run as their real source files with no stubs: they have no
 * session. The routes are transpiled with only the session read, the tenant
 * resolver and the activity log swapped out. Everything past that seam (the
 * resolvers, the tenant extension, the queries) runs unchanged.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import type { ReactElement } from "react";
import type { ResolvedTenantContext } from "../../lib/tenant-gate";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SCHEDULE_PAGE = "app/sds/[token]/page.tsx";
const SHOT_LIST_PAGE = "app/sl/[token]/page.tsx";
const CLOSE_ROUTE = "app/api/wrap/projects/[id]/close/route.ts";
const REOPEN_ROUTE = "app/api/wrap/projects/[id]/reopen/route.ts";
const SLUG = "closed-schedule-shot-list-links";

type TokenPage = (props: {
  params: Promise<{ token: string }>;
}) => Promise<ReactElement>;
type RouteHandler = (
  request: Request,
  context: { params: Promise<{ id: string }> },
) => Promise<Response>;

const runtimeRequire = createRequire(import.meta.url);

/** Load a source file as it ships, with only the named imports replaced. */
function load<T>(file: string, stubs: Record<string, unknown>): T {
  const { outputText } = ts.transpileModule(
    readFileSync(path.join(ROOT, file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: file,
    },
  );
  const fileRequire = createRequire(path.join(ROOT, file));
  const scopedRequire = (id: string): unknown => {
    if (id in stubs) return stubs[id];
    if (id.startsWith("@/")) return runtimeRequire(path.join(ROOT, id.slice(2)));
    return fileRequire(id);
  };
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", outputText)(scopedRequire, exports);
  return exports as T;
}

/** The first prop by this name anywhere under a rendered element. */
function findProp(node: unknown, name: string): unknown {
  if (!node || typeof node !== "object") return undefined;
  const props = (node as { props?: Record<string, unknown> }).props;
  if (!props) return undefined;
  if (name in props) return props[name];
  const children = Array.isArray(props.children) ? props.children : [props.children];
  for (const child of children) {
    const found = findProp(child, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

async function assertNotFound(render: Promise<unknown>, label: string) {
  await assert.rejects(render, (error: unknown) => {
    const digest = (error as { digest?: string }).digest ?? "";
    assert.match(digest, /404/, `${label}: expected notFound(), got ${String(error)}`);
    return true;
  });
}

test("a closed job's schedule and shot list links 404 until the job is reopened", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "this gate needs PGlite and does not skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const { generateShareToken } = await import("../../lib/share-tokens");
  const { deleteTenant } = await import("../../scripts/delete-tenant");

  const stale = await prisma.tenant.findMany({
    where: { slug: SLUG },
    select: { id: true },
  });
  for (const row of stale) await deleteTenant(row.id);
  const tenant = await prisma.tenant.create({
    data: { slug: SLUG, name: "Closed schedule and shot list links" },
  });
  const context: ResolvedTenantContext = {
    tenantId: tenant.id,
    userId: "closed-links-owner",
    role: "OWNER",
    status: "ACTIVE",
    accessibleProjectIds: null,
  };
  const asTenant = <T>(fn: () => T | Promise<T>) => withTenant(context, fn);

  try {
    const client = await asTenant(() =>
      prisma.client.create({
        data: {
          tenantId: tenant.id,
          name: "Foothill Textiles",
        } as import("@prisma/client").Prisma.ClientUncheckedCreateInput,
        select: { id: true },
      }),
    );
    const project = await asTenant(() =>
      prisma.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name: "Ridgeline Spot", phase: "wrap" },
        select: { id: true },
      }),
    );

    const scheduleDay = await asTenant(() =>
      prisma.scheduleDay.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          date: new Date("2026-10-01T12:00:00.000Z"),
          startTime: "07:00",
        },
        select: { id: true },
      }),
    );

    const scheduleToken = generateShareToken();
    await asTenant(() =>
      prisma.shootDaySchedule.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          scheduleDayId: scheduleDay.id,
          title: "Day 1 Schedule",
          shareToken: scheduleToken,
        },
        select: { id: true },
      }),
    );

    const shotListToken = generateShareToken();
    await asTenant(() =>
      prisma.shotList.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          title: "Ridgeline Spot Shots",
          shareToken: shotListToken,
        },
        select: { id: true },
      }),
    );

    type PageModule = { default: TokenPage };
    const scheduleModule = load<PageModule>(SCHEDULE_PAGE, {});
    const shotListModule = load<PageModule>(SHOT_LIST_PAGE, {});
    const at = (token: string) => ({ params: Promise.resolve({ token }) });
    const openSchedule = () => scheduleModule.default(at(scheduleToken));
    const openShotList = () => shotListModule.default(at(shotListToken));

    const assertServing = async () => {
      const schedule = findProp(await openSchedule(), "cells") as
        | Array<{ label: string; value: unknown }>
        | undefined;
      const scheduleTitle = schedule?.find((cell) => cell.label === "Production")?.value;
      assert.equal(scheduleTitle, "Ridgeline Spot");
      const shotListCells = findProp(await openShotList(), "cells") as
        | Array<{ label: string; value: unknown }>
        | undefined;
      const shotListTitle = shotListCells?.find((cell) => cell.label === "Production")?.value;
      assert.equal(shotListTitle, "Ridgeline Spot");
    };
    const assertShut = async () => {
      await assertNotFound(openSchedule(), "schedule page");
      await assertNotFound(openShotList(), "shot list page");
    };

    // The only session reads in Close and Reopen, plus the activity log.
    const routeStubs = {
      "@/lib/route-tenant": {
        withTenantRoute: (handler: RouteHandler) =>
          withTenantRoute(handler, async () => context),
      },
      "@/lib/admin-auth": {
        authorizeRequest: async () => null,
        getSessionUserFromRequest: async () => ({ id: context.userId }),
      },
      "@/lib/activity": { logActivity: async () => ({ id: "activity" }) },
    };
    const close = load<{ POST: RouteHandler }>(CLOSE_ROUTE, routeStubs).POST;
    const reopen = load<{ POST: RouteHandler }>(REOPEN_ROUTE, routeStubs).POST;
    const post = (handler: RouteHandler) =>
      handler(new Request("http://localhost/", { method: "POST" }), {
        params: Promise.resolve({ id: project.id }),
      });
    const tokensOnRows = () =>
      asTenant(async () => ({
        schedule: (await prisma.shootDaySchedule.findFirst({
          where: { projectId: project.id },
          select: { shareToken: true },
        }))?.shareToken,
        shotList: (await prisma.shotList.findFirst({
          where: { projectId: project.id },
          select: { shareToken: true },
        }))?.shareToken,
      }));

    await t.test("an open job's schedule and shot list links serve", assertServing);

    await t.test("Close 404s both links and leaves their tokens alone", async () => {
      const closed = await post(close);
      assert.equal(closed.status, 200, await closed.text());
      await assertShut();
      assert.deepEqual(await tokensOnRows(), {
        schedule: scheduleToken,
        shotList: shotListToken,
      });
    });

    await t.test("Reopen serves both links again at the same URL", async () => {
      const reopened = await post(reopen);
      assert.equal(reopened.status, 200, await reopened.text());
      await assertServing();
    });

    await t.test("a job moved to Deleted 404s both links", async () => {
      // What the Projects list's Delete writes: the stamp alone, no close.
      await asTenant(() =>
        prisma.project.update({
          where: { id: project.id },
          data: { deletedAt: new Date() },
        }),
      );
      await assertShut();
    });
  } finally {
    await deleteTenant(tenant.id);
    await prisma.$disconnect();
    await db.stop();
  }
});
