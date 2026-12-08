/**
 * A closed job reads; it does not write.
 *
 * Close project stamps `deletedAt` so a finished job leaves the active lists.
 * Every read page under app/app/production/projects/[id]/ loaded the project
 * through `getActiveProject()`, which reads that stamp as gone, so the moment a
 * producer closed a job its Production Book answered 404 with every record
 * still in the database. Those pages now load through `getReadableProject()`.
 *
 * Three claims, each against the real modules and a real database:
 *
 *   the loader     open and closed jobs read; a job moved to Deleted does not
 *   the Book page  the actual page module renders a closed job, and still
 *                  404s a deleted one; a closed job's cover offers a revoke
 *                  for each client link it still holds, and nothing else
 *   the writes     the route the Book's own editors call still refuses a
 *                  closed job, and still accepts an open one
 *
 * The page and the route run as their real source files, transpiled here so
 * the session read can be swapped for a fixed tenant. Everything past that
 * seam (the loaders, the tenant extension, the queries) runs unchanged.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { ProjectClosedProvider } from "../../components/admin/production/project-shell/ProjectClosedContext";
import type { ResolvedTenantContext } from "../../lib/tenant-gate";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BOOK_PAGE = "app/app/production/projects/[id]/book/page.tsx";
const PROJECT_ROUTE = "app/api/production/projects/[id]/route.ts";
const SLUG = "closed-read-pages";

type Params = { params: Promise<{ id: string }> };
type RouteHandler = (request: Request, context: Params) => Promise<Response>;
type BookPage = (props: Params) => Promise<ReactElement<{
  snapshot: {
    project: { id: string; title: string };
    readOnly: boolean;
    nextAction: unknown;
    clientLinks: unknown;
  };
}>>;

/** The editor controls a producer sees on an open job's Book cover. */
const BOOK_EDIT_CONTROLS = [
  "Edit title",
  "Edit details",
  "Share / Send",
  "Upload logo",
] as const;

const router = {
  bfcacheId: "closed-project-read-pages",
  back() {}, forward() {}, refresh() {}, hmrRefresh() {},
  push() {}, replace() {}, async prefetch() {},
};

/** Render a page element the way the project shell mounts it. */
function renderInShell(element: ReactNode, isClosed: boolean, pathname: string) {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router },
      createElement(PathnameContext.Provider, { value: pathname },
        createElement(SearchParamsContext.Provider, { value: new URLSearchParams() },
          createElement(ProjectClosedProvider, { isClosed }, element)))),
  );
}

