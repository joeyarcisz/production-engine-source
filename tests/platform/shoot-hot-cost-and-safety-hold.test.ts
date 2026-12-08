/**
 * The two shoot-day dead ends a producer could enter and not get out of.
 *
 * Defect A: a safety-critical set issue opened an ApprovalHold and nothing in
 * the codebase ever wrote ApprovalHold.resolvedAt. SetIssueForm told the
 * producer a hold had to be cleared before related approvals proceed; no
 * surface could clear it, and the "Safety holds" tile counted it forever.
 *
 * Defect B: PATCH /api/shoot/hot-costs/[id] could flip `approved` and had zero
 * callers, so every hot cost read "Pending" for the life of the project.
 *
 * Both are the same defect class as the DPR lifecycle (#156): a complete,
 * correct API with no UI caller. So this file proves three things, in order of
 * how much they can lie: the pure transition table, the real database
 * behaviour of the write, and the existence of a control that issues it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startDatabase } from "./helpers/ephemeral-db";

/** A file that does not exist yet IS the defect, so a missing file fails on
 *  its own assertion instead of one ENOENT taking down the whole suite. */
const read = (relative: string) => {
  try {
    return readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8");
  } catch {
    return "";
  }
};

const DPR_DETAIL_PAGE =
  "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx";
const HOT_COSTS_PAGE = "app/app/production/projects/[id]/shoot/hot-costs/page.tsx";
const ISSUES_PAGE = "app/app/production/projects/[id]/shoot/issues/page.tsx";
const APPROVE_BUTTON = "components/admin/shoot/HotCostApproveButton.tsx";
const RESOLVE_BUTTON = "components/admin/shoot/SetIssueResolveButton.tsx";

// ── The transition table, pure ────────────────────────────────────────────

test("resolving an issue clears its hold and reopening the issue reopens it", async () => {
  const { planApprovalHoldSync } = await import("../../lib/shoot-approvals");
  const at = new Date("2026-07-31T03:35:35.605Z");

  // The dead end itself: an open hold plus a resolve has to produce a write.
  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "safety_critical",
      existingHoldId: "hold-1",
      resolvedAt: at,
    }),
    { kind: "update", holdId: "hold-1", resolvedAt: at },
  );

  // Symmetric: reopening the issue reopens the hold.
  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "safety_critical",
      existingHoldId: "hold-1",
      resolvedAt: null,
    }),
    { kind: "update", holdId: "hold-1", resolvedAt: null },
  );
});

test("an edit that does not touch resolvedAt leaves the hold alone", async () => {
  const { planApprovalHoldSync } = await import("../../lib/shoot-approvals");
  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "safety_critical",
      existingHoldId: "hold-1",
    }),
    { kind: "none" },
  );
  // And an issue with no hold has nothing to sync.
  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "warning",
      existingHoldId: null,
      resolvedAt: new Date(),
    }),
    { kind: "none" },
  );
});

test("elevating to safety_critical still opens a hold, cleared only if the same call resolves", async () => {
  const { planApprovalHoldSync } = await import("../../lib/shoot-approvals");
  const at = new Date("2026-07-31T03:35:35.605Z");

  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "warning",
      existingHoldId: null,
      nextSeverity: "safety_critical",
    }),
    { kind: "create", resolvedAt: null },
  );

  // Elevate and resolve in one PATCH: the hold is born already cleared rather
  // than opening a hold the same request just said was handled.
  assert.deepEqual(
    planApprovalHoldSync({
      existingSeverity: "warning",
      existingHoldId: null,
      nextSeverity: "safety_critical",
      resolvedAt: at,
    }),
    { kind: "create", resolvedAt: at },
  );

  // Already safety_critical with a hold: no second hold.
  assert.notEqual(
    planApprovalHoldSync({
      existingSeverity: "safety_critical",
      existingHoldId: "hold-1",
      nextSeverity: "safety_critical",
    }).kind,
    "create",
  );
});

// ── The write, against a real database ────────────────────────────────────

