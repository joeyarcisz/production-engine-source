/**
 * Closing a job shuts its client links, on the budget, cinematography plan and
 * treatment pages as it already did on the Book.
 *
 * /book/[token] 404s a closed job because loadProjectForBookByShareToken reads
 * the project with `deletedAt: null`. /budget/[token] and
 * /cinematography-plan/[token] resolved their token and read the row with no
 * look at the job, so a closed job's budget and plan kept serving to anyone
 * holding the URL. Both pages now filter the job's deletedAt in the same
 * tenant-scoped read that decides whether the row exists.
 *
 * /treatment/[token] had the same gap, and so did the route that serves its
 * slide images by the same token (/api/treatment/[token]/assets): a closed
 * job's deck and every image in it kept serving. Both now read through
 * openTreatmentLinkWhere (lib/treatment-portal.ts), which asks for an open job.
 *
 * The token is not cleared by Close, so the link comes back when the job is
 * reopened, exactly like the Book. Four claims against the real page modules
 * (the Book's included), the real assets route, the real Close and Reopen
 * routes and a real database:
 *
 *   open      every link serves, and the treatment's slide image loads
 *   Close     every link 404s, the image too, and every token is still on its row
 *   Reopen    every link serves again at the same URL
 *   Delete    a job moved to Deleted (the stamp alone, no close) 404s them all
 *
 * Each page's generateMetadata runs in every state too. Next streams it into
 * the 404 as well, so while the job was closed the not-found page still got
 * the title "Project Budget · <workspace name>" (and the plan's and the Book's
 * equivalents). A shut link's metadata must equal an unknown token's, which
 * names no workspace. The treatment page's title is one fixed string for
 * every token, so it has nothing to leak.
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
import { renderToStaticMarkup } from "react-dom/server";
import type { ResolvedTenantContext } from "../../lib/tenant-gate";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BUDGET_PAGE = "app/budget/[token]/page.tsx";
const PLAN_PAGE = "app/cinematography-plan/[token]/page.tsx";
const BOOK_PAGE = "app/book/[token]/page.tsx";
const TREATMENT_PAGE = "app/treatment/[token]/page.tsx";
const TREATMENT_ASSETS_ROUTE = "app/api/treatment/[token]/assets/route.ts";
const CLOSE_ROUTE = "app/api/wrap/projects/[id]/close/route.ts";
const REOPEN_ROUTE = "app/api/wrap/projects/[id]/reopen/route.ts";
const SLUG = "closed-public-link-pages";

type TokenPage = (props: {
  params: Promise<{ token: string }>;
}) => Promise<ReactElement<{ plan?: { title: string } }>>;
type TokenMetadata = (props: {
  params: Promise<{ token: string }>;
}) => Promise<{ title: string; openGraph?: { siteName: string } }>;
type RouteHandler = (
  request: Request,
  context: { params: Promise<{ id: string }> },
) => Promise<Response>;
type TokenRouteHandler = (
  request: Request,
  context: { params: Promise<{ token: string }> },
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

test("a closed job's client links 404 until the job is reopened", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "this gate needs PGlite and does not skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const { generateShareToken } = await import("../../lib/share-tokens");
  const { getWorkspaceBrand } = await import("../../lib/tenant-branding");
  const { generateTreatmentViewToken } = await import("../../lib/treatment-portal");
  const { treatmentAssetKey, treatmentAssetUrl } = await import("../../lib/treatment-assets");
  const { getTreatmentBlobStore } = await import("../../lib/treatment-blob-store");
  const { deleteTenant } = await import("../../scripts/delete-tenant");

  const stale = await prisma.tenant.findMany({
    where: { slug: SLUG },
    select: { id: true },
  });
  for (const row of stale) await deleteTenant(row.id);
  const tenant = await prisma.tenant.create({
    data: { slug: SLUG, name: "Closed public link pages" },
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
          name: "Mesquite Hardware",
        } as import("@prisma/client").Prisma.ClientUncheckedCreateInput,
        select: { id: true },
      }),
    );
    const project = await asTenant(() =>
      prisma.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name: "Dusk Spot", phase: "wrap" },
        select: { id: true },
      }),
    );
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const budgetToken = generateShareToken();
    const planToken = generateShareToken();
    await asTenant(() =>
      prisma.projectBudget.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          shareToken: budgetToken,
          shareExpiresAt: expires,
        },
      }),
    );
    await asTenant(() =>
      prisma.cinematographyPlan.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          title: "Warm tungsten at magic hour",
          shareToken: planToken,
          shareExpiresAt: expires,
        },
      }),
    );
    // The Book's link lives on the Project row, as its share route writes it.
    const bookToken = generateShareToken();
    await asTenant(() =>
      prisma.project.update({
        where: { id: project.id },
        data: { shareToken: bookToken, shareExpiresAt: expires },
      }),
    );

    // A treatment with one slide image, stored where its assets route reads.
    const treatmentToken = generateTreatmentViewToken();
    const imageKey = treatmentAssetKey(tenant.id, project.id, "png");
    const imageBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    await getTreatmentBlobStore().put(imageKey, imageBytes, { contentType: "image/png" });
    await asTenant(async () => {
      const treatment = await prisma.treatment.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          version: 1,
          title: "Dusk Spot treatment",
          createdBy: "closed-links-owner",
          viewToken: treatmentToken,
        },
        select: { id: true },
      });
      await prisma.treatmentSlide.create({
        data: {
          tenantId: tenant.id,
          treatmentId: treatment.id,
          slotKey: "cover",
          layoutType: "COVER",
          backgroundImageUrl: treatmentAssetUrl(project.id, imageKey),
        },
      });
    });

    type PageModule = { default: TokenPage; generateMetadata: TokenMetadata };
    const budgetModule = load<PageModule>(BUDGET_PAGE, {});
    const planModule = load<PageModule>(PLAN_PAGE, {});
    const bookModule = load<PageModule>(BOOK_PAGE, {});
    const at = (token: string) => ({ params: Promise.resolve({ token }) });
    const openBudget = () => budgetModule.default(at(budgetToken));
    const openPlan = () => planModule.default(at(planToken));
    const openBook = () => bookModule.default(at(bookToken));
    const treatmentModule = load<{ default: TokenPage }>(TREATMENT_PAGE, {});
    const openTreatment = () => treatmentModule.default(at(treatmentToken));
    const assets = load<{ GET: TokenRouteHandler }>(TREATMENT_ASSETS_ROUTE, {}).GET;
    const fetchImage = () =>
      assets(
        new Request(
          `http://localhost/api/treatment/${treatmentToken}/assets?key=${encodeURIComponent(imageKey)}`,
        ),
        at(treatmentToken),
      );

    const { companyName } = await asTenant(() => getWorkspaceBrand());
    // An unknown token names no workspace; a shut link must look the same.
    const unknownToken = generateShareToken();
    const unknownBudgetMetadata = await budgetModule.generateMetadata(at(unknownToken));
    const unknownPlanMetadata = await planModule.generateMetadata(at(unknownToken));
    const unknownBookMetadata = await bookModule.generateMetadata(at(unknownToken));
    assert.doesNotMatch(JSON.stringify(unknownBudgetMetadata), new RegExp(companyName));

    const assertServing = async () => {
      assert.match(renderToStaticMarkup(await openBudget()), /Dusk Spot/);
      assert.equal((await openPlan()).props.plan?.title, "Warm tungsten at magic hour");
      assert.equal(
        (await budgetModule.generateMetadata(at(budgetToken))).title,
        `Project Budget · ${companyName}`,
      );
      assert.equal(
        (await planModule.generateMetadata(at(planToken))).title,
        `Cinematography Plan · ${companyName}`,
      );
      assert.match(renderToStaticMarkup(await openBook()), /Dusk Spot/);
      assert.equal(
        (await bookModule.generateMetadata(at(bookToken))).title,
        `Production Book · ${companyName}`,
      );
      const deck = findProp(await openTreatment(), "treatment") as { title?: string } | undefined;
      assert.equal(deck?.title, "Dusk Spot treatment");
      const image = await fetchImage();
      assert.equal(image.status, 200, await image.clone().text());
      assert.deepEqual(new Uint8Array(await image.arrayBuffer()), imageBytes);
    };
    const assertShut = async () => {
      await assertNotFound(openBudget(), "budget page");
      await assertNotFound(openPlan(), "plan page");
      assert.deepEqual(
        await budgetModule.generateMetadata(at(budgetToken)),
        unknownBudgetMetadata,
        "a shut budget link must be titled like an unknown token",
      );
      assert.deepEqual(
        await planModule.generateMetadata(at(planToken)),
        unknownPlanMetadata,
        "a shut plan link must be titled like an unknown token",
      );
      await assertNotFound(openBook(), "Book page");
      assert.deepEqual(
        await bookModule.generateMetadata(at(bookToken)),
        unknownBookMetadata,
        "a shut Book link must be titled like an unknown token",
      );
      await assertNotFound(openTreatment(), "treatment page");
      assert.equal((await fetchImage()).status, 404, "a shut treatment link serves no image");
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
        budget: (await prisma.projectBudget.findFirst({
          where: { projectId: project.id },
          select: { shareToken: true },
        }))?.shareToken,
        plan: (await prisma.cinematographyPlan.findFirst({
          where: { projectId: project.id },
          select: { shareToken: true },
        }))?.shareToken,
        book: (await prisma.project.findFirst({
          where: { id: project.id },
          select: { shareToken: true },
        }))?.shareToken,
        treatment: (await prisma.treatment.findFirst({
          where: { projectId: project.id },
          select: { viewToken: true },
        }))?.viewToken,
      }));

    await t.test("an open job's budget, plan, Book and treatment links serve", assertServing);

    await t.test("Close 404s every link and leaves their tokens alone", async () => {
      const closed = await post(close);
      assert.equal(closed.status, 200, await closed.text());
      await assertShut();
      assert.deepEqual(await tokensOnRows(), {
        budget: budgetToken,
        plan: planToken,
        book: bookToken,
        treatment: treatmentToken,
      });
    });

    await t.test("Reopen serves every link again at the same URL", async () => {
      const reopened = await post(reopen);
      assert.equal(reopened.status, 200, await reopened.text());
      await assertServing();
    });

    await t.test("a job moved to Deleted 404s every link", async () => {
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
