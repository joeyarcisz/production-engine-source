import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";

import {
  ACCOUNT_NAV,
  APP_NAV,
  PLATFORM_OWNER_NAV,
  type AppNavItem,
} from "../../lib/app-nav";
import {
  APP_SUBNAVS,
  MONEY_SUBNAV,
  TRAFFIC_SUBNAV,
  WRAP_SUBNAV,
} from "../../lib/app-subnav";
import { GUIDANCE_TOPICS, resolveGuidanceTopic } from "../../lib/product-guidance";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/** Every href in the menu, at every depth, including the platform-owner rows. */
function navDestinations(
  items: readonly AppNavItem[],
  out: { label: string; href: string }[] = [],
): { label: string; href: string }[] {
  for (const item of items) {
    out.push({ label: item.label, href: item.href });
    if (item.children?.length) navDestinations(item.children, out);
  }
  return out;
}

/**
 * The three in-page sub-navs, flattened into the same shape as a nav row.
 *
 * THE HOLE THIS CLOSES. The gate below used to walk APP_NAV and stop, which
 * meant it saw the sidebar and nothing else. Money's six tabs, Wrap's five
 * queues and Traffic's three siblings are menus by every test a producer would
 * apply, and all fourteen of them inherited their parent's written page by URL
 * prefix: `resolveGuidanceTopic("/app/financials/revenue")` returned Money, so
 * a producer standing on "Getting paid" read a confident paragraph about a
 * different screen. That is the Sessions and Estimator Rates defect again, and
 * it survived the fix for those two only because the rule said "the menu" and
 * the code read that as APP_NAV.
 *
 * Folding them in here means all four assertions below apply to a sub-nav tab
 * exactly as they apply to a sidebar row, so the next tab added to any of the
 * three fails the build until somebody writes what it holds.
 */
const SUBNAV_DESTINATIONS = APP_SUBNAVS.flatMap((subnav) =>
  subnav.destinations.map((destination) => ({
    label: `${subnav.id} sub-nav / ${destination.label}`,
    href: destination.href,
  })),
);

const DESTINATIONS = [
  ...navDestinations(APP_NAV),
  ...navDestinations(ACCOUNT_NAV),
  ...navDestinations(PLATFORM_OWNER_NAV),
  ...SUBNAV_DESTINATIONS,
];

