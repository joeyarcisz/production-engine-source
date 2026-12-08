/**
 * Every workspace gets its own guided example, and the onboarding hub can
 * actually reach it.
 *
 * THE DEFECT THIS PINS
 * `Project.id` is a GLOBAL primary key and the guided example was created with
 * one hardcoded id, `pe-example-project-walkthrough`. Exactly one tenant in the
 * whole database could hold it. lib/onboarding.ts looked the example up BY that
 * id and degraded to `exampleProjectId: null`, so nothing crashed and every
 * self-serve workspace quietly got an onboarding hub with no worked example:
 * the customers with the least context getting the least help, with no error
 * anywhere to show it.
 *
 * These run against a real database through the real signup path, because the
 * bug was invisible to unit tests: the collision only exists once a SECOND
 * tenant is seeded, and the degradation was a null, not a throw.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

function signupFor(company: string, email: string) {
  return {
    email,
    companyName: company,
    fullName: "Dana Reyes",
    password: "a-long-enough-password",
    homeMarket: "Dallas",
    ianaTimezone: "America/New_York",
  };
}

test("every self-serve workspace gets its own guided example", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { createSignupRequest, consumeSignupRequest } = await import(
      "../../lib/signup/service"
    );
    const { getOnboardingSnapshot } = await import("../../lib/onboarding");
    const { getActiveProject } = await import("../../lib/project-utils");
    const {
      EXCLUDE_EXAMPLE_PROJECT_WHERE,
      isExampleProject,
      isSyntheticMoneyProject,
    } = await import("../../lib/example-project");

    async function signUp(company: string, email: string) {
      const request = await createSignupRequest(signupFor(company, email));
      assert.equal(request.status, "pending");
      if (request.status !== "pending") throw new Error("unreachable");
      const created = await consumeSignupRequest(request.rawToken);
      assert.equal(created.status, "created");
      if (created.status !== "created") throw new Error("unreachable");
      return created;
    }

    // TWO workspaces. One is not enough: the old code seeded the first tenant
    // fine and could never seed a second, which is precisely why the defect
    // shipped.
    const a = await signUp("Aurora Pictures", "owner@aurorapictures.co");
    const b = await signUp("Basalt Studio", "owner@basaltstudio.co");

    await t.test("both workspaces are seeded, with different project ids", async () => {
      assert.ok(
        a.exampleProjectId,
        "the first workspace must be seeded with a guided example",
      );
      assert.ok(
        b.exampleProjectId,
        "the SECOND workspace must be seeded too: this is the collision that " +
          "left every self-serve customer without a worked example",
      );
      assert.notEqual(
        a.exampleProjectId,
        b.exampleProjectId,
        "a global primary key cannot be shared; each tenant needs its own id",
      );

      const rows = await prismaUnsafe.project.findMany({
        where: { isExample: true },
        select: { id: true, tenantId: true, isExample: true, name: true },
        orderBy: { createdAt: "asc" },
      });
      assert.equal(rows.length, 2, "exactly one example project per workspace");
      assert.deepEqual(
        rows.map((row) => row.tenantId).sort(),
        [a.tenantId, b.tenantId].sort(),
      );
      for (const row of rows) {
        assert.equal(row.isExample, true, "the marker the money rules read");
        assert.ok(
          isExampleProject(row.id),
          `${row.id} must classify as an example by id as well as by column`,
        );
      }
    });

    await t.test("the fixture is populated, not an empty shell", async () => {
      // The onboarding step promises "a complete example project" and the
      // guide's copy describes the seeded crew, call sheet, budget and
      // invoice. A bare Project row would make every one of those claims false.
      // All four example jobs are checked, not just the guided one: each is a
      // full job (lib/example-jobs/), and an empty one teaches that its tabs
      // do nothing. Counts are floors, because the jobs grow.
      for (const workspace of [a, b]) {
        const projects = await withTenant({ tenantId: workspace.tenantId }, () =>
          prisma.project.findMany({
            where: { id: { startsWith: "pe-example-" } },
            select: { id: true, name: true },
          }),
        );
        assert.equal(projects.length, 4, `four example projects seeded for ${workspace.tenantId}`);
        assert.ok(projects.some((project) => project.id === workspace.exampleProjectId));
        for (const project of projects) {
          const projectId = project.id;
          const counts = await withTenant({ tenantId: workspace.tenantId }, async () => ({
            crew: await prisma.projectCrew.count({ where: { projectId } }),
            callSheets: await prisma.callSheet.count({ where: { projectId } }),
            shots: await prisma.shot.count({ where: { shotList: { projectId } } }),
            budgetLines: await prisma.budgetLineItem.count({ where: { budget: { projectId } } }),
            invoices: await prisma.clientInvoice.count({ where: { projectId } }),
            tasks: await prisma.task.count({ where: { board: { projectId } } }),
          }));
          assert.ok(counts.crew >= 3, `${project.name}: crew seeded`);
          assert.ok(counts.callSheets >= 1, `${project.name}: call sheet seeded`);
          assert.ok(counts.shots >= 3, `${project.name}: shots seeded`);
          assert.ok(counts.budgetLines >= 5, `${project.name}: budget seeded`);
          assert.ok(counts.invoices >= 1, `${project.name}: invoice seeded`);
          assert.ok(counts.tasks >= 4, `${project.name}: tasks seeded`);
        }
      }
    });

    await t.test("the onboarding hub offers each workspace its OWN example", async () => {
      for (const workspace of [a, b]) {
        const snapshot = await withTenant(
          { tenantId: workspace.tenantId, userId: workspace.userId, role: "OWNER" },
          () => getOnboardingSnapshot(),
        );
        const step = snapshot.steps.find((s) => s.id === "guided_example");
        assert.ok(
          step,
          "the guided-example step must be present: under the old id lookup " +
            "it was silently dropped for every workspace but one",
        );
        assert.equal(
          step.href,
          `/app/production/projects/${workspace.exampleProjectId}/guide`,
          "the step must link to THIS workspace's example, not another's",
        );
      }
    });

    await t.test("the fixture populates no stage of the map and no setup step", async () => {
      // Found by opening the page. The seeded example is one Project and five
      // Person rows, and the onboarding signals counted both, so a brand-new
      // workspace was told "Add the client contact: COMPLETE" and "Move
      // awarded work into production: COMPLETE" before its owner had typed
      // anything. Seeding the fixture into EVERY tenant is what would have
      // made that lie universal, so it is pinned here.
      //
      // The pipeline map widened the blast radius of that same defect. It reads
      // four more tables the seeder writes: a call sheet, a shoot day, a wrap
      // packet, and a paid client invoice. Unfiltered, a producer who had done
      // nothing would open Getting Started and see their own sequence already
      // populated from Brief to Money with somebody else's fictional job. So
      // every stage is asserted empty, not just the two that were wrong before.
      const snapshot = await withTenant(
        { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
        () => getOnboardingSnapshot(),
      );
      assert.equal(snapshot.counts.projects, 0, "no real projects yet");
      assert.equal(snapshot.counts.people, 0, "no real contacts yet");
      assert.equal(snapshot.counts.callSheets, 0, "the example's call sheet");
      assert.equal(snapshot.counts.shootDays, 0, "the example's shoot day");
      assert.equal(snapshot.counts.wrapPackets, 0, "the example's wrap packet");
      assert.equal(snapshot.counts.invoices, 0, "the example's paid invoice");

      for (const stage of snapshot.stages) {
        assert.equal(stage.count, 0, `stage ${stage.id} counts fixture rows`);
        assert.equal(stage.reached, false, `stage ${stage.id} reads as reached`);
      }
      assert.notEqual(
        snapshot.steps.find((step) => step.id === "contact")?.status,
        "complete",
      );

      // Control: a real project DOES move the map, so the filters above are
      // narrow rather than a blanket zero. Removed again in the finally so the
      // later subtests still see a workspace holding nothing but its example,
      // whatever this one does.
      const real = await withTenant(
        { tenantId: a.tenantId, writable: true },
        async () => {
          const client = await prisma.client.findFirstOrThrow({ select: { id: true } });
          return prisma.project.create({
            data: { tenantId: a.tenantId, clientId: client.id, name: "Acme Spot" },
            select: { id: true },
          });
        },
      );
      try {
        const after = await withTenant(
          { tenantId: a.tenantId, userId: a.userId, role: "OWNER" },
          () => getOnboardingSnapshot(),
        );
        assert.equal(after.counts.projects, 1, "a real project counts");
        const projectStage = after.stages.find((stage) => stage.id === "project");
        assert.equal(projectStage?.count, 1, "and it lands on the map");
        assert.equal(projectStage?.reached, true);
      } finally {
        await withTenant({ tenantId: a.tenantId, writable: true }, () =>
          prisma.project.delete({ where: { id: real.id } }),
        );
      }
    });

    await t.test("that link actually resolves, the way the route resolves it", async () => {
      // app/app/production/projects/[id]/guide/page.tsx does exactly this:
      // isExampleProject(id) or 404, then getActiveProject(id) or 404.
      for (const workspace of [a, b]) {
        const id = workspace.exampleProjectId!;
        assert.ok(isExampleProject(id), "the route's first gate");
        const project = await withTenant({ tenantId: workspace.tenantId }, () =>
          getActiveProject(id, { where: { id }, select: { id: true, name: true } }),
        );
        assert.ok(project, "the route's second gate: the project must be visible");
        assert.equal(project.id, id);
      }
    });

    await t.test("one workspace cannot reach the other's example", async () => {
      const stolen = await withTenant({ tenantId: a.tenantId }, () =>
        getActiveProject(b.exampleProjectId!, {
          where: { id: b.exampleProjectId! },
          select: { id: true },
        }),
      );
      assert.equal(stolen, null, "B's example id must be unreachable from A");

      const own = await withTenant({ tenantId: a.tenantId }, () =>
        prisma.project.findMany({ select: { id: true } }),
      );
      // Four, not one: the Northstar walkthrough plus the three example
      // projects lib/example-calendar-seed.ts seeds alongside it (two with
      // Calendar holds, see tests/platform/example-calendar-holds.test.ts,
      // and the closed Mesquite & Main job). The control this
      // pins is unchanged: every project A can see is one of ITS OWN
      // seeded examples, never B's.
      assert.equal(own.length, 4, "control: A sees its own four example projects");
      assert.ok(
        own.every((p) => isExampleProject(p.id)),
        "every project A can see must be one of its own seeded examples",
      );
      assert.ok(
        !own.some((p) => p.id === b.exampleProjectId),
        "control: A must not see B's example project",
      );
    });

    await t.test("a per-tenant example is still excluded from money", async () => {
      // The whole point of Project.isExample: the fixture carries a $162,000
      // contracted base and an $81,000 paid invoice. Making it per-tenant must
      // not put that money into anybody's real reporting.
      for (const workspace of [a, b]) {
        const real = await withTenant({ tenantId: workspace.tenantId }, () =>
          prisma.project.findMany({
            where: EXCLUDE_EXAMPLE_PROJECT_WHERE,
            select: { id: true },
          }),
        );
        assert.deepEqual(real, [], "the example is not sold work");
        assert.ok(
          isSyntheticMoneyProject({ id: workspace.exampleProjectId!, isExample: true }),
        );
        // And by id alone, for the call sites that selected only { id }.
        assert.ok(isSyntheticMoneyProject({ id: workspace.exampleProjectId! }));
      }
    });

    await t.test("re-seeding repairs rather than duplicates", async () => {
      const { seedExampleProjectForTenant } = await import(
        "../../lib/example-project-seed"
      );
      const again = await seedExampleProjectForTenant(a.tenantId);
      assert.equal(
        again,
        a.exampleProjectId,
        "the repair command is idempotent: same deterministic id",
      );
      assert.equal(
        await prismaUnsafe.project.count({ where: { tenantId: a.tenantId } }),
        // The Northstar walkthrough project, plus the three example projects
        // lib/example-calendar-seed.ts seeds alongside it (see
        // tests/platform/example-calendar-holds.test.ts). Still exactly
        // four: re-running the seeder must not create a second copy of any
        // of them.
        4,
        "re-running the seeder must not create a second example",
      );
    });
  } finally {
    await db.stop();
  }
});