test("hot cost approval and hold clearing against Postgres", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { flipHotCostApproval, HotCostApprovalConflictError } = await import(
      "../../lib/shoot-approvals"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "shoot-a", name: "Shoot A" },
    });
    const other = await prismaUnsafe.tenant.create({
      data: { slug: "shoot-b", name: "Shoot B" },
    });
    const user = await prismaUnsafe.authUser.create({
      data: { email: "producer@shoot.test", passwordHash: "scrypt$x$y" },
    });
    const second = await prismaUnsafe.authUser.create({
      data: { email: "upm@shoot.test", passwordHash: "scrypt$x$y" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Shoot Client" },
    });
    const project = await prismaUnsafe.project.create({
      data: {
        tenantId: tenant.id,
        name: "Day 1",
        status: "ACTIVE",
        clientId: client.id,
      },
    });

    const scope = <T>(fn: () => Promise<T>) =>
      withTenant({ tenantId: tenant.id, userId: user.id, role: "OWNER", writable: true }, fn);

    await t.test("the second approver gets a conflict, not a silent overwrite", async () => {
      const cost = await prismaUnsafe.hotCostEntry.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          category: "overtime",
          label: "Grip overtime",
          amountCents: 124_750,
          approved: false,
        },
      });

      await scope(async () => {
        await flipHotCostApproval(prisma, {
          id: cost.id,
          from: false,
          to: true,
          userId: user.id,
        });
        // The losing racer read the same `approved: false` and now finds the
        // row moved. It must not stamp itself over the real approver.
        await assert.rejects(
          flipHotCostApproval(prisma, {
            id: cost.id,
            from: false,
            to: true,
            userId: second.id,
          }),
          HotCostApprovalConflictError,
        );
      });

      const after = await prismaUnsafe.hotCostEntry.findUniqueOrThrow({
        where: { id: cost.id },
      });
      assert.equal(after.approved, true);
      assert.equal(after.approvedByUserId, user.id);
      assert.ok(after.approvedAt instanceof Date);
    });

    await t.test("a foreign tenant cannot approve a cost by guessing its id", async () => {
      const cost = await prismaUnsafe.hotCostEntry.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          category: "extra_gear",
          label: "Second unit lens",
          amountCents: 50_000,
          approved: false,
        },
      });

      await withTenant(
        { tenantId: other.id, userId: second.id, role: "OWNER", writable: true },
        async () => {
          // updateMany is tenant-filtered, so the foreign write touches zero
          // rows and surfaces as the same conflict rather than succeeding.
          await assert.rejects(
            flipHotCostApproval(prisma, {
              id: cost.id,
              from: false,
              to: true,
              userId: second.id,
            }),
            HotCostApprovalConflictError,
          );
        },
      );

      const after = await prismaUnsafe.hotCostEntry.findUniqueOrThrow({
        where: { id: cost.id },
      });
      assert.equal(after.approved, false);
      assert.equal(after.approvedByUserId, null);
    });

    await t.test("resolving the issue stamps the hold at the same instant", async () => {
      const hold = await prismaUnsafe.approvalHold.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          reason: "Rigging point over talent",
        },
      });
      const issue = await prismaUnsafe.setIssue.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          severity: "safety_critical",
          title: "Rigging point over talent",
          approvalHoldId: hold.id,
        },
      });

      const { planApprovalHoldSync } = await import("../../lib/shoot-approvals");
      const resolvedAt = new Date("2026-07-31T03:35:35.605Z");

      await scope(async () => {
        const plan = planApprovalHoldSync({
          existingSeverity: "safety_critical",
          existingHoldId: issue.approvalHoldId,
          resolvedAt,
        });
        assert.equal(plan.kind, "update");
        await prisma.$transaction(async (tx) => {
          await tx.approvalHold.updateMany({
            where: { id: hold.id },
            data: { resolvedAt },
          });
          await tx.setIssue.update({ where: { id: issue.id }, data: { resolvedAt } });
        });
      });

      const [freshHold, freshIssue] = await Promise.all([
        prismaUnsafe.approvalHold.findUniqueOrThrow({ where: { id: hold.id } }),
        prismaUnsafe.setIssue.findUniqueOrThrow({ where: { id: issue.id } }),
      ]);
      assert.equal(freshHold.resolvedAt?.toISOString(), resolvedAt.toISOString());
      assert.equal(freshIssue.resolvedAt?.toISOString(), resolvedAt.toISOString());

      // The thing the hold was blocking: open holds on the project go to zero,
      // which is what the shoot cockpit "Safety holds" tile counts.
      const openHolds = await prismaUnsafe.approvalHold.count({
        where: { projectId: project.id, resolvedAt: null },
      });
      assert.equal(openHolds, 0);
    });
  } finally {
    await db.stop();
  }
});

