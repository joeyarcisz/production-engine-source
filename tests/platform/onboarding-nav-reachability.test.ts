/**
 * THE MAP AND THE MENU MUST DESCRIBE ONE PRODUCT.
 *
 * Getting Started draws the sequence a job travels and links each stage. The
 * sidebar is how a producer gets anywhere on the second day. Before this file
 * they could disagree in three ways, and all three were live at once:
 *
 *   1. The map linked routes the menu did not contain. `/app/estimator` was the
 *      target of the hub's single dominant action and had no nav row, so a
 *      producer who left the estimator could not find it again. `/app/wrap` was
 *      a stage on the map and six pages with no menu entrance.
 *   2. A route the map links could stop existing, and nothing would notice.
 *   3. A stage could quote a menu path that had been relabelled underneath it.
 *
 * The checks below close all three, structurally, so a future page cannot go
 * missing quietly. They read the real nav source, the real onboarding contract,
 * and the real filesystem, and they hold for every stage and every door rather
 * than for a list somebody remembered to update.
 *
 * EXCEPTIONS ARE DECLARED, NOT INFERRED. `MENULESS_HREFS` is the one escape
 * hatch, it is empty, and adding to it costs a written reason.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ACCOUNT_NAV,
  APP_NAV,
  PLATFORM_OWNER_NAV,
  navTrailFor,
} from "../../lib/app-nav";
import {
  APP_SECTIONS,
  decidePathAccess,
  resolveAdminPath,
} from "../../lib/section-permissions";
import {
  buildOnboardingSnapshot,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/**
 * Routes the map may link without a sidebar row, each with the reason it is
 * correctly menuless.
 *
 * Deliberately empty. A stage or door that cannot be reached from the menu is
 * a dead end for anybody who is not currently reading the map, which is the
 * defect this file exists to stop. If a future stage genuinely needs one (a
 * project-scoped URL, say, which has no static row it could ever have), it
 * gets an entry here and the reason gets read in review.
 */
const MENULESS_HREFS: Record<string, string> = {};

/** Every section grant a workspace owner can hand out. */
const ALL_SECTIONS = APP_SECTIONS.map((section) => section.key);

/** A workspace with nothing in it: the state every one of these starts in. */
const EMPTY_SIGNALS: OnboardingSignals = {
  workspaceConfigured: true,
  briefCount: 0,
  estimateCount: 0,
  acceptedEstimateCount: 0,
  personCount: 0,
  projectCount: 0,
  callSheetCount: 0,
  shootDayCount: 0,
  wrapPacketCount: 0,
  invoiceCount: 0,
  projectBudgetCount: 0,
  activeMemberCount: 1,
  rateEntryCount: 0,
  estimatorRateCardCount: 0,
  enabledIntegrationCount: 0,
  exampleProjectId: null,
};

function snapshot() {
  return buildOnboardingSnapshot(EMPTY_SIGNALS, null, "OWNER");
}

/** Every href the map offers: stage doors, the next action, and setup errands. */
function mapHrefs(): { href: string; where: string }[] {
  const snap = snapshot();
  const out: { href: string; where: string }[] = [];
  for (const stage of snap.stages) {
    out.push({ href: stage.href, where: `stage ${stage.id} primary` });
    for (const door of stage.doors) {
      out.push({ href: door.href, where: `stage ${stage.id} door ${door.label}` });
    }
  }
  out.push({ href: snap.nextAction.href, where: "next action" });
  return out;
}

/** app/app/estimates -> the page.tsx a route resolves to, or null. */
function pageFileFor(href: string): string | null {
  const relative = href.replace(/^\/app\/?/, "");
  const file = path.join(ROOT, "app/app", relative, "page.tsx");
  return existsSync(file) ? file : null;
}

test("every route the onboarding map links is reachable from the nav", () => {
  for (const { href, where } of mapHrefs()) {
    if (href in MENULESS_HREFS) continue;
    const trail = navTrailFor(href);
    assert.ok(
      trail && trail.length > 0,
      `${where} links ${href}, which no nav entry points at. Add a row to ` +
        `lib/app-nav.ts, or declare it in MENULESS_HREFS with a reason.`,
    );
  }
});

test("every route the onboarding map links is a real page", () => {
  for (const { href, where } of mapHrefs()) {
    assert.ok(
      pageFileFor(href),
      `${where} links ${href}, which has no app/app/**/page.tsx`,
    );
  }
});

test("the menu path each stage prints is the one the nav actually holds", () => {
  for (const stage of snapshot().stages) {
    assert.deepEqual(
      stage.menuTrail,
      navTrailFor(stage.href),
      `stage ${stage.id} prints a menu path its own href does not resolve to`,
    );
    for (const door of stage.doors) {
      assert.deepEqual(
        door.menuTrail,
        navTrailFor(door.href),
        `stage ${stage.id} door ${door.label} prints a stale menu path`,
      );
    }
  }
});

