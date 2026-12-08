/**
 * The page named Deliverables must show the deliverables a workspace has.
 *
 * THE DEFECT THIS PINS
 * PE carries two unrelated deliverable tables. `Deliverable` hangs off a
 * Project: the cuts and masters a client is owed, with review rounds, and the
 * rows the client portal reviews. `InfluencerDeliverable` hangs off a
 * ProjectCast: the social posts a creator is contracted to publish.
 *
 * app/app/production/deliverables read the second one only. Every self-serve
 * workspace is seeded with an example project carrying two rows of the FIRST
 * kind and no cast at all, so the surface named Deliverables answered
 * "No deliverables found." on day one, for every new customer, while the
 * project it was seeded with had two. Nothing threw and nothing logged.
 *
 * The second half of the same defect: DeliverablesClient's load body read
 * `// Silently fail: table stays empty`, so a 500 rendered the exact sentence
 * a genuinely empty workspace rendered. "You have none" and "I could not find
 * out" were the same pixels.
 *
 * The example jobs have since grown to seed both kinds, so the database half
 * below reads the expected rows from the seed rather than pinning "two".
 *
 * WHAT IS PROVEN HERE
 *  1. Against a real database, through the real signup path and the real
 *     example seeder, the query the route runs returns the seeded project's
 *     deliverables, and returns them per tenant.
 *  2. The page component, given exactly what that query returns (JSON round
 *     tripped, the way the network delivers it), renders those titles.
 *  3. Failed, empty and loaded are three different renders.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { startDatabase } from "./helpers/ephemeral-db";
import { DeliverablesWorkspaceView } from "../../app/app/production/deliverables/DeliverablesClient";

const ROOT = process.cwd();
const CLIENT = "app/app/production/deliverables/DeliverablesClient.tsx";
const ROUTE = "app/api/production/deliverables/all/route.ts";
const LEGACY_ROUTE = "app/api/production/deliverables/route.ts";

function read(relative: string): string {
  return readFileSync(join(ROOT, relative), "utf8");
}

/** Comments quote the code they describe; only real code counts. */
function code(relative: string): string {
  return read(relative)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

type ViewProps = Parameters<typeof DeliverablesWorkspaceView>[0];

const EMPTY_PROPS: ViewProps = {
  loading: false,
  loadError: null,
  projectDeliverables: [],
  creatorDeliverables: [],
  onRetry: () => {},
};

function render(props: Partial<ViewProps>): string {
  return renderToStaticMarkup(
    createElement(DeliverablesWorkspaceView, { ...EMPTY_PROPS, ...props }),
  );
}

// ─────────────────────────────────────────────────────────────
// 1. The real seed, the real query, a real database
// ─────────────────────────────────────────────────────────────

test("a seeded example project's deliverables reach the Deliverables surface", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { createSignupRequest, consumeSignupRequest } = await import(
      "../../lib/signup/service"
    );
    const { loadDeliverablesWorkspace } = await import(
      "../../app/api/production/deliverables/all/query"
    );

    async function signUp(companyName: string, email: string) {
      const request = await createSignupRequest({
        email,
        companyName,
        fullName: "Dana Reyes",
        password: "a-long-enough-password",
        homeMarket: "Dallas",
        ianaTimezone: "America/New_York",
      });
      assert.equal(request.status, "pending");
      if (request.status !== "pending") throw new Error("unreachable");
      const created = await consumeSignupRequest(request.rawToken);
      assert.equal(created.status, "created");
      if (created.status !== "created") throw new Error("unreachable");
      return created;
    }

    const workspace = await signUp("Aurora Pictures", "owner@aurorapictures.co");
    assert.ok(workspace.exampleProjectId, "the workspace must be seeded with a guided example");

    const loaded = await withTenant({ tenantId: workspace.tenantId }, () =>
      loadDeliverablesWorkspace(),
    );

    // The example jobs now seed both kinds: project deliverables on every
    // example project and creator deliverables on their cast. The expected
    // rows are read from the database, so the seed can grow without this
    // test pinning a count; what it pins is that the surface shows them all.
    // Project rows on the closed example job are left out on purpose: the
    // loader keeps a soft-deleted project's deliverables out of this
    // cross-project roll-up, and Close project stamps deletedAt.
    const seeded = await withTenant({ tenantId: workspace.tenantId }, async () => ({
      projectRows: await prisma.deliverable.findMany({
        where: { project: { deletedAt: null } },
        select: { id: true, title: true, projectId: true },
      }),
      creatorCount: await prisma.influencerDeliverable.count(),
    }));

    await t.test("the seeded projects' own deliverables come back", () => {
      const titles = loaded.projectDeliverables.map((d) => d.title).sort();
      assert.deepEqual(
        titles,
        seeded.projectRows.map((d) => d.title).sort(),
        "the workspace must see every Deliverable row the example seed wrote",
      );
      assert.ok(titles.includes("Northstar Hero Film"), "the guided example's hero film is among them");
      const projectOf = new Map(seeded.projectRows.map((d) => [d.id, d.projectId]));
      for (const row of loaded.projectDeliverables) {
        assert.equal(row.project.id, projectOf.get(row.id), "each row names the project that owns it");
        assert.ok(row.project.title.length > 0, "the project name is exposed as title");
      }
    });

    await t.test("both kinds are seeded and both reach the surface", () => {
      // The defect was a page reading one table while the rows sat in the
      // other. With both tables filled, the surface must return both.
      assert.ok(seeded.projectRows.length > 0, "the seed writes project deliverables");
      assert.ok(seeded.creatorCount > 0, "the seed writes creator deliverables");
      assert.equal(loaded.projectDeliverables.length, seeded.projectRows.length);
      assert.equal(loaded.creatorDeliverables.length, seeded.creatorCount);
    });

    await t.test("a second workspace sees only its own", async () => {
      const other = await signUp("Basalt Studio", "owner@basaltstudio.co");
      const otherLoaded = await withTenant({ tenantId: other.tenantId }, () =>
        loadDeliverablesWorkspace(),
      );
      assert.equal(otherLoaded.projectDeliverables.length, loaded.projectDeliverables.length);
      assert.equal(otherLoaded.creatorDeliverables.length, loaded.creatorDeliverables.length);
      const ids = new Set([
        ...loaded.projectDeliverables.map((d) => d.id),
        ...loaded.creatorDeliverables.map((d) => d.id),
      ]);
      for (const row of [...otherLoaded.projectDeliverables, ...otherLoaded.creatorDeliverables]) {
        assert.equal(ids.has(row.id), false, "no row crosses the tenant boundary");
      }
    });

    await t.test("the page renders those exact rows", () => {
      // JSON round trip: Dates become strings on the wire, which is what the
      // component's props actually are.
      const wire = JSON.parse(JSON.stringify(loaded));
      const html = render(wire);
      assert.match(html, /Northstar Hero Film/);
      assert.match(html, /Three Vertical Cutdowns/);
      assert.doesNotMatch(
        html,
        /No project deliverables/,
        "a workspace with deliverables must not be told it has none",
      );
    });
  } finally {
    await db.stop();
  }
});