describe("page guidance is on the page it describes", () => {
  /**
   * THE HOLE THIS TEST EXISTS TO CLOSE.
   *
   * The registry had 32 entries and the only check on it walked APP_NAV's TOP
   * LEVEL and asked whether `resolveGuidanceTopic` returned anything at all.
   * Both halves of that were too weak to catch a real gap.
   *
   * Depth: nav children were never checked, and children are exactly where the
   * gaps were. Traffic, Pre-Pro, Deliverables, Reference and Client Requests are
   * all child rows, and all five shipped with no written page.
   *
   * Exactness: `resolveGuidanceTopic` matches by longest PREFIX, so
   * /app/system/sessions quietly resolved to the System entry and
   * /app/estimates/rate-card quietly resolved to Estimates. The old assertion
   * passed on both while a producer standing on Sessions read a confident
   * description of a different screen. Requiring the destination to appear
   * verbatim in some entry's `match` is what makes an inherited answer fail.
   */
  test("every menu destination has its own guidance entry", () => {
    const missing: string[] = [];
    for (const destination of DESTINATIONS) {
      const topic = resolveGuidanceTopic(destination.href);
      if (!topic || !topic.match.includes(destination.href)) {
        missing.push(
          `${destination.label} (${destination.href})` +
            (topic ? ` inherits "${topic.title}" by prefix` : " has no guidance"),
        );
      }
    }
    assert.deepEqual(
      missing,
      [],
      `Menu destinations without guidance of their own:\n  ${missing.join("\n  ")}\n` +
        "Add an entry to lib/product-guidance.ts whose `match` contains the href.",
    );
  });

  /**
   * THE COLLISION #216's EXACTNESS TEST COULD NOT SEE.
   *
   * That test catches a destination INHERITING an ancestor's entry by prefix,
   * which is how Sessions and Estimator Rates went wrong. Two entries claiming
   * the SAME href outright is a different shape and nothing checked it, so
   * `pipeline` and `project_engine` both matched "/app/project-engine" for as
   * long as both existed. `resolveGuidanceTopic` prefers the longest prefix and
   * keeps the first on a tie, so Pipeline won silently and Project Engine
   * rendered nowhere: the sidebar group said one word and the panel said
   * another, and the registry looked complete the whole time.
   *
   * A route has one owner. If two entries want the same href, one of them is
   * describing something that is not a page.
   */
  test("no two entries claim the same route", () => {
    const owner = new Map<string, string>();
    const collisions: string[] = [];
    for (const topic of GUIDANCE_TOPICS) {
      for (const prefix of topic.match) {
        const existing = owner.get(prefix);
        if (existing) {
          collisions.push(`${prefix} claimed by both "${existing}" and "${topic.id}"`);
          continue;
        }
        owner.set(prefix, topic.id);
      }
    }
    assert.deepEqual(
      collisions,
      [],
      `Two entries cannot own one route, because only the first will ever render:\n  ${collisions.join("\n  ")}`,
    );
  });

  test("every menu destination's guidance is complete enough to be worth reading", () => {
    for (const destination of DESTINATIONS) {
      const topic = resolveGuidanceTopic(destination.href);
      assert.ok(topic, destination.href);
      assert.ok(topic.title.trim(), topic.id);
      assert.ok(topic.purpose.trim().length > 40, `${topic.id}: purpose too thin`);
      assert.ok(topic.placement.trim().length > 20, `${topic.id}: placement too thin`);
      assert.ok(topic.workflow.length >= 2, `${topic.id}: workflow too short`);
      assert.ok(topic.warning.trim(), topic.id);
      assert.ok(topic.primaryAction.href.startsWith("/app"), topic.id);
    }
  });

  test("every topic answers where it sits, and none of them repeats the purpose", () => {
    for (const topic of GUIDANCE_TOPICS) {
      assert.ok(topic.placement.trim().length > 20, `${topic.id}: placement too thin`);
      assert.notEqual(
        topic.placement.trim(),
        topic.purpose.trim(),
        `${topic.id}: placement restates purpose`,
      );
    }
  });
});

/**
 * Resolve a local import specifier to a file on disk.
 *
 * Only `./`, `../` and `@/` are followed. A package import is not our code and
 * cannot be the thing that renders a sub-nav.
 */
function resolveLocalImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.join(ROOT, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(path.join(ROOT, fromFile)), specifier);
  } else {
    return null;
  }
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    path.join(base, "index.tsx"),
    path.join(base, "index.ts"),
  ]) {
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) {
      return path.relative(ROOT, candidate);
    }
  }
  return null;
}

/** Does `file`, or anything it imports within `depth` hops, match `pattern`? */
function reaches(
  file: string,
  pattern: RegExp,
  depth = 3,
  seen = new Set<string>(),
): boolean {
  if (depth < 0 || seen.has(file) || !existsSync(path.join(ROOT, file))) return false;
  seen.add(file);

  const source = read(file);
  if (pattern.test(source)) return true;

  for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
    const next = resolveLocalImport(file, match[1]);
    if (next && reaches(next, pattern, depth - 1, seen)) return true;
  }
  return false;
}

/**
 * THE SUB-NAVS ARE MENUS, AND THEY HAVE TO STAY VISIBLE TO THE GATE.
 *
 * Folding SUBNAV_DESTINATIONS into DESTINATIONS above only works while
 * lib/app-subnav.ts is what the three components actually draw. If a tab were
 * added straight into a component's JSX the registry would not know about it,
 * the gate would not walk it, and the tab would ship silent exactly the way all
 * fourteen of these did. These tests keep the registry and the screen the same
 * thing.
 */