// ── The control, which is the half that was actually missing ──────────────

test("the hot cost approve endpoint has a UI caller", () => {
  const source = read(APPROVE_BUTTON);
  assert.match(
    source,
    /fetch\(`\/api\/shoot\/hot-costs\/\$\{hotCostId\}`,\s*\{[\s\S]*?method: "PATCH"/,
    "nothing in the app can approve a hot cost",
  );
  assert.match(source, /approved: true/);
});

test("the set issue resolve endpoint has a UI caller", () => {
  const source = read(RESOLVE_BUTTON);
  assert.match(
    source,
    /fetch\(`\/api\/shoot\/set-issues\/\$\{issueId\}`,\s*\{[\s\S]*?method: "PATCH"/,
    "nothing in the app can clear a safety hold",
  );
  assert.match(source, /resolvedAt: new Date\(\)\.toISOString\(\)/);
});

test("both controls are mounted where a producer already is", () => {
  for (const [page, control] of [
    [DPR_DETAIL_PAGE, "HotCostApproveButton"],
    [DPR_DETAIL_PAGE, "SetIssueResolveButton"],
    [HOT_COSTS_PAGE, "HotCostApproveButton"],
    [ISSUES_PAGE, "SetIssueResolveButton"],
  ] as const) {
    const source = read(page);
    assert.match(
      source,
      new RegExp(`import ${control} from`),
      `${page} does not import ${control}`,
    );
    assert.ok(source.includes(`<${control}`), `${page} never renders ${control}`);
  }
});

test("a pending row renders the control instead of a chip restating the absence", () => {
  assert.doesNotMatch(read(DPR_DETAIL_PAGE), />\s*Pending\s*</);
  // The hot costs table said "No" and the issues table said "No" in the exact
  // cell that now carries the action.
  const hotCosts = read(HOT_COSTS_PAGE);
  const issues = read(ISSUES_PAGE);
  assert.doesNotMatch(hotCosts, /text-chrome whitespace-nowrap">\s*No\s*</);
  assert.doesNotMatch(issues, /<span className="text-xs text-muted">No<\/span>/);
});

test("the wrapped-report capture lock reaches both new controls", () => {
  const source = read(DPR_DETAIL_PAGE);
  for (const control of ["HotCostApproveButton", "SetIssueResolveButton"]) {
    const at = source.indexOf(`<${control}`);
    assert.ok(at > -1, `${control} is not mounted on the DPR page`);
    const close = source.indexOf("/>", at);
    // The wrap lock, plus the closed-job lock (the approve and resolve routes
    // refuse a closed job).
    assert.match(
      source.slice(at, close),
      /disabled=\{isWrapped \|\| readOnly\}/,
      `${control} stays live on a wrapped report, contradicting DPRWrapButton`,
    );
  }
  // And the handler refuses before fetching, not only visually.
  for (const file of [APPROVE_BUTTON, RESOLVE_BUTTON]) {
    assert.match(
      read(file),
      /if \(submitting \|\| disabled\) return;/,
      `${file} still fires while locked`,
    );
  }
});

test("clearing a safety hold asks first; a routine resolve does not", () => {
  const source = read(RESOLVE_BUTTON);
  assert.match(source, /if \(hasActiveHold\) \{[\s\S]*?window\.confirm\(/);
  assert.match(source, /hasActiveHold \? "Resolve and clear hold" : "Resolve"/);
});

test("the hot cost route answers a lost approval race with 409, not 500", () => {
  const route = read("app/api/shoot/hot-costs/[id]/route.ts");
  assert.match(route, /flipHotCostApproval\(tx, \{/);
  assert.match(
    route,
    /error instanceof HotCostApprovalConflictError[\s\S]*?status: 409/,
    "a losing racer falls through to the generic 500 handler",
  );
  // The flip must not also ride along in the plain `data` payload, or the
  // compare-and-set is decorative.
  assert.doesNotMatch(route, /data\.approvedByUserId = session\.id/);
});
