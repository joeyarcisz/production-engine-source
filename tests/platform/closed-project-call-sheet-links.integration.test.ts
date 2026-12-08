/**
 * Closing a job shuts its call sheet and talent call sheet links, on both the
 * personal (recipient) view and the legacy shared (shareToken) view, the same
 * way it already shuts the Book, budget, plan and treatment links.
 *
 * /cs/[token] and /tcs/[token] resolve a token through resolveCallSheetToken /
 * resolveTalentCallSheetToken, which cannot see the job. Each page's own read
 * of the recipient or the sheet now also requires the parent project to have
 * `deletedAt: null`, so a closed job's link 404s there before the view stamp
 * runs, and the confirm routes carry the identical filter so a closed job's
 * crew or talent cannot record a confirm either.
 *
 * The token is not cleared by Close, so the link comes back when the job is
 * reopened, exactly like the Book. Four states against the real page modules,
 * the real confirm routes, the real Close and Reopen routes and a real
 * database:
 *
 *   open      every link serves, and each confirm route returns 200
 *   Close     every link 404s, confirm 404s too, and every token stays on its
 *             row; the closed-state calls above must not move a recipient's
 *             viewCount, lastViewedAt or confirmStatus
 *   Reopen    every link serves again at the same URL, confirm 200s again
 *   Delete    a job moved to Deleted (the stamp alone, no close) 404s them all
 *
 * The pages run as their real source files with no stubs: they have no
 * session. The confirm routes have none either (the token is the whole
 * capability), so they load with no stubs too. Close and Reopen are
 * transpiled with only the session read, the tenant resolver and the
 * activity log swapped out, the same seam the reference test uses.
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
const CS_PAGE = "app/cs/[token]/page.tsx";
const TCS_PAGE = "app/tcs/[token]/page.tsx";
const CS_CONFIRM_ROUTE = "app/api/cs/public/[token]/confirm/route.ts";
const TCS_CONFIRM_ROUTE = "app/api/tcs/public/[token]/confirm/route.ts";
const CLOSE_ROUTE = "app/api/wrap/projects/[id]/close/route.ts";
const REOPEN_ROUTE = "app/api/wrap/projects/[id]/reopen/route.ts";
const SLUG = "closed-call-sheet-links";

type TokenPage = (props: {
  params: Promise<{ token: string }>;
}) => Promise<ReactElement>;
type TokenRouteHandler = (
  request: Request,
  context: { params: Promise<{ token: string }> },
) => Promise<Response>;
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

/**
 * The first prop by this name anywhere under a returned element. The print
 * bodies are async server components, which a synchronous renderer cannot
 * run, so the check reads what the page handed them instead.
 */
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