test("a closed job's Book renders and its writes stay refused", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "this gate needs PGlite and does not skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const adminAuth = await import("../../lib/admin-auth");
  const { deleteTenant } = await import("../../scripts/delete-tenant");
  const { getActiveProject, getReadableProject } = await import(
    "../../lib/project-utils"
  );

  const stale = await prisma.tenant.findMany({
    where: { slug: SLUG },
    select: { id: true },
  });
  for (const row of stale) await deleteTenant(row.id);
  const tenant = await prisma.tenant.create({
    data: { slug: SLUG, name: "Closed read pages" },
  });
  const context: ResolvedTenantContext = {
    tenantId: tenant.id,
    userId: "closed-read-owner",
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
          name: "Mesquite Hardware",
        } as import("@prisma/client").Prisma.ClientUncheckedCreateInput,
        select: { id: true },
      }),
    );
    const newProject = (
      data: Omit<import("@prisma/client").Prisma.ProjectUncheckedCreateInput, "tenantId" | "clientId">,
    ) =>
      asTenant(() =>
        prisma.project.create({
          data: { tenantId: tenant.id, clientId: client.id, ...data },
          select: { id: true },
        }),
      );
    const closedAt = new Date("2026-09-03T12:00:00.000Z");
    const open = await newProject({ name: "Still shooting" });
    // Exactly what POST /api/wrap/projects/[id]/close writes.
    const closed = await newProject({
      name: "Wrapped and closed",
      phase: "closed",
      status: "closed",
      closedAt,
      deletedAt: closedAt,
    });
    // What the Projects list's Delete writes: the stamp alone, no close.
    const deleted = await newProject({
      name: "Moved to Deleted",
      phase: "pre_pro",
      deletedAt: new Date(),
    });

    await t.test("the read loader keeps a closed job and drops a deleted one", async () => {
      const read = (id: string) =>
        asTenant(() => getReadableProject(id, { select: { id: true } }));
      assert.equal((await read(open.id))?.id, open.id);
      assert.equal((await read(closed.id))?.id, closed.id);
      assert.equal(await read(deleted.id), null);
      // The write-side loader is unchanged: it still reads a closed job as gone.
      assert.equal(
        await asTenant(() => getActiveProject(closed.id, { select: { id: true } })),
        null,
      );
    });

    const runtimeRequire = createRequire(import.meta.url);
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

    // The page's only session read is runPageInTenantScope. Everything it
    // calls inside that scope is the real module.
    const book = load<{ default: BookPage }>(BOOK_PAGE, {
      "@/lib/page-tenant": {
        runPageInTenantScope: <T>(fn: () => T | Promise<T>) => asTenant(fn),
      },
    }).default;
    const renderBook = (id: string) => book({ params: Promise.resolve({ id }) });

    await t.test("the Book page renders a closed job, read-only", async () => {
      const element = await renderBook(closed.id);
      assert.equal(element.props.snapshot.project.id, closed.id);
      assert.equal(element.props.snapshot.readOnly, true);
      assert.equal(element.props.snapshot.nextAction, null);

      const html = renderInShell(element, true, `/app/production/projects/${closed.id}/book`);
      assert.match(html, /Wrapped and closed/);
      for (const control of BOOK_EDIT_CONTROLS) {
        assert.doesNotMatch(html, new RegExp(control), `a closed Book must not offer "${control}"`);
      }
      // No chapter door into the legacy workspace, which still 404s a closed job.
      assert.doesNotMatch(html, new RegExp(`projects/${closed.id}\\?tab=`));
      // It holds no client link, so there is nothing to revoke either.
      assert.deepEqual(element.props.snapshot.clientLinks, {
        book: false,
        budget: false,
        cinematographyPlans: [],
      });
      assert.doesNotMatch(html, /Client links/);
    });

    await t.test("a closed Book offers a revoke for each link it still holds", async () => {
      // Links made while the job was open, left in place by Close project.
      const linked = await newProject({
        name: "Closed with links out",
        phase: "closed",
        status: "closed",
        closedAt,
        deletedAt: closedAt,
        shareToken: "closed-read-pages-book-link",
      });
      await asTenant(() =>
        prisma.projectBudget.create({
          data: {
            tenantId: tenant.id,
            projectId: linked.id,
            shareToken: "closed-read-pages-budget-link",
          },
        }),
      );
      const plan = await asTenant(() =>
        prisma.cinematographyPlan.create({
          data: {
            tenantId: tenant.id,
            projectId: linked.id,
            title: "Night interior look",
            shareToken: "closed-read-pages-plan-link",
            shareExpiresAt: new Date("2099-01-01T00:00:00.000Z"),
          },
          select: { id: true },
        }),
      );
      // Revoked before the close: the plan route stamps shareRevokedAt.
      await asTenant(() =>
        prisma.cinematographyPlan.create({
          data: {
            tenantId: tenant.id,
            projectId: linked.id,
            title: "Scout look",
            shareRevokedAt: closedAt,
          },
        }),
      );

      const element = await renderBook(linked.id);
      assert.deepEqual(element.props.snapshot.clientLinks, {
        book: true,
        budget: true,
        cinematographyPlans: [{ id: plan.id, title: "Night interior look" }],
      });

      const html = renderInShell(element, true, `/app/production/projects/${linked.id}/book`);
      assert.match(html, /Client links/);
      assert.match(html, /Cinematography Plan: Night interior look/);
      assert.doesNotMatch(html, /Cinematography Plan: Scout look/);
      assert.equal((html.match(/>Revoke</g) ?? []).length, 3, "one Revoke per live link");
      for (const control of ["Share / Send", "Create share link", "Expires after", "Rotate expiry"]) {
        assert.doesNotMatch(html, new RegExp(control), `a closed Book must not offer "${control}"`);
      }
    });

    await t.test("an open job's Book keeps every control", async () => {
      const element = await renderBook(open.id);
      assert.equal(element.props.snapshot.readOnly, false);
      const html = renderInShell(element, false, `/app/production/projects/${open.id}/book`);
      for (const control of BOOK_EDIT_CONTROLS) {
        assert.match(html, new RegExp(control), `an open Book must offer "${control}"`);
      }
      assert.match(html, new RegExp(`projects/${open.id}\\?tab=`));
    });

    await t.test("the Book page still 404s a job moved to Deleted", async () => {
      await assert.rejects(renderBook(deleted.id), (error: unknown) => {
        const digest = (error as { digest?: string }).digest ?? "";
        assert.match(digest, /404/, `expected notFound(), got ${String(error)}`);
        return true;
      });
    });

    // PATCH /api/production/projects/[id] is what the Book's title, cover and
    // logo editors call.
    const route = load<{ PATCH: RouteHandler }>(PROJECT_ROUTE, {
      "@/lib/route-tenant": {
        withTenantRoute: (handler: RouteHandler) =>
          withTenantRoute(handler, async () => context),
      },
      "@/lib/admin-auth": {
        ...adminAuth,
        requireAdminUser: async () => ({
          id: context.userId,
          email: "owner@example.invalid",
          name: "Owner",
          role: "OWNER",
        }),
      },
    });
    const rename = (id: string, name: string) =>
      route.PATCH(
        new Request(`http://localhost/api/production/projects/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          // The title editor's exact body: the donor field, stored as `name`.
          body: JSON.stringify({ title: name }),
        }),
        { params: Promise.resolve({ id }) },
      );
    const nameOf = async (id: string) =>
      (
        await asTenant(() =>
          prisma.project.findFirst({ where: { id }, select: { name: true } }),
        )
      )?.name;

    await t.test("the Book's editor route refuses a closed job", async () => {
      const refused = await rename(closed.id, "Renamed after close");
      assert.ok(
        refused.status === 404 || refused.status === 409,
        `a write to a closed job must be refused, got ${refused.status}`,
      );
      assert.equal(await nameOf(closed.id), "Wrapped and closed");
    });

    await t.test("the same route still writes an open job", async () => {
      const accepted = await rename(open.id, "Still shooting, renamed");
      assert.equal(accepted.status, 200, await accepted.text());
      assert.equal(await nameOf(open.id), "Still shooting, renamed");
    });
  } finally {
    await deleteTenant(tenant.id);
    await prisma.$disconnect();
    await db.stop();
  }
});