test("a stage's primary door is its href, so the two can never disagree", () => {
  for (const stage of snapshot().stages) {
    assert.ok(stage.doors.length > 0, `stage ${stage.id} has no door`);
    assert.equal(stage.href, stage.doors[0].href, `stage ${stage.id} href`);
    assert.equal(
      stage.linkLabel,
      stage.doors[0].label,
      `stage ${stage.id} linkLabel`,
    );
  }
});

test("a stage with two doors says how each one differs", () => {
  for (const stage of snapshot().stages) {
    if (stage.doors.length < 2) continue;
    for (const door of stage.doors) {
      assert.ok(
        door.does.trim().length > 20,
        `stage ${stage.id} door ${door.label} must say what it does that the ` +
          `other one does not; a producer choosing between two links with no ` +
          `stated difference is the gap this field exists to close`,
      );
    }
    assert.equal(
      new Set(stage.doors.map((door) => door.does)).size,
      stage.doors.length,
      `stage ${stage.id} gives two doors the same description`,
    );
  }
});

/**
 * Rule 2 in lib/app-nav.ts, enforced.
 *
 * `filterAppNav` correctly drops every row a membership cannot open. So a
 * section with no nav entry does not degrade gracefully: an owner grants a
 * coordinator exactly that section and the coordinator signs in to a sidebar
 * with nothing in it. `wrap`, `crew` and `crew_invoices` were all in that state.
 */
test("every grantable section has at least one nav entry", () => {
  const hrefs: string[] = [];
  const walk = (items: readonly { href: string; children?: readonly never[] }[]) => {
    for (const item of items as readonly {
      href: string;
      children?: readonly { href: string }[];
    }[]) {
      hrefs.push(item.href);
      if (item.children?.length) walk(item.children as never);
    }
  };
  walk([...APP_NAV, ...ACCOUNT_NAV, ...PLATFORM_OWNER_NAV] as never);

  const covered = new Set<string>();
  for (const href of hrefs) {
    const { section } = decidePathAccess(href, {
      role: "OWNER",
      sections: ALL_SECTIONS,
    });
    if (section) covered.add(section);
  }

  const orphans = ALL_SECTIONS.filter((section) => !covered.has(section));
  assert.deepEqual(
    orphans,
    [],
    `these sections can be granted but have no menu row, so a membership ` +
      `holding only one of them opens an empty sidebar: ${orphans.join(", ")}`,
  );
});

test("the setup checklist does not hand a member an errand they cannot run", () => {
  /*
   * The sidebar is not the only list of doors in the product. Getting Started
   * is the other one, and it has the same failure available to it: a step whose
   * href needs an administrator, shown to a member who is not one, sends them
   * to /app/system/users and bounces them to /app/account.
   *
   * It is correct today because each of those steps carries `ownerOnly`. This
   * asserts it stays correct by deriving the requirement from ADMIN_PATHS
   * rather than from anyone remembering the flag, exactly as `filterAppNav`
   * now does for the menu.
   */
  const member = buildOnboardingSnapshot(EMPTY_SIGNALS, null, "MEMBER");
  const owner = snapshot();

  const hrefsOf = (snap: ReturnType<typeof snapshot>) => {
    const out: string[] = [];
    for (const stage of snap.stages) {
      out.push(stage.href, ...stage.doors.map((door) => door.href));
    }
    out.push(snap.nextAction.href);
    for (const step of snap.steps ?? []) if (step.href) out.push(step.href);
    return out;
  };

  for (const href of hrefsOf(member)) {
    assert.equal(
      resolveAdminPath(href).required,
      false,
      `the checklist offered ${href} to a member, who is redirected to ` +
        `/app/account on arrival. Mark that step ownerOnly.`,
    );
  }

  // And the errands really are owner work rather than absent for everyone,
  // which is what would make the assertion above pass vacuously.
  assert.ok(
    hrefsOf(owner).some((href) => resolveAdminPath(href).required),
    "an owner's checklist should still include the admin-only setup steps",
  );
});

test("navTrailFor matches exact hrefs only, never prefixes", () => {
  assert.deepEqual(navTrailFor("/app/estimates"), [
    "Bids",
    "Estimates",
  ]);
  assert.deepEqual(navTrailFor("/app/production/calendar"), ["Calendar"]);
  assert.deepEqual(navTrailFor("/app/getting-started"), [
    "Account menu",
    "Getting Started",
  ]);
  assert.equal(
    navTrailFor("/app/estimates/999"),
    null,
    "a detail page must not borrow its list's menu path",
  );
  assert.equal(navTrailFor("/app/nothing-here"), null);
});