// ─────────────────────────────────────────────────────────────
// 2. Failed, empty and loaded are three different renders
// ─────────────────────────────────────────────────────────────

test("a failed load does not render as an empty workspace", () => {
  const failed = render({ loadError: "The server answered 500." });
  assert.match(failed, /Deliverables did not load/);
  assert.match(failed, /Try again/);
  assert.match(failed, /The server answered 500\./, "the reason reaches the producer");
  assert.doesNotMatch(
    failed,
    /No project deliverables/,
    "the empty-state sentence must be unreachable while the load has failed",
  );
  assert.doesNotMatch(failed, /No creator deliverables/);

  const empty = render({});
  assert.match(empty, /No project deliverables/);
  assert.match(empty, /No creator deliverables/);
  assert.doesNotMatch(empty, /Deliverables did not load/);
  assert.doesNotMatch(empty, /Try again/);
});

test("each empty state names the tab its rows come from", () => {
  const empty = render({});
  assert.match(empty, /Media tab/, "project deliverables are edited on the Media tab");
  assert.match(empty, /Cast tab/, "creator deliverables are edited on the Cast tab");
});

test("both kinds are labelled, so neither is mistaken for the other", () => {
  const html = render({});
  assert.match(html, /Project Deliverables/);
  assert.match(html, /Creator Deliverables/);
});

// ─────────────────────────────────────────────────────────────
// 3. Wiring the render cannot see
// ─────────────────────────────────────────────────────────────

test("the page reads the two-model route, and nothing swallows the failure", () => {
  const source = code(CLIENT);
  assert.match(source, /fetch\("\/api\/production\/deliverables\/all"\)/);
  assert.match(source, /setLoadError/, "a failed load is recorded, not discarded");
  assert.doesNotMatch(
    read(CLIENT),
    /Silently fail/,
    "the comment that documented the swallowed error must be gone with it",
  );
  assert.doesNotMatch(
    source,
    /catch\s*\{\s*\}/,
    "an empty catch is the same defect written differently",
  );
});

test("the new route sits on the same tenant and auth seams as the rest", () => {
  const source = code(ROUTE);
  assert.match(source, /export const GET = withTenantRoute\(GET_inner\)/);
  assert.match(source, /await authorizeRequest\(\)/);
  assert.doesNotMatch(source, /findUnique/, "scoped lookups use findFirst/findMany");
  assert.match(
    source,
    /loadDeliverablesWorkspace/,
    "the route calls the shared query, so the test above exercises production's own read",
  );
  assert.doesNotMatch(
    source,
    /prisma\./,
    "the query lives in one module; a second copy here could drift from the tested one",
  );
});

test("the legacy creator route keeps its array contract for CastTab", () => {
  const legacy = code(LEGACY_ROUTE);
  assert.match(
    legacy,
    /prisma\.influencerDeliverable\.findMany/,
    "the creator list route is still creator-only",
  );
  const castTab = read("app/app/production/projects/[id]/tabs/CastTab.tsx");
  assert.match(
    castTab,
    /\/api\/production\/deliverables\?projectId=/,
    "CastTab is the live caller whose bare-array shape must not change",
  );
});
