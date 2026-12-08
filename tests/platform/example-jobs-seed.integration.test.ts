/**
 * The four example jobs, end to end, on a real schema.
 *
 * tests/platform/example-job-completeness.test.ts proves each job spec names
 * a row for every model without touching a database. This proves the rows
 * actually land: a signup writes all four jobs with every foreign key,
 * unique column and enum accepted, a reseed writes nothing new, and removal
 * takes every example row back out, in one transaction, without a
 * foreign-key refusal.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import type { PostTileWheres } from "../../lib/post-tiles";

test("the four example jobs seed, reseed and remove cleanly", async (t) => {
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
    const { createSignupRequest, consumeSignupRequest } = await import("../../lib/signup/service");
    const { EXAMPLE_ID_PREFIX, EXAMPLE_CLIENT_LOGOS, EXAMPLE_PROJECT_KEY, exampleRecordId } = await import(
      "../../lib/example-project"
    );
    const { seedExampleProjectForTenant } = await import("../../lib/example-project-seed");
    const { EXAMPLE_JOB_SPECS, exampleJobContext } = await import("../../lib/example-job-seed");
    const { EXAMPLE_JOB_MODEL_ORDER } = await import("../../lib/example-jobs/types");
    const { workspaceExamples } = await import("../../lib/example-jobs/workspace");
    const { EXAMPLE_TEARDOWN_ORDER, removeExampleProject } = await import("../../lib/example-project-removal");
    const { reconcileBriefProject, briefChangedSincePromotion } = await import(
      "../../lib/project-engine/promote-handoff"
    );

    const request = await createSignupRequest({
      email: "owner@cedarlinefilms.co",
      companyName: "Cedarline Films",
      fullName: "Dana Reyes",
      password: "a-long-enough-password",
      homeMarket: "Dallas",
      ianaTimezone: "America/Chicago",
    });
    if (request.status !== "pending") throw new Error("signup request was not created");
    const startedAt = Date.now();
    const created = await consumeSignupRequest(request.rawToken);
    if (created.status !== "created") throw new Error("workspace was not created");
    t.diagnostic(`signup with all four example jobs took ${Date.now() - startedAt} ms`);
    const tenantId = created.tenantId;
    assert.ok(created.exampleProjectId, "signup must seed the guided example");

    const exampleId = (key: string) => exampleRecordId(tenantId, key);
    type Counter = { count: (args: unknown) => Promise<number> };
    const delegates = prisma as unknown as Record<string, Counter>;

    async function exampleRowCounts(): Promise<Record<string, number>> {
      return withTenant({ tenantId }, async () => {
        const counts: Record<string, number> = {};
        for (const model of EXAMPLE_TEARDOWN_ORDER) {
          const count = await delegates[model].count({ where: { id: { startsWith: EXAMPLE_ID_PREFIX } } });
          if (count > 0) counts[model] = count;
        }
        return counts;
      });
    }
    const total = (counts: Record<string, number>) => Object.values(counts).reduce((sum, n) => sum + n, 0);

    await t.test("every example project carries its client logo", async () => {
      const projects = await withTenant({ tenantId }, () =>
        prisma.project.findMany({
          where: { id: { startsWith: EXAMPLE_ID_PREFIX } },
          select: { id: true, clientLogoUrl: true },
        }),
      );
      const logoOf = (key: string) => projects.find((project) => project.id === exampleId(key))?.clientLogoUrl;
      assert.equal(logoOf(EXAMPLE_PROJECT_KEY), EXAMPLE_CLIENT_LOGOS.northstar);
      assert.equal(logoOf("project-harbor-pine"), EXAMPLE_CLIENT_LOGOS.harborPine);
      assert.equal(logoOf("project-ridgeline"), EXAMPLE_CLIENT_LOGOS.ridgeline);
      assert.equal(logoOf("project-mesquite-main"), EXAMPLE_CLIENT_LOGOS.mesquiteMain);
    });

    await t.test("every row every job names is in the database", async () => {
      await withTenant({ tenantId }, async () => {
        const membership = await prisma.membership.findFirst({
          where: { status: "ACTIVE" },
          orderBy: { createdAt: "asc" },
        });
        assert.ok(membership);
        const ctx = await exampleJobContext(exampleId, membership.clerkUserId, new Date());
        for (const { projectKey, spec } of [...EXAMPLE_JOB_SPECS, { projectKey: "workspace", spec: workspaceExamples }]) {
          const rows = spec(ctx);
          for (const model of EXAMPLE_JOB_MODEL_ORDER) {
            const ids = (rows[model] ?? []).map((row) => row.create.id);
            if (ids.length === 0) continue;
            const found = await delegates[model].count({ where: { id: { in: ids } } });
            assert.equal(found, ids.length, `${projectKey}: ${model} wrote ${found} of ${ids.length} rows`);
          }
        }
      });
    });

    // The Wrap screen shows "Never run" for billing readiness and the
    // workspace Actualization page lists nothing until these exist.
    await t.test("each job has its actuals rollup and a billing readiness verdict", async () => {
      await withTenant({ tenantId }, async () => {
        for (const { projectKey } of EXAMPLE_JOB_SPECS) {
          const projectId = exampleId(projectKey);
          const [summaries, verdicts] = await Promise.all([
            prisma.actualizationSummary.count({ where: { projectId, id: { startsWith: EXAMPLE_ID_PREFIX } } }),
            prisma.billingReadinessSnapshot.findMany({
              where: { projectId, id: { startsWith: EXAMPLE_ID_PREFIX } },
              select: { checksJson: true },
            }),
          ]);
          assert.equal(summaries, 1, `${projectKey} has no actualization summary`);
          assert.equal(verdicts.length, 1, `${projectKey} has no billing readiness verdict`);
          assert.ok(Array.isArray(verdicts[0].checksJson) && verdicts[0].checksJson.length > 0, `${projectKey} verdict has no checks`);
        }
      });
    });

    // Still Needs Billing is approved value less invoiced value, on the Wrap
    // and money screens. Northstar once billed its final balance twice, a
    // client invoice and a funding milestone ledger row both `invoiced`, and
    // every new workspace's Wrap page read -$81,000.00.
    await t.test("no example job has billed more than its approved value", async () => {
      const { getProjectFinancials } = await import("../../lib/project-financials");
      await withTenant({ tenantId }, async () => {
        for (const { projectKey } of EXAMPLE_JOB_SPECS) {
          const f = await getProjectFinancials(exampleId(projectKey));
          assert.ok(
            f.remainingToBillCents >= 0,
            `${projectKey} reads Still Needs Billing ${f.remainingToBillCents} cents: approved ${f.approvedRevenueCents}, invoiced ${f.invoicedRevenueCents}`,
          );
          assert.ok(
            f.receivedRevenueCents <= f.invoicedRevenueCents,
            `${projectKey} has received more than it invoiced`,
          );
        }
      });
    });

    // The Bids page flags "Brief and estimate have different names" when a
    // brief and its estimate disagree. It once set the brief's client company
    // against the estimate's contact person, so every example brief was
    // flagged on a new workspace's first visit. This reads the briefs the way
    // app/app/project-engine/page.tsx does.
    await t.test("no example brief is flagged for a name mismatch", async () => {
      const { deriveDealLifecycle } = await import("../../lib/project-engine/lifecycle");
      await withTenant({ tenantId }, async () => {
        const briefs = await prisma.brief.findMany({
          where: { id: { startsWith: EXAMPLE_ID_PREFIX } },
          select: {
            id: true,
            status: true,
            clientName: true,
            projectId: true,
            contact: { select: { name: true } },
            scopeSnapshots: { where: { supersededById: null }, select: { id: true }, take: 1 },
            project: { select: { id: true, name: true, phase: true, status: true, deletedAt: true } },
            bidScenarios: {
              select: {
                label: true,
                totalCents: true,
                estimate: {
                  select: {
                    estimateNumber: true,
                    status: true,
                    validUntil: true,
                    totalCents: true,
                    client: { select: { name: true } },
                    contact: { select: { name: true } },
                  },
                },
              },
            },
          },
        });
        assert.ok(briefs.length > 0, "the example jobs wrote no briefs");
        const now = new Date();
        for (const brief of briefs) {
          const derived = deriveDealLifecycle(
            {
              status: brief.status,
              projectId: brief.projectId,
              clientName: brief.clientName,
              contactName: brief.contact?.name ?? null,
              hasScopeSnapshot: brief.scopeSnapshots.length > 0,
              project: brief.project
                ? {
                    id: brief.project.id,
                    title: brief.project.name,
                    phase: brief.project.phase ?? "",
                    status: brief.project.status,
                    deletedAt: brief.project.deletedAt,
                  }
                : null,
              scenarios: brief.bidScenarios.map((s) => ({
                label: s.label,
                totalCents: s.totalCents,
                estimate: s.estimate
                  ? {
                      estimateNumber: s.estimate.estimateNumber ?? "",
                      status: s.estimate.status,
                      validUntil: s.estimate.validUntil,
                      totalCents: s.estimate.totalCents,
                      clientName: s.estimate.client?.name ?? null,
                      contactName: s.estimate.contact?.name ?? null,
                    }
                  : null,
              })),
            },
            now,
          );
          const codes = derived.flags.map((flag) => flag.code);
          assert.ok(!codes.includes("name-drift"), `${brief.id} is flagged for a name mismatch`);
        }
      });
    });

    // The closed job was delivered, billed, paid and closed out, so its own
    // Wrap page must show every readiness check passed. A finished job that
    // fails its checks teaches a new producer that the checks are noise.
    await t.test("the closed job passes every billing readiness check", async () => {
      const [snapshot, project] = await withTenant({ tenantId }, () =>
        Promise.all([
          prisma.billingReadinessSnapshot.findFirst({
            where: { projectId: exampleId("project-mesquite-main"), id: { startsWith: EXAMPLE_ID_PREFIX } },
            select: { ready: true, checksJson: true, runAt: true },
          }),
          prisma.project.findFirst({
            where: { id: exampleId("project-mesquite-main") },
            select: { phase: true, status: true, closedAt: true, deletedAt: true },
          }),
        ]),
      );
      assert.ok(snapshot, "the closed job has no readiness verdict");
      const failing = (snapshot.checksJson as Array<{ name?: string; passed?: boolean; details?: string }>)
        .filter((check) => check.passed === false)
        .map((check) => `${check.name}: ${check.details}`);
      assert.deepEqual(failing, [], "every check passes on the closed job");
      assert.equal(snapshot.ready, true);
      // Closed the way Close project leaves a job, and nothing dated after it.
      assert.equal(project?.phase, "closed");
      assert.equal(project?.status, "closed");
      assert.ok(project?.closedAt && project.deletedAt);
      assert.equal(project.closedAt.getTime(), project.deletedAt.getTime());
      assert.ok(snapshot.runAt.getTime() <= project.closedAt.getTime(), "the verdict is not dated after the close");
    });

    await t.test("the working budgets are linked for milestone billing", async () => {
      const budgets = await withTenant({ tenantId }, () =>
        prisma.projectBudget.findMany({
          where: { id: { startsWith: EXAMPLE_ID_PREFIX } },
          select: { projectId: true, acceptedEstimateId: true, baselineLockedAt: true },
        }),
      );
      assert.equal(budgets.length, 4);
      for (const budget of budgets) {
        assert.ok(budget.acceptedEstimateId, `${budget.projectId} has no accepted estimate`);
        assert.ok(budget.baselineLockedAt, `${budget.projectId} has no locked baseline`);
      }
    });

    // The Production Book compares every project with its originating brief
    // and paints a red banner for each field that disagrees, plus an amber
    // badge when the brief changed after promotion. On an example either one
    // reads as broken data, so each job's brief must agree with its project
    // exactly the way app/app/production/projects/[id]/book/page.tsx asks.
    async function assertBriefsAgree(label: string) {
      await withTenant({ tenantId }, async () => {
        const projects = await prisma.project.findMany({
          where: { id: { startsWith: EXAMPLE_ID_PREFIX } },
          select: {
            name: true,
            clientName: true,
            startDate: true,
            endDate: true,
            budgetLowCents: true,
            budgetHighCents: true,
            createdAt: true,
            briefs: {
              orderBy: { createdAt: "desc" },
              select: {
                title: true,
                clientName: true,
                targetStartDate: true,
                targetEndDate: true,
                budgetHintCents: true,
                updatedAt: true,
                scopeCorrectionAt: true,
                contact: { select: { company: true } },
              },
            },
          },
        });
        assert.equal(projects.length, 4);
        for (const project of projects) {
          const brief = project.briefs[0];
          assert.ok(brief, `${project.name} has no originating brief`);
          const flags = reconcileBriefProject(
            {
              title: brief.title,
              clientName: brief.clientName,
              contactCompany: brief.contact?.company ?? null,
              targetStartDate: brief.targetStartDate,
              targetEndDate: brief.targetEndDate,
              budgetHint: brief.budgetHintCents === null ? null : brief.budgetHintCents / 100,
            },
            {
              title: project.name,
              clientName: project.clientName,
              startDate: project.startDate,
              endDate: project.endDate,
              budgetLow: project.budgetLowCents === null ? null : project.budgetLowCents / 100,
              budgetHigh: project.budgetHighCents === null ? null : project.budgetHighCents / 100,
            },
          );
          assert.deepEqual(flags, [], `${label}: ${project.name} disagrees with its brief`);
          assert.equal(
            briefChangedSincePromotion(brief.updatedAt, brief.scopeCorrectionAt, project.createdAt),
            false,
            `${label}: ${project.name}'s brief reads as changed since promotion`,
          );
        }
      });
    }

    await t.test("every example brief agrees with its project", async () => {
      await assertBriefsAgree("after signup");
    });

    // Portal codes and link tokens are unique across every workspace, so
    // each is drawn fresh; a reseed must leave the ones already handed out.
    async function publicLinks() {
      const examples = { id: { startsWith: EXAMPLE_ID_PREFIX } };
      return withTenant({ tenantId }, async () => ({
        codes: await prisma.clientAccessCode.findMany({ where: examples, select: { id: true, code: true }, orderBy: { id: "asc" } }),
        estimates: await prisma.estimate.findMany({
          where: examples,
          select: { id: true, viewToken: true, shareToken: true },
          orderBy: { id: "asc" },
        }),
        briefs: await prisma.brief.findMany({
          where: { ...examples, shareToken: { not: null } },
          select: { id: true, shareToken: true },
          orderBy: { id: "asc" },
        }),
      }));
    }

    await t.test("Live links shows a live link of every kind", async () => {
      const links = await publicLinks();
      // Three, not four: the closed job's links were shut when it wrapped,
      // which is what a producer should do with a finished job.
      assert.equal(links.estimates.filter((e) => e.viewToken).length, 3, "each open example estimate has a client link");
      assert.ok(links.estimates.some((e) => e.shareToken), "a team estimate review link");
      assert.ok(links.briefs.length > 0, "a brief share link");
    });

    await t.test("a reseed adds nothing", async () => {
      const before = await exampleRowCounts();
      const links = await publicLinks();
      await seedExampleProjectForTenant(tenantId);
      assert.deepEqual(await exampleRowCounts(), before);
      assert.deepEqual(await publicLinks(), links, "a reseed rewrote a portal code or a live link");
      await assertBriefsAgree("after a reseed");
    });

    await t.test("a reseed after a producer edits a window keeps one alert per lookahead", async () => {
      const windowId = exampleId("ns-rights-window-hero");
      const alerts = () =>
        withTenant({ tenantId }, () =>
          prisma.expirationEvent.findMany({
            where: { rightsWindowId: windowId },
            orderBy: { daysBefore: "desc" },
          }),
        );
      assert.deepEqual((await alerts()).map((a) => a.daysBefore), [60, 30, 7]);

      // The state PATCH /api/traffic/rights-windows/[id] leaves after an end
      // date edit: an acknowledged alert is history and stays, and the
      // untouched ones are deleted and recreated under fresh ids.
      const acknowledgedAt = new Date("2026-09-20T15:00:00.000Z");
      await withTenant({ tenantId }, async () => {
        await prisma.expirationEvent.update({
          where: { id: exampleId("ns-rights-window-hero-lookahead-60") },
          data: { firedAt: acknowledgedAt, acknowledgedAt },
        });
        await prisma.expirationEvent.deleteMany({
          where: { rightsWindowId: windowId, firedAt: null, acknowledgedAt: null },
        });
        await prisma.expirationEvent.createMany({
          data: [30, 7].map((daysBefore) => ({ tenantId, rightsWindowId: windowId, daysBefore })),
        });
      });

      await seedExampleProjectForTenant(tenantId);

      const after = await alerts();
      assert.deepEqual(after.map((a) => a.daysBefore), [60, 30, 7], "a reseed doubled an alert");
      assert.deepEqual(after[0].acknowledgedAt, acknowledgedAt, "a reseed cleared an acknowledgment");
      assert.deepEqual(after[0].firedAt, acknowledgedAt, "a reseed cleared a fired stamp");
      assert.ok(
        after.slice(1).every((a) => !a.id.startsWith(EXAMPLE_ID_PREFIX)),
        "the reseed should leave the producer's rebuilt alerts in place",
      );
    });

    // The Post page's four tiles leave the example rows out of their numbers
    // and show how many they left out underneath. That only reads true if the
    // real and example filters split each tile's rows exactly: nothing counted
    // twice, nothing dropped by both. A fresh signup holds only example jobs,
    // so the example side must carry the versions and the deliveries the jobs
    // seed two days back, which is what the tiles read as 0 with no note.
    await t.test("the Post tiles split every row between real and example", async () => {
      const { postTileWheres } = await import("../../lib/post-tiles");
      const { OPEN_OR_CLOSED_PROJECT_WHERE } = await import("../../lib/project-phase");
      const now = new Date();
      const real = postTileWheres("real", now);
      const example = postTileWheres("example", now);
      // The same windows and job rules with no example filter at all.
      const all: PostTileWheres = {
        versions: { project: { deletedAt: null } },
        openQCPasses: { result: "pending", versionVariant: { project: { deletedAt: null } } },
        rightsExpiringSoon: {
          project: OPEN_OR_CLOSED_PROJECT_WHERE,
          endsAt: real.rightsExpiringSoon.endsAt,
        },
        deliveriesLast7d: {
          deliveredAt: real.deliveriesLast7d.deliveredAt,
          trafficPackage: { versionVariant: { project: { deletedAt: null } } },
        },
      };
      const counts = await withTenant({ tenantId }, async () => {
        const tally = async (w: PostTileWheres) => ({
          versions: await prisma.versionVariant.count({ where: w.versions }),
          openQCPasses: await prisma.qCPass.count({ where: w.openQCPasses }),
          rightsExpiringSoon: await prisma.rightsWindow.count({ where: w.rightsExpiringSoon }),
          deliveriesLast7d: await prisma.deliveryReceipt.count({ where: w.deliveriesLast7d }),
        });
        return { real: await tally(real), example: await tally(example), all: await tally(all) };
      });
      for (const tile of ["versions", "openQCPasses", "rightsExpiringSoon", "deliveriesLast7d"] as const) {
        assert.equal(
          counts.real[tile] + counts.example[tile],
          counts.all[tile],
          `${tile}: real ${counts.real[tile]} + example ${counts.example[tile]} should equal every row, ${counts.all[tile]}`,
        );
      }
      assert.ok(counts.example.versions > 0, "the example jobs should give the Total versions tile a note");
      assert.ok(
        counts.example.deliveriesLast7d > 0,
        "the example deliveries seeded two days back should give the Deliveries last 7d tile a note",
      );
      t.diagnostic(`Post tiles in a fresh workspace: ${JSON.stringify(counts)}`);
    });

    // The same split for the three vendor pages' header numbers, read through
    // the readers the pages themselves call. Every count and every cent has to
    // land on exactly one side, and a fresh signup's example jobs have to put
    // something under the numbers that used to read 0 above their lists.
    await t.test("the vendor page tiles split every row between real and example", async () => {
      const { readPoTiles, readCommitmentTiles, readInvoiceTiles } = await import("../../lib/vendor-tiles");
      const { EXCLUDE_EXAMPLE_PROJECT_WHERE, ONLY_EXAMPLE_PROJECT_WHERE } = await import(
        "../../lib/example-project"
      );
      const sides = { real: EXCLUDE_EXAMPLE_PROJECT_WHERE, example: ONLY_EXAMPLE_PROJECT_WHERE, all: {} };
      const read = async (where: (typeof sides)[keyof typeof sides]) => ({
        po: await readPoTiles(where),
        commitments: await readCommitmentTiles(where),
        invoices: await readInvoiceTiles(where),
        // Crew pay's two counted claims, with the same filters the page uses.
        ready: await prisma.payrollCloseout.count({ where: { state: "timecards_final", project: where } }),
        issued: await prisma.payrollCloseout.count({ where: { state: "payroll_issued", project: where } }),
      });
      const counts = await withTenant({ tenantId }, async () => ({
        real: await read(sides.real),
        example: await read(sides.example),
        all: await read(sides.all),
      }));
      type Tally = Awaited<ReturnType<typeof read>>;
      const flat = (tally: Tally): Record<string, number> => ({
        ...Object.fromEntries(Object.entries(tally.po).map(([k, v]) => [`po.${k}`, v])),
        ...Object.fromEntries(Object.entries(tally.commitments).map(([k, v]) => [`commitments.${k}`, v])),
        ...Object.fromEntries(Object.entries(tally.invoices).map(([k, v]) => [`invoices.${k}`, v])),
        ready: tally.ready,
        issued: tally.issued,
      });
      const real = flat(counts.real);
      const example = flat(counts.example);
      const all = flat(counts.all);
      for (const key of Object.keys(all)) {
        assert.equal(
          real[key] + example[key],
          all[key],
          `${key}: real ${real[key]} + example ${example[key]} should equal every row, ${all[key]}`,
        );
        assert.equal(real[key], 0, `${key}: a fresh signup has no jobs of its own, so its own count is 0`);
      }
      for (const key of ["po.open", "po.authorizedCents", "commitments.live", "commitments.committedCents", "invoices.unpaid", "invoices.owedCents", "ready"]) {
        assert.ok(example[key] > 0, `${key}: the example jobs should give this number a note`);
      }
      t.diagnostic(`Vendor and crew pay tiles in a fresh workspace: ${JSON.stringify(example)}`);
    });

    await t.test("removal takes every example row back out", async () => {
      const before = await exampleRowCounts();
      const result = await removeExampleProject(tenantId);
      assert.deepEqual(await exampleRowCounts(), {}, "example rows survived removal");
      assert.equal(result.deletedRecords, total(before));
    });
  } finally {
    await db.stop();
  }
});
