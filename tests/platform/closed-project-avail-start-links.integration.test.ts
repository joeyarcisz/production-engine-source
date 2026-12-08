/**
 * Closing a job shuts its crew availability ask and its crew start packet,
 * the same rule call sheets, schedules and shot lists already follow
 * (tests/platform/closed-project-call-sheet-links.integration.test.ts).
 *
 * /avail/[token] (CrewAvailabilityRequest.token) and /start/[token]
 * (CrewStartPacketLink.token) resolved their token with no look at the job,
 * so a closed job's ask and packet kept serving, and their routes kept
 * writing: Respond recorded an answer (and could move the crew line to held),
 * the page stamped a view, and the packet POST saved contact details. Every
 * scoped read and write behind both links now also requires
 * `project: { deletedAt: null }`, and each page's title answers exactly like
 * an unknown token's while the job is shut, so the 404 names no workspace.
 *
 * The tokens are not cleared by Close, so both links come back when the job
 * is reopened. Four claims against the real page and route modules, the real
 * Close and Reopen routes and a real database:
 *
 *   open      both pages render and name the workspace in their titles, the
 *             calendar hold and packet GET serve, Respond and the packet POST
 *             save
 *   Close     every surface 404s, nothing is recorded (no answer, no view, no
 *             move to held, no contact), the titles equal an unknown token's,
 *             and both tokens stay on their rows
 *   Reopen    everything serves and saves again at the same URL
 *   Delete    a job moved to Deleted (the stamp alone, no close) shuts it all
 *
 * The pages run as their real source files with no stubs. The public routes
 * swap out only the rate limiter (it reads request headers and a shared
 * store) and Respond's activity log. Close and Reopen swap out only the
 * session read, the tenant resolver and the activity log.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import type { ResolvedTenantContext } from "../../lib/tenant-gate";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const AVAIL_PAGE = "app/avail/[token]/page.tsx";
const AVAIL_CALENDAR_ROUTE = "app/api/avail/public/[token]/calendar/route.ts";
const AVAIL_RESPOND_ROUTE = "app/api/avail/public/[token]/respond/route.ts";
const START_PAGE = "app/start/[token]/page.tsx";
const START_ROUTE = "app/api/start/[token]/route.ts";
const CLOSE_ROUTE = "app/api/wrap/projects/[id]/close/route.ts";
const REOPEN_ROUTE = "app/api/wrap/projects/[id]/reopen/route.ts";
const SLUG = "closed-avail-start-links";

type TokenParams = { params: Promise<{ token: string }> };
type PageModule = {
  default: (props: TokenParams) => Promise<ReactElement>;
  generateMetadata: (props: TokenParams) => Promise<Metadata>;
};
type TokenRoute = (request: Request, context: TokenParams) => Promise<Response>;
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

test("a closed job's availability ask and start packet 404 until the job is reopened", async (t) => {
  const db = await startDatabase();
  assert.ok(db, "this gate needs PGlite and does not skip");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  // The real send routes mint both links with generatePublicToken, and the
  // resolvers reject any other shape (isPublicToken).
  const { generatePublicToken } = await import("../../lib/tokens");
  const { getWorkspaceBrand } = await import("../../lib/tenant-branding");
  const { deleteTenant } = await import("../../scripts/delete-tenant");

  const stale = await prisma.tenant.findMany({
    where: { slug: SLUG },
    select: { id: true },
  });
  for (const row of stale) await deleteTenant(row.id);
  const tenant = await prisma.tenant.create({
    data: { slug: SLUG, name: "Mesquite Signal Films" },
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
    const crewLine = (name: string, role: string) =>
      asTenant(() =>
        prisma.projectCrew.create({
          data: { tenantId: tenant.id, projectId: project.id, name, role },
          select: { id: true },
        }),
      );
    const askedLine = await crewLine("Rosa Quintero", "Gaffer");
    const packetLine = await crewLine("Dale Whitfield", "Key Grip");

    const availToken = generatePublicToken();
    await asTenant(() =>
      prisma.crewAvailabilityRequest.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          projectCrewId: askedLine.id,
          name: "Rosa Quintero",
          email: "rosa@example.com",
          emailLower: "rosa@example.com",
          role: "Gaffer",
          token: availToken,
          startDate: new Date("2026-11-03T12:00:00.000Z"),
          endDate: new Date("2026-11-04T12:00:00.000Z"),
        },
        select: { id: true },
      }),
    );
    const startToken = generatePublicToken();
    await asTenant(() =>
      prisma.crewStartPacketLink.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          projectCrewId: packetLine.id,
          token: startToken,
        },
        select: { id: true },
      }),
    );

    const at = (token: string): TokenParams => ({ params: Promise.resolve({ token }) });
    const json = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    // The rate limiter reads request headers and a shared store; neither is
    // what these routes decide, so it always lets the request through.
    const rateLimit = {
      "@/lib/rate-limit": {
        RATE_LIMITS: { publicDocLookup: {}, estimatePortalRespond: {}, crewStartPacket: {} },
        rateLimitGuard: async () => ({ blocked: false, ip: "203.0.113.7" }),
      },
    };
    const availModule = load<PageModule>(AVAIL_PAGE, {});
    const startModule = load<PageModule>(START_PAGE, {});
    const calendar = load<{ GET: TokenRoute }>(AVAIL_CALENDAR_ROUTE, rateLimit).GET;
    const respond = load<{ POST: TokenRoute }>(AVAIL_RESPOND_ROUTE, {
      ...rateLimit,
      "@/lib/activity": { logActivity: async () => ({ id: "activity" }) },
    }).POST;
    const startRoute = load<{ GET: TokenRoute; POST: TokenRoute }>(START_ROUTE, rateLimit);

    const hold = () =>
      calendar(new Request("http://localhost/api/avail/public/hold/calendar"), at(availToken));
    const answer = (response: string) =>
      respond(new Request("http://localhost/api/avail/public/hold/respond", json({ response })), at(availToken));
    const packet = () => startRoute.GET(new Request("http://localhost/api/start/packet"), at(startToken));
    const saveContact = (phone: string) =>
      startRoute.POST(new Request("http://localhost/api/start/packet", json({ phone })), at(startToken));

    /** Everything a shut link must not change. */
    const recorded = () =>
      asTenant(async () => {
        const ask = await prisma.crewAvailabilityRequest.findFirst({
          where: { projectCrewId: askedLine.id },
          select: { token: true, response: true, respondedAt: true, viewCount: true, lastViewedAt: true },
        });
        const asked = await prisma.projectCrew.findFirst({
          where: { id: askedLine.id },
          select: { bookingStatus: true },
        });
        const packed = await prisma.projectCrew.findFirst({
          where: { id: packetLine.id },
          select: { contactPhone: true, contactSubmittedAt: true },
        });
        const link = await prisma.crewStartPacketLink.findFirst({
          where: { projectCrewId: packetLine.id },
          select: { token: true },
        });
        return { ask, bookingStatus: asked?.bookingStatus ?? null, packed, startToken: link?.token };
      });

    const { companyName } = await asTenant(() => getWorkspaceBrand());
    // An unknown token names no workspace; a shut link must look the same.
    const unknownToken = generatePublicToken();
    const unknownAvailMetadata = await availModule.generateMetadata(at(unknownToken));
    const unknownStartMetadata = await startModule.generateMetadata(at(unknownToken));
    assert.ok(!JSON.stringify(unknownAvailMetadata).includes(companyName));
    assert.ok(!JSON.stringify(unknownStartMetadata).includes(companyName));

    const assertServing = async (label: string) => {
      const ask = await availModule.default(at(availToken));
      assert.equal(findProp(ask, "token"), availToken, `${label}: availability page`);
      assert.equal(
        (await availModule.generateMetadata(at(availToken))).title,
        `Availability check · ${companyName}`,
      );
      const ics = await hold();
      assert.equal(ics.status, 200, `${label}: calendar hold ${await ics.clone().text()}`);
      assert.match(ics.headers.get("content-type") ?? "", /text\/calendar/);

      const page = await startModule.default(at(startToken));
      assert.equal(findProp(page, "token"), startToken, `${label}: start packet page`);
      assert.equal(
        (await startModule.generateMetadata(at(startToken))).title,
        `Get started · ${companyName}`,
      );
      const got = await packet();
      assert.equal(got.status, 200, `${label}: packet GET`);
      assert.equal(((await got.json()) as { projectName: string }).projectName, "Ridgeline Spot");
    };
    const assertShut = async (label: string) => {
      await assertNotFound(availModule.default(at(availToken)), `${label}: availability page`);
      await assertNotFound(startModule.default(at(startToken)), `${label}: start packet page`);
      assert.deepEqual(await availModule.generateMetadata(at(availToken)), unknownAvailMetadata);
      assert.deepEqual(await startModule.generateMetadata(at(startToken)), unknownStartMetadata);
      assert.equal((await hold()).status, 404, `${label}: calendar hold`);
      assert.equal((await packet()).status, 404, `${label}: packet GET`);
      assert.equal((await answer("available")).status, 404, `${label}: Respond`);
      assert.equal((await saveContact("512-555-0199")).status, 404, `${label}: packet POST`);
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

    await t.test("an open job's ask and start packet serve, and their routes save", async () => {
      await assertServing("open");
      const answered = await answer("tentative");
      assert.equal(answered.status, 200, await answered.text());
      const saved = await saveContact("512-555-0144");
      assert.equal(saved.status, 200, await saved.text());
      const now = await recorded();
      assert.equal(now.ask?.response, "tentative");
      assert.equal(now.packed?.contactPhone, "512-555-0144");
    });

    await t.test("Close 404s every surface, records nothing and leaves both tokens alone", async () => {
      const closed = await post(close);
      assert.equal(closed.status, 200, await closed.text());
      const before = await recorded();
      await assertShut("closed");
      // No answer, no view stamp, no move to held, no contact saved.
      assert.deepEqual(await recorded(), before);
      assert.equal(before.ask?.token, availToken);
      assert.equal(before.startToken, startToken);
    });

    await t.test("Reopen serves both links and their routes again at the same URL", async () => {
      const reopened = await post(reopen);
      assert.equal(reopened.status, 200, await reopened.text());
      await assertServing("reopened");
      const answered = await answer("available");
      assert.equal(answered.status, 200, await answered.text());
      const saved = await saveContact("512-555-0177");
      assert.equal(saved.status, 200, await saved.text());
      const now = await recorded();
      assert.equal(now.ask?.response, "available");
      assert.equal(now.packed?.contactPhone, "512-555-0177");
    });

    await t.test("a job moved to Deleted shuts both links and their routes", async () => {
      // What the Projects list's Delete writes: the stamp alone, no close.
      await asTenant(() =>
        prisma.project.update({
          where: { id: project.id },
          data: { deletedAt: new Date() },
        }),
      );
      const before = await recorded();
      await assertShut("deleted");
      assert.deepEqual(await recorded(), before);
    });
  } finally {
    await deleteTenant(tenant.id);
    await prisma.$disconnect();
    await db.stop();
  }
});
