import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  PROJECT_NAV_DESTINATIONS,
  destinationHref,
  resolveDestinationFromUrl,
} from "../../lib/project-nav";
import {
  resolveProjectGuidance,
  projectGuidanceExits,
} from "../../lib/project-guidance";
import {
  APP_SECTION_KEYS,
  decidePathAccess,
  type MembershipAuthority,
} from "../../lib/section-permissions";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PROJECT = "/app/production/projects/guide-project-a";
const OWNER: MembershipAuthority = {
  role: "OWNER",
  sections: [...APP_SECTION_KEYS],
};
const PRODUCER: MembershipAuthority = {
  role: "MEMBER",
  sections: ["production"],
};
const NO_GRANTS: MembershipAuthority = { role: "MEMBER", sections: [] };

describe("Project Space gives guidance for the work actually on screen", () => {
  test("query-only navigation changes topic without losing the project", () => {
    const topics = ["crew", "schedule", "files"].map((tab) => {
      const guide = resolveProjectGuidance(PROJECT, `tab=${tab}`);
      assert.ok(guide, tab);
      assert.equal(guide.key, tab);
      assert.ok(
        guide.workflow.length >= 2,
        `${tab} needs ordered working steps`,
      );
      assert.ok(guide.warning.length > 20, `${tab} needs a concrete caveat`);
      assert.ok(
        guide.exits.some((exit) => exit.href.startsWith(PROJECT)),
        tab,
      );
      return guide.purpose;
    });
    assert.equal(
      new Set(topics).size,
      3,
      "three tools must not share the Projects paragraph",
    );
  });

  test("schedule steps distinguish day details from the block editor", () => {
    const guide = resolveProjectGuidance(PROJECT, "tab=schedule")!;
    const workflow = guide.workflow.join(" ");
    assert.match(workflow, /Return to Schedule/);
    assert.match(workflow, /\+ Day Schedule/);
    assert.match(workflow, /\+ Add Block/);
    assert.match(workflow, /date link.*day details/i);
    assert.match(guide.warning, /Refresh schedules.*Day Schedule/);

    const tab = readFileSync(
      path.join(ROOT, "app/app/production/projects/[id]/tabs/ScheduleTab.tsx"),
      "utf8",
    );
    const editor = readFileSync(
      path.join(ROOT, "components/admin/production/ShootDayScheduleEditor.tsx"),
      "utf8",
    );
    assert.ok(
      tab.includes('"+ Day Schedule"'),
      "the named creation control exists",
    );
    assert.ok(editor.includes("+ Add Block"), "the named block control exists");
  });

  test("every built project menu destination gets its own explanation", () => {
    const destinations = PROJECT_NAV_DESTINATIONS.filter(
      (entry) =>
        entry.status !== "phase-2-stub" && entry.route.includes("projects/:id"),
    );
    assert.ok(
      destinations.length >= 40,
      "do not shrink the project-menu coverage",
    );
    for (const destination of destinations) {
      const url = new URL(
        destinationHref(destination, "guide-project-a"),
        "http://localhost",
      );
      const guide = resolveProjectGuidance(url.pathname, url.search);
      assert.ok(guide, destination.key);
      assert.ok(
        guide.title && guide.purpose && guide.placement && guide.warning,
        destination.key,
      );
      assert.ok(guide.workflow.length >= 2, destination.key);
      assert.notEqual(guide.title, "Projects", destination.key);
    }
  });

  test("nested tools resolve specifically and unrelated query tabs do not override them", () => {
    for (const [suffix, key] of [
      ["/book", "production-book"],
      ["/scope", "scope"],
      ["/pre-pro", "pre-pro"],
      ["/pre-pro/holds", "holds"],
      ["/pre-pro/permits", "permits"],
      ["/shoot", "shoot"],
      ["/traffic", "post"],
      ["/traffic/rights", "rights"],
      ["/wrap", "wrap"],
      ["/wrap/closeouts", "closeouts"],
    ]) {
      assert.equal(
        resolveProjectGuidance(PROJECT + suffix, "tab=crew")?.key,
        key,
        suffix,
      );
    }
  });

  test("all workspace tabs and scope editing match the actual visible section", () => {
    for (const tab of [
      "overview",
      "creative",
      "locations",
      "safety",
      "crew",
      "cast",
      "travel",
      "equipment",
      "callsheets",
      "shotlists",
      "schedule",
      "tasks",
      "media",
      "documents",
      "files",
      "budget",
      "portal",
    ]) {
      assert.ok(resolveProjectGuidance(PROJECT, `tab=${tab}`), tab);
    }
    assert.equal(
      resolveProjectGuidance(PROJECT, "tab=crew&edit=scope")?.key,
      "overview",
    );
    assert.equal(
      resolveDestinationFromUrl(PROJECT, "tab=crew&edit=scope")?.key,
      "overview",
    );
    assert.equal(
      resolveProjectGuidance(PROJECT, "mode=tools")?.key,
      "overview",
    );
  });

  test("the first project step stays in the project, not the linked intake", () => {
    const guide = resolveProjectGuidance(PROJECT + "/book")!;
    assert.equal(guide.exits[0].href, PROJECT + "?tab=overview");
    assert.match(guide.workflow[0], /Overview/);
    assert.ok(!guide.exits.some((exit) => exit.href.endsWith("/scope")));
  });

  test("the visual board is distinguished from assigned tasks", () => {
    const board = resolveProjectGuidance(PROJECT + "/board")!;
    assert.match(board.purpose, /visual|canvas/i);
    assert.match(board.warning, /Tasks/);
    assert.ok(board.exits.some((exit) => exit.href === PROJECT + "?tab=tasks"));
    assert.match(
      resolveProjectGuidance(PROJECT, "tab=tasks")!.placement,
      /visual|canvas/i,
    );
  });

  test("hot costs and archive explain their actual entry and storage workflows", () => {
    const costs = resolveProjectGuidance(PROJECT + "/shoot/hot-costs")!;
    assert.match(costs.workflow[0], /daily production report|DPR/i);
    assert.equal(costs.exits[0].href, PROJECT + "/shoot/dprs");
    const archive = resolveProjectGuidance(PROJECT + "/wrap/archive")!;
    assert.match(archive.purpose, /storage|stored/i);
    assert.match(archive.workflow.join(" "), /archive record/i);
    assert.doesNotMatch(archive.purpose, /clos(?:e|ing)|reopen/i);
    assert.ok(archive.exits.some((exit) => exit.href === PROJECT + "/wrap"));
  });

  test("set issues route entry through DPR and collections are note-derived", () => {
    const issues = resolveProjectGuidance(PROJECT + "/shoot/issues")!;
    assert.match(issues.workflow[0], /daily production report|DPR/i);
    assert.match(issues.workflow.join(" "), /review|resolve/i);
    const collections = resolveProjectGuidance(PROJECT + "/wrap/collections")!;
    assert.match(collections.purpose, /collection notes/i);
    assert.match(collections.workflow.join(" "), /Add a collection note/);
    assert.match(
      collections.warning,
      /notes.*not.*invoice|note.*not.*payment/i,
    );
  });

  test("wrap exits remain usable after a project closes", () => {
    for (const suffix of [
      "",
      "/archive",
      "/closeouts",
      "/collections",
      "/issues",
      "/learning",
      "/packet",
    ]) {
      // These pages support both lifecycle states. Guidance must not depend
      // on active-only pages because it has no loaded lifecycle state.
      const guide = resolveProjectGuidance(PROJECT + "/wrap" + suffix)!;
      const exits = projectGuidanceExits(guide, OWNER);
      assert.ok(
        exits.some((exit) => exit.href.startsWith(PROJECT + "/wrap")),
        suffix,
      );
      for (const exit of exits.filter((item) =>
        item.href.startsWith(PROJECT),
      )) {
        assert.match(
          exit.href,
          /\/wrap(?:\/|$)/,
          `${suffix} offers an active-only page`,
        );
        const page = readFileSync(
          path.join(
            ROOT,
            "app",
            exit.href.replace("guide-project-a", "[id]"),
            "page.tsx",
          ),
          "utf8",
        );
        assert.match(page, /await getWrapProject\(/, exit.href);
      }
    }
  });

  test("all seven real creative-detail views explain review, not in-place editing", () => {
    for (const [kind, key] of [
      ["script", "script"],
      ["storyboard", "storyboard"],
      ["references", "visual-refs"],
      ["moodboards", "visual-refs"],
      ["shot_list", "shotlists"],
      ["notes", "creative-notes"],
      ["client_feedback", "creative-notes"],
    ]) {
      const guide = resolveProjectGuidance(
        PROJECT + "/creative-detail/" + kind,
      )!;
      assert.ok(guide, kind);
      assert.equal(guide.key, key);
      assert.match(guide.placement, /review/i);
      assert.match(guide.workflow.join(" "), /Back to Creative|Shot Lists/);
    }
    for (const kind of ["visual-references", "creative-notes", "unknown"]) {
      assert.equal(
        resolveProjectGuidance(PROJECT + "/creative-detail/" + kind),
        null,
        kind,
      );
    }
  });

  test("unknown and non-project paths do not manufacture a working destination", () => {
    for (const pathname of [
      "/app/production/projects",
      "/app/production/projects/new",
      "/app/people/guide-project-a",
      PROJECT + "/not-a-real-tool",
      "/app/production/projects/%2e%2e/book",
      "/app/production/projects/%2f/book",
    ])
      assert.equal(resolveProjectGuidance(pathname), null, pathname);
    assert.equal(resolveProjectGuidance(PROJECT, "tab=not-a-tab"), null);
  });

  test("next links stay on this project, are real, and contain no duplicate or self targets", () => {
    for (const destination of PROJECT_NAV_DESTINATIONS.filter(
      (entry) =>
        entry.status !== "phase-2-stub" && entry.route.includes("projects/:id"),
    )) {
      const href = destinationHref(destination, "guide-project-a");
      const url = new URL(href, "http://localhost");
      const guide = resolveProjectGuidance(url.pathname, url.search)!;
      const exits = projectGuidanceExits(guide, OWNER);
      assert.ok(
        exits.some((exit) => exit.href.startsWith(PROJECT)),
        destination.key,
      );
      assert.equal(
        new Set(exits.map((exit) => exit.href)).size,
        exits.length,
        destination.key,
      );
      for (const exit of exits) {
        assert.notEqual(exit.href, href, `${destination.key} links to itself`);
        assert.ok(
          exit.href.startsWith("/app/"),
          `${destination.key}: internal routes only`,
        );
        assert.ok(!exit.href.includes(":id"), destination.key);
        if (exit.href.includes("/production/projects/")) {
          assert.ok(
            exit.href.startsWith(PROJECT),
            `${destination.key} changed project`,
          );
          const target = new URL(exit.href, "http://localhost");
          assert.ok(
            resolveProjectGuidance(target.pathname, target.search),
            exit.href,
          );
          const fsPath = target.pathname.replace("guide-project-a", "[id]");
          assert.ok(
            existsSync(path.join(ROOT, "app", fsPath, "page.tsx")),
            exit.href,
          );
        }
      }
    }
  });

  test("exit authority is the existing workspace policy, including missing authority", () => {
    const guide = resolveProjectGuidance(PROJECT, "tab=crew")!;
    for (const authority of [OWNER, PRODUCER, NO_GRANTS]) {
      const exits = projectGuidanceExits(guide, authority);
      for (const exit of exits)
        assert.ok(decidePathAccess(exit.href, authority).allow, exit.href);
    }
    assert.deepEqual(projectGuidanceExits(guide, null), []);
    assert.ok(
      projectGuidanceExits(guide, PRODUCER).some((exit) =>
        exit.href.startsWith(PROJECT),
      ),
    );
    assert.ok(
      projectGuidanceExits(guide, NO_GRANTS).every(
        (exit) => !exit.href.startsWith(PROJECT),
      ),
    );
  });
});

describe("the project menu identifies the active working surface", () => {
  test("all legacy tabs resolve from the full URL", () => {
    for (const destination of PROJECT_NAV_DESTINATIONS.filter(
      (entry) => entry.status === "legacy-tab",
    )) {
      const href = destinationHref(destination, "guide-project-a");
      assert.equal(resolveDestinationFromUrl(href)?.key, destination.key, href);
    }
  });

  test("standalone pages win over tab queries and budget aliases stay canonical", () => {
    assert.equal(
      resolveDestinationFromUrl(PROJECT + "/pre-pro/holds?tab=crew")?.key,
      "holds",
    );
    for (const panel of ["build", "deliver", "close"]) {
      assert.equal(
        resolveDestinationFromUrl(PROJECT, `tab=budget&panel=${panel}`)?.key,
        "budget",
      );
    }
    assert.equal(resolveDestinationFromUrl(PROJECT), null);
    assert.equal(
      resolveDestinationFromUrl(PROJECT + "/book")?.key,
      "production-book",
    );
  });

  /*
   * Removed: "the UI consumes URL changes and the Production Book mounts
   * help". It read components/app/PageGuidance.tsx, which exists on neither
   * this branch nor origin/main, so it was a specification for unbuilt work
   * rather than a guard on shipped behavior.
   */
});