describe("the three in-page sub-navs", () => {
  const CLUSTERS = [
    {
      subnav: MONEY_SUBNAV,
      symbol: "MONEY_SUBNAV",
      component: "components/admin/finance/CockpitSubnav.tsx",
      rendered: /\bCockpitSubnav\b/,
    },
    {
      subnav: WRAP_SUBNAV,
      symbol: "WRAP_SUBNAV",
      component: "components/admin/wrap/WrapSiblingNav.tsx",
      rendered: /\bWrapSiblingNav\b/,
    },
    {
      subnav: TRAFFIC_SUBNAV,
      symbol: "TRAFFIC_SUBNAV",
      component: "components/admin/traffic/TrafficUi.tsx",
      rendered: /\bTrafficNav\b/,
    },
  ];

  test("each one draws its tabs from the registry, not from a list of its own", () => {
    for (const cluster of CLUSTERS) {
      const source = read(cluster.component);
      assert.match(
        source,
        /from "@\/lib\/app-subnav"/,
        `${cluster.component} must import the sub-nav registry`,
      );
      assert.match(
        source,
        new RegExp(`\\b${cluster.symbol}\\.destinations\\b`),
        `${cluster.component} must render ${cluster.symbol}.destinations`,
      );
      // A hardcoded /app href in one of these files is a second list of
      // destinations, which is the state that hid fourteen tabs from the gate.
      assert.doesNotMatch(
        source,
        /href="\/app\//,
        `${cluster.component} must not hardcode a destination`,
      );
    }
  });

  test("every page in a sub-nav renders that sub-nav", () => {
    const orphans: string[] = [];
    for (const cluster of CLUSTERS) {
      for (const destination of cluster.subnav.destinations) {
        const page = `app${destination.href}/page.tsx`;
        if (!existsSync(path.join(ROOT, page))) continue;
        if (!reaches(page, cluster.rendered)) orphans.push(`${destination.label} (${page})`);
      }
    }
    assert.deepEqual(
      orphans,
      [],
      `Sub-nav pages that do not render their own sub-nav:\n  ${orphans.join("\n  ")}`,
    );
  });

  /**
   * The rule that makes a sibling set learnable.
   *
   * "Getting paid" versus "Cash" versus "Invoices" is the case that drove this.
   * Three plain-English nouns over three routes named revenue, cashflow and
   * invoices, and an entry that only described its own page left a producer
   * exactly as unable to predict which held which as no entry at all. Saying
   * what the NEIGHBOUR holds is the part that does the work, so it is required
   * rather than encouraged.
   *
   * Checked against the fields a reader actually sees. `contextualTip` is
   * excluded on purpose: it is indexed by /app/help's search and rendered
   * nowhere, so a disambiguation written only there would pass a test and help
   * nobody.
   *
   * The match is CASE SENSITIVE, which is the difference between a real check
   * and a word search. "Invoices", "Bills", "Rights" and "Versions" are all
   * ordinary English words, and a first draft of this test passed on the word
   * "invoiced" appearing mid-sentence in a paragraph that named no sibling at
   * all. Requiring the label's own capitalisation requires the entry to refer
   * to the neighbouring TAB rather than to happen to use its noun.
   */
  test("every tab says what at least one of its siblings holds instead", () => {
    const lonely: string[] = [];
    for (const cluster of CLUSTERS) {
      for (const destination of cluster.subnav.destinations) {
        // The hub describes the whole cluster; it is the parent, not a sibling.
        if (destination.href === cluster.subnav.parentHref) continue;

        const topic = resolveGuidanceTopic(destination.href);
        assert.ok(topic, destination.href);
        const visible = [
          topic.purpose,
          topic.placement,
          topic.warning,
          ...topic.workflow,
        ].join(" ");

        const siblings = cluster.subnav.destinations.filter(
          (other) =>
            other.href !== destination.href && other.href !== cluster.subnav.parentHref,
        );
        if (!siblings.some((other) => visible.includes(other.label))) {
          lonely.push(`${cluster.subnav.id} / ${destination.label}`);
        }
      }
    }
    assert.deepEqual(
      lonely,
      [],
      `Sub-nav tabs that never name a sibling, so a producer cannot tell them apart:\n  ${lonely.join("\n  ")}\n` +
        "Name a neighbouring tab in purpose, placement, warning or workflow and say what it holds instead.",
    );
  });
});