test("a closed job's call sheet and talent call sheet links 404 until reopened", async (t) => {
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
    data: { slug: SLUG, name: "Closed call sheet links" },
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
        data: { tenantId: tenant.id, name: "Amber Freight" },
        select: { id: true },
      }),
    );
    const project = await asTenant(() =>
      prisma.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name: "Harbor Spot", phase: "wrap" },
        select: { id: true },
      }),
    );

    const csRecipientToken = generateShareToken();
    const csShareToken = generateShareToken();
    const tcsRecipientToken = generateShareToken();
    const tcsShareToken = generateShareToken();

    const callSheet = await asTenant(() =>
      prisma.callSheet.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          shootDate: new Date("2026-10-01"),
          callTime: "07:00",
          shareToken: csShareToken,
        },
        select: { id: true },
      }),
    );
    const csRecipient = await asTenant(() =>
      prisma.callSheetRecipient.create({
        data: {
          tenantId: tenant.id,
          callSheetId: callSheet.id,
          name: "Casey Rigger",
          email: "casey@example.com",
          emailLower: "casey@example.com",
          sourceLabel: "Crew",
          token: csRecipientToken,
        },
        select: { id: true },
      }),
    );

    const talentCallSheet = await asTenant(() =>
      prisma.talentCallSheet.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          shootDate: new Date("2026-10-01"),
          generalCallTime: "08:00",
          shareToken: tcsShareToken,
        },
        select: { id: true },
      }),
    );
    const tcsRecipient = await asTenant(() =>
      prisma.talentCallSheetRecipient.create({
        data: {
          tenantId: tenant.id,
          talentCallSheetId: talentCallSheet.id,
          name: "Dana Talent",
          email: "dana@example.com",
          emailLower: "dana@example.com",
          sourceLabel: "Talent",
          token: tcsRecipientToken,
        },
        select: { id: true },
      }),
    );

    type PageModule = { default: TokenPage };
    const csModule = load<PageModule>(CS_PAGE, {});
    const tcsModule = load<PageModule>(TCS_PAGE, {});
    const at = (token: string) => ({ params: Promise.resolve({ token }) });
    const openCsRecipient = () => csModule.default(at(csRecipientToken));
    const openCsShare = () => csModule.default(at(csShareToken));
    const openTcsRecipient = () => tcsModule.default(at(tcsRecipientToken));
    const openTcsShare = () => tcsModule.default(at(tcsShareToken));

    const csConfirm = load<{ POST: TokenRouteHandler }>(CS_CONFIRM_ROUTE, {}).POST;
    const tcsConfirm = load<{ POST: TokenRouteHandler }>(TCS_CONFIRM_ROUTE, {}).POST;
    const confirm = (handler: TokenRouteHandler, token: string) =>
      handler(
        new Request(`http://localhost/confirm`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "confirmed" }),
        }),
        at(token),
      );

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
        csRecipient: (await prisma.callSheetRecipient.findFirst({
          where: { id: csRecipient.id },
          select: { token: true },
        }))?.token,
        csShare: (await prisma.callSheet.findFirst({
          where: { id: callSheet.id },
          select: { shareToken: true },
        }))?.shareToken,
        tcsRecipient: (await prisma.talentCallSheetRecipient.findFirst({
          where: { id: tcsRecipient.id },
          select: { token: true },
        }))?.token,
        tcsShare: (await prisma.talentCallSheet.findFirst({
          where: { id: talentCallSheet.id },
          select: { shareToken: true },
        }))?.shareToken,
      }));

    const recipientEngagement = () =>
      asTenant(async () => ({
        cs: await prisma.callSheetRecipient.findFirst({
          where: { id: csRecipient.id },
          select: { viewCount: true, lastViewedAt: true, confirmStatus: true },
        }),
        tcs: await prisma.talentCallSheetRecipient.findFirst({
          where: { id: tcsRecipient.id },
          select: { viewCount: true, lastViewedAt: true, confirmStatus: true },
        }),
      }));

    const assertServing = async () => {
      // The personal view leads with the recipient's confirm bar; the shared
      // view has none. Both hand the sheet itself to its print body.
      const csPersonal = await openCsRecipient();
      assert.equal(findProp(csPersonal, "token"), csRecipientToken);
      assert.equal((findProp(csPersonal, "callSheet") as { id: string }).id, callSheet.id);
      const csShared = await openCsShare();
      assert.equal(findProp(csShared, "token"), undefined);
      assert.equal((findProp(csShared, "callSheet") as { id: string }).id, callSheet.id);
      const tcsPersonal = await openTcsRecipient();
      assert.equal(findProp(tcsPersonal, "token"), tcsRecipientToken);
      assert.equal((findProp(tcsPersonal, "tcs") as { id: string }).id, talentCallSheet.id);
      const tcsShared = await openTcsShare();
      assert.equal(findProp(tcsShared, "token"), undefined);
      assert.equal((findProp(tcsShared, "tcs") as { id: string }).id, talentCallSheet.id);
      const csConfirmed = await confirm(csConfirm, csRecipientToken);
      assert.equal(csConfirmed.status, 200, await csConfirmed.clone().text());
      assert.equal((await csConfirmed.json()).ok, true);
      const tcsConfirmed = await confirm(tcsConfirm, tcsRecipientToken);
      assert.equal(tcsConfirmed.status, 200, await tcsConfirmed.clone().text());
      assert.equal((await tcsConfirmed.json()).ok, true);
    };
    const assertShut = async () => {
      await assertNotFound(openCsRecipient(), "cs recipient page");
      await assertNotFound(openCsShare(), "cs share page");
      await assertNotFound(openTcsRecipient(), "tcs recipient page");
      await assertNotFound(openTcsShare(), "tcs share page");
      assert.equal((await confirm(csConfirm, csRecipientToken)).status, 404);
      assert.equal((await confirm(tcsConfirm, tcsRecipientToken)).status, 404);
    };

    await t.test("an open job's call sheet and talent call sheet links serve", assertServing);

    await t.test("Close 404s every link, blocks confirm and leaves tokens and engagement alone", async () => {
      const before = await recipientEngagement();
      const closed = await post(close);
      assert.equal(closed.status, 200, await closed.text());
      await assertShut();
      assert.deepEqual(await tokensOnRows(), {
        csRecipient: csRecipientToken,
        csShare: csShareToken,
        tcsRecipient: tcsRecipientToken,
        tcsShare: tcsShareToken,
      });
      assert.deepEqual(await recipientEngagement(), before);
    });

    await t.test("Reopen serves every link again at the same URL", async () => {
      const reopened = await post(reopen);
      assert.equal(reopened.status, 200, await reopened.text());
      await assertServing();
    });

    await t.test("a job moved to Deleted 404s every link and blocks confirm", async () => {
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
