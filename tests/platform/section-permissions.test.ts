/**
 * Authority isolation inside a tenant, the parts that need no database.
 *
 * The property under test throughout is DENY BY DEFAULT. Every assertion here
 * is written so that it fails if the section layer ever answers "allow" from
 * an absence: a missing grant, an unrecognised permissions blob, a URL nobody
 * classified, or a role that is not one of the two that hold everything.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  ADMIN_PATHS,
  SHARED_PATHS,
  APP_SECTIONS,
  APP_SECTION_KEYS,
  GATED_PATHS,
  UNGATED_PATHS,
  canAccessSection,
  decidePathAccess,
  grantedSections,
  holdsWorkspaceAdmin,
  holdsWorkspaceOwner,
  parseSectionGrants,
  resolveAdminPath,
  resolveSection,
  roleHoldsAllSections,
  serializeSectionGrants,
  type AppSection,
} from "../../lib/section-permissions";
import { scanSectionGuard, urlForAppFile } from "../../lib/section-guard-scan";
import { scanPageFetches } from "../../lib/page-fetch-scan";
import {
  ROLE_GUARD_NAMES,
  adminGuardedMethods,
  scanAdminGuard,
} from "../../lib/admin-guard-scan";
import {
  ACCOUNT_NAV,
  APP_NAV,
  filterAppNav,
  firstOpenAppHref,
  type AppNavItem,
} from "../../lib/app-nav";
import {
  GUIDANCE_TOPICS,
  guidanceExits,
  guidanceTopicById,
  resolveGuidanceTopic,
} from "../../lib/product-guidance";
import {
  ONBOARDING_DATA_AREAS,
  buildOnboardingSnapshot,
  type OnboardingDataArea,
  type OnboardingSignals,
} from "../../lib/onboarding-contract";

/** The scenario the whole feature exists for. */
const COORDINATOR: AppSection[] = ["production", "pre_pro", "documents"];

/** A gated member, i.e. one whose role grants nothing on its own. */
const asMember = (sections: readonly AppSection[]) => ({
  role: "MEMBER",
  sections,
});

describe("section vocabulary", () => {
  test("keys are unique and stable", () => {
    assert.equal(new Set(APP_SECTION_KEYS).size, APP_SECTION_KEYS.length);
    for (const section of APP_SECTIONS) {
      assert.ok(section.label.length > 0, `${section.key} needs a label`);
      assert.ok(section.summary.length > 0, `${section.key} needs a summary`);
    }
  });

  test("an empty or malformed permissions blob grants nothing", () => {
    for (const value of [
      undefined,
      null,
      {},
      [],
      "documents",
      42,
      { sections: null },
      { sections: "documents" },
      { sections: {} },
      { grants: ["documents"] },
    ]) {
      assert.deepEqual(
        parseSectionGrants(value),
        [],
        `${JSON.stringify(value)} must grant nothing`,
      );
    }
  });

  test("unknown section keys are dropped, not carried", () => {
    assert.deepEqual(
      parseSectionGrants({ sections: ["documents", "nuclear_codes", ""] }),
      ["documents"],
    );
  });

  test("grants round-trip in canonical order regardless of input order", () => {
    const written = serializeSectionGrants(["system", "crm", "documents"]);
    assert.deepEqual(parseSectionGrants(written), ["crm", "documents", "system"]);
    // Same set, opposite input order, identical stored value.
    assert.deepEqual(
      serializeSectionGrants(["documents", "system", "crm"]),
      written,
    );
  });

  test("only OWNER and ADMIN hold every section", () => {
    assert.equal(roleHoldsAllSections("OWNER"), true);
    assert.equal(roleHoldsAllSections("ADMIN"), true);
    for (const role of [
      "MEMBER",
      "FIELD_PRODUCER",
      undefined,
      null,
      "",
      "owner",
      "SUPERADMIN",
    ]) {
      assert.equal(
        roleHoldsAllSections(role),
        false,
        `${String(role)} must not hold every section`,
      );
    }
  });

  test("a member holds only what was granted", () => {
    assert.deepEqual(
      grantedSections("MEMBER", { sections: COORDINATOR }),
      ["production", "pre_pro", "documents"].sort(
        (a, b) =>
          APP_SECTION_KEYS.indexOf(a as AppSection) -
          APP_SECTION_KEYS.indexOf(b as AppSection),
      ),
    );
    assert.equal(
      canAccessSection("MEMBER", { sections: COORDINATOR }, "financials"),
      false,
    );
    assert.equal(
      canAccessSection("MEMBER", { sections: COORDINATOR }, "production"),
      true,
    );
  });
});

describe("path classification", () => {
  test("an unclassified URL is denied, never allowed by default", () => {
    for (const url of [
      "/app/payroll-secrets",
      "/api/secret-money",
      "/app/system-x",
      "",
      "/",
    ]) {
      assert.equal(
        resolveSection(url).kind === "unclassified" ||
          decidePathAccess(url, asMember(APP_SECTION_KEYS)).allow === false ||
          resolveSection(url).kind === "ungated",
        true,
      );
    }
    // The specific regression: a brand-new page under /app must NOT inherit
    // the landing page's ungated entry. `/app` is exact for this reason.
    assert.equal(resolveSection("/app/payroll-secrets").kind, "unclassified");
    assert.equal(
      decidePathAccess("/app/payroll-secrets", asMember(APP_SECTION_KEYS)).allow,
      false,
      "a member holding EVERY section must still be denied an unclassified URL",
    );
    assert.equal(resolveSection("/app").kind, "ungated");
  });

  test("longest prefix wins, so a carve-out beats its parent", () => {
    // /api/estimates is gated; /api/estimates/ai is the public marketing demo.
    assert.equal(resolveSection("/api/estimates/123").kind, "gated");
    assert.equal(resolveSection("/api/estimates/ai").kind, "ungated");
    // /api/admin has no entry; its children are classified individually.
    const cash = resolveSection("/api/admin/cash-position");
    assert.equal(cash.kind === "gated" && cash.section, "financials");
  });

  test("the gear inventory is part of resources", () => {
    const apiGear = resolveSection("/api/gear/items");
    assert.equal(apiGear.kind === "gated" && apiGear.section, "resources");
    const appGear = resolveSection("/app/gear");
    assert.equal(appGear.kind === "gated" && appGear.section, "resources");
  });

  test("query strings and trailing slashes do not change the answer", () => {
    const bare = resolveSection("/app/financials");
    for (const variant of [
      "/app/financials/",
      "/app/financials?tab=payroll",
      "/app/financials/",
    ]) {
      assert.deepEqual(resolveSection(variant), bare);
    }
  });

  test("the coordinator scenario: call sheets yes, money no", () => {
    // The exact thing the feature was built to make possible.
    for (const allowed of [
      "/app/production/projects",
      "/app/production/projects/abc/call-sheets",
      "/api/production/callsheets/abc",
      "/app/pre-pro",
      "/app/documents",
    ]) {
      assert.equal(
        decidePathAccess(allowed, asMember(COORDINATOR)).allow,
        true,
        `${allowed} should be open to the coordinator`,
      );
    }
    for (const denied of [
      "/app/financials",
      "/app/financials/payroll",
      "/api/finance/cash-position",
      "/api/admin/cash-position",
      "/api/admin/burden-profile",
      "/api/vendor-invoices",
      "/app/crew-invoices",
      "/app/system/users",
      "/api/system/users",
      "/api/system/sessions",
    ]) {
      const decision = decidePathAccess(denied, asMember(COORDINATOR));
      assert.equal(
        decision.allow,
        false,
        `${denied} must be closed to the coordinator`,
      );
    }
  });

  test("shared surfaces stay open to a member with no grants at all", () => {
    for (const shared of ["/app", "/app/account", "/app/help", "/api/auth/logout"]) {
      assert.equal(
        decidePathAccess(shared, asMember([])).allow,
        true,
        `${shared} must stay reachable`,
      );
    }
  });

  test("every ungated entry states a reason", () => {
    for (const entry of UNGATED_PATHS) {
      assert.ok(
        entry.reason.trim().length > 10,
        `${entry.prefix} needs a real reason, not a placeholder`,
      );
    }
  });

  test("every gated entry names a section in the vocabulary", () => {
    for (const entry of GATED_PATHS) {
      assert.ok(
        APP_SECTION_KEYS.includes(entry.section),
        `${entry.prefix} maps to unknown section ${entry.section}`,
      );
    }
  });
});

/**
 * WHAT THIS BLOCK'S TITLE NOW COVERS.
 *
 * It used to be true of section grants and false of role guards, which made the
 * title an overstatement rather than a property. `filterAppNav` read the section
 * tables; seven pages were guarded by ROLE instead, the six System screens and
 * /app/project-engine/sales-force, since removed, and the menu could not see
 * that, so it offered them to any member holding their section. Clicking one
 * redirected to /app/account.
 *
 * The tests below now walk role-guarded routes too, and they READ THE SET FROM
 * DISK (scanSectionGuard) rather than listing it here. A page that adopts
 * `requireSystemPageAdmin()` in a later change is covered the moment it exists,
 * which is the only version of this that stays true.
 */
describe("navigation does not advertise what it cannot open", () => {
  /** Every leaf href the menu would show this membership. */
  const offeredHrefs = (authority: Parameters<typeof filterAppNav>[1]) => {
    const found: string[] = [];
    const walk = (items: readonly AppNavItem[]) => {
      for (const item of items) {
        if (item.children?.length) walk(item.children);
        else found.push(item.href);
      }
    };
    walk(filterAppNav([...APP_NAV, ...ACCOUNT_NAV], authority));
    return found;
  };

  test("the coordinator's menu has no Money and no System", () => {
    const nav = filterAppNav([...APP_NAV, ...ACCOUNT_NAV], asMember(COORDINATOR));
    const labels = nav.map((item) => item.label);
    assert.ok(
      !labels.includes("Company Settings"),
      "Company Settings must not appear",
    );
    assert.ok(!labels.includes("Money"), "Money must not appear");
    assert.ok(!labels.includes("System"), "System must not appear");
    assert.ok(labels.includes("Files"), "Documents was granted, and lives under Files");
    assert.ok(labels.includes("Projects"), "Projects was granted");
  });

  test("every surviving link points at something the member can open", () => {
    for (const role of ["MEMBER", "FIELD_PRODUCER", "ADMIN", "OWNER"]) {
      for (const sections of [
        [] as AppSection[],
        COORDINATOR,
        ["system"] as AppSection[],
        ["pipeline"] as AppSection[],
        [...APP_SECTION_KEYS],
      ]) {
        const authority = { role, sections };
        for (const href of offeredHrefs(authority)) {
          assert.equal(
            decidePathAccess(href, authority).allow,
            true,
            `nav offered ${href} to a ${role} who cannot open it`,
          );
        }
      }
    }
  });

  test("a role-guarded route is never offered to a member who lacks the role", () => {
    // The set comes off disk, so this covers a page that adopts the guard
    // later without anyone remembering to come back here.
    const guarded = scanAdminGuard(process.cwd())
      .guarded.filter((e) => e.file.startsWith("app/app/"))
      .map((e) => e.url);
    assert.ok(
      guarded.includes("/app/system/sessions"),
      "the scan must see the System screens",
    );

    // Every guarded PAGE happens to sit under /app/system today. That was not
    // true when this test was written: /app/project-engine/sales-force was
    // section `pipeline` and carried the same guard, which is why the fix could
    // never have been a flag on the System rows. Removing that page (PR #199)
    // made the page half uniform and left the route half untouched, so the
    // claim is asserted as an observation about today rather than as the rule.
    // The rule is proved below, on the routes, where the split still bites.
    assert.deepEqual(
      guarded.filter((url) => !url.startsWith("/app/system")),
      [],
      "a guarded page appeared outside /app/system: add it to the named list " +
        "below so a failure says which screen, not just how many",
    );

    // A member holding EVERY section, and still not an administrator: the
    // strongest version of the case, because nothing here can be refused for
    // want of a grant.
    const everySection = asMember([...APP_SECTION_KEYS]);
    const offered = offeredHrefs(everySection);
    for (const url of guarded) {
      assert.ok(
        !offered.includes(url),
        `nav offered ${url}, which needs an administrator, to a member who ` +
          `holds every section and is not one`,
      );
    }

    // Named, so the failure message says which screens rather than only how
    // many. These are the rows PR #219 could only apologise for after the fact.
    for (const url of [
      "/app/system",
      "/app/system/users",
      "/app/system/sessions",
      "/app/system/import",
      "/app/system/workspace",
      "/app/system/integrations",
    ]) {
      assert.equal(
        decidePathAccess(url, everySection).allow,
        false,
        `${url} needs an administrator`,
      );
      assert.ok(!offered.includes(url), `${url} must not be a menu row`);
    }

    // The route half, and the reason ADMIN_PATHS is a table rather than a flag
    // on the System rows: these two need the administrator on top of a section
    // that is not `system`, so nothing derivable from the /app/system prefix
    // could express them. The member here holds every section, so the refusal
    // can only be the role.
    for (const [method, url] of [
      ["POST", "/api/traffic/qc-passes/abc/waive"],
      ["POST", "/api/change-orders/abc/approve"],
    ] as const) {
      const decision = decidePathAccess(url, everySection, method);
      assert.equal(decision.allow, false, `${method} ${url} needs an admin`);
      assert.equal(decision.refusedBy, "workspaceAdmin");
    }
  });

  test("an administrator is still offered every one of them", () => {
    // The other half, and the half a too-eager filter would break: hiding the
    // System menu from the people who administer the workspace.
    for (const role of ["OWNER", "ADMIN"]) {
      const offered = offeredHrefs({ role, sections: [...APP_SECTION_KEYS] });
      for (const url of [
        "/app/system/sessions",
        "/app/system/import",
      ]) {
        assert.ok(offered.includes(url), `${role} must still see ${url}`);
      }
    }
  });

  test("a non-admin granted `system` keeps the one System screen they can open", () => {
    // Not an empty System row and not a missing one. /app/settings is section
    // `system` and carries no admin guard, so it stays: it is the only surface
    // that renders the plan, the seat count and the trial end date, and a
    // member granted the section is entitled to see them.
    const nav = filterAppNav(ACCOUNT_NAV, asMember(["system"]));
    const system = nav.find((item) => item.label === "Company Settings");
    assert.ok(system, "the System row survives for its one openable child");
    assert.deepEqual(
      system?.children?.map((child) => child.href),
      ["/app/settings"],
    );
  });

  test("a member with no grants still sees a usable shell, not an empty one", () => {
    // Nothing is granted, so nothing section-gated survives. What is left is
    // exactly the ungated rows, and there are two. Getting Started, which
    // lib/section-permissions.ts declares open to every member because the
    // page renders only what the viewer can already reach. And Account, added
    // for the same reason one step further on: it is ungated as "the member's
    // own profile and password", and it was still unreachable, because the
    // only link to it in the whole product sat on /app/system. A member could
    // not open their own password screen by clicking anything, and
    // `requireSystemPageAdmin()` redirects them onto it, so the one page they
    // were most likely to be dumped on was the one no row admitted existed.
    //
    // The test above owns the safety property (no row is offered that the
    // member cannot open); this one pins the shape, and the shape gets closer
    // to this test's own title with each row. Until Getting Started earned a
    // row the assertion here read `[]`, which made the title untrue.
    // Both rows now live in the account menu; the sidebar is empty for them.
    assert.deepEqual(filterAppNav(APP_NAV, asMember([])), []);
    assert.deepEqual(filterAppNav(ACCOUNT_NAV, asMember([])), [
      { label: "Getting Started", href: "/app/getting-started" },
      { label: "Account", href: "/app/account" },
    ]);
  });

  test("an owner sees the whole menu", () => {
    assert.equal(
      filterAppNav(APP_NAV, { role: "OWNER", sections: [...APP_SECTION_KEYS] })
        .length,
      APP_NAV.length,
    );
  });
});

/**
 * THE SAME PROPERTY, ONE LEVEL IN, FOR THE ONE UNGATED PAGE THAT DRAWS THE
 * WHOLE PRODUCT.
 *
 * The block above holds it for the sidebar: no row is offered that the member
 * cannot open. Getting Started is the page that broke the equivalent promise,
 * and it broke it in the way an ungated page is most likely to. It is declared
 * open to every member in lib/section-permissions.ts on the stated grounds that
 * it "shows only what the viewer can already reach", and it then read the whole
 * workspace: seven stages each linked, six of which would answer 404, plus live
 * counts of the briefs, estimates, projects, call sheets, shoot days, wrap
 * packets and client invoices the workspace holds. A member granted nothing
 * could open one URL and learn how far along the business was.
 *
 * A page-level gate was the wrong fix. This is the one screen that explains
 * what the product is and what order to work in, and a coordinator granted two
 * sections needs that explanation for their two exactly as much as an owner
 * needs it for all sixteen; gating it takes the explanation away from the
 * people with the least context. So the page stays ungated and the CONTENT is
 * filtered, through `decidePathAccess`, the same predicate the two enforcement
 * seams and `filterAppNav` use, so the hub cannot become a second authority
 * that disagrees with the first.
 *
 * These tests read the real snapshot builder, and they hold for every grant
 * combination they are given rather than for one remembered scenario.
 */
describe("getting started does not advertise what it cannot open", () => {
  /** Every href the hub would render, wherever it renders it. */
  const hubHrefs = (snapshot: ReturnType<typeof buildOnboardingSnapshot>) => {
    const hrefs: { href: string; where: string }[] = [];
    for (const stage of snapshot.stages) {
      hrefs.push({ href: stage.href, where: `stage ${stage.id} primary` });
      for (const door of stage.doors) {
        hrefs.push({ href: door.href, where: `stage ${stage.id} door ${door.label}` });
      }
    }
    hrefs.push({ href: snapshot.nextAction.href, where: "next action" });
    for (const step of snapshot.steps) {
      hrefs.push({ href: step.href, where: `setup errand ${step.id}` });
    }
    if (snapshot.arrival) {
      hrefs.push({ href: snapshot.arrival.settingsHref, where: "arrival prefix link" });
    }
    if (snapshot.workedExample.present) {
      hrefs.push({ href: snapshot.workedExample.href, where: "walkthrough" });
      hrefs.push({ href: snapshot.workedExample.projectHref, where: "example project" });
    }
    if (snapshot.workedExample.removalHref) {
      hrefs.push({
        href: snapshot.workedExample.removalHref,
        where: "example removal",
      });
    }
    return hrefs;
  };

  /** A workspace with real rows at every stage, so nothing hides behind a zero. */
  const BUSY_WORKSPACE: OnboardingSignals = {
    workspaceConfigured: true,
    briefCount: 12,
    estimateCount: 9,
    acceptedEstimateCount: 4,
    personCount: 31,
    projectCount: 4,
    callSheetCount: 7,
    shootDayCount: 11,
    wrapPacketCount: 3,
    invoiceCount: 6,
    projectBudgetCount: 4,
    activeMemberCount: 5,
    rateEntryCount: 88,
    estimatorRateCardCount: 88,
    enabledIntegrationCount: 2,
    exampleProjectId: "pe-example-project",
    companyName: "North Bay Film Co",
    documentNumberPrefix: "NBFC",
    tenantStatus: "TRIALING",
    trialEndsAt: "2026-09-01T00:00:00.000Z",
  };

  const forGrants = (held: AppSection[]) =>
    buildOnboardingSnapshot(BUSY_WORKSPACE, null, "MEMBER", held);

  /** Every grant shape worth walking, including one section at a time. */
  const GRANT_CASES: AppSection[][] = [
    [],
    COORDINATOR,
    ["estimates"],
    ["pre_pro"],
    ["wrap"],
    ["financials"],
    ["system"],
    ["production", "financials"],
    [...APP_SECTION_KEYS],
    ...APP_SECTION_KEYS.map((section) => [section]),
  ];

  test("a member with no grants is shown no link they cannot open", () => {
    const snapshot = forGrants([]);

    // The headline property, stated on its own because it is the one the
    // ungated reason promises.
    for (const { href, where } of hubHrefs(snapshot)) {
      assert.equal(
        decidePathAccess(href, asMember([])).allow,
        true,
        `getting started offered ${href} (${where}) to a member who holds nothing`,
      );
    }

    // And with nothing granted there is nothing left of the map to offer, so
    // the page says so rather than rendering an unexplained blank. The action
    // it does offer goes somewhere ungated.
    assert.deepEqual(snapshot.stages, []);
    assert.equal(snapshot.steps.length, 0);
    assert.equal(snapshot.workedExample.present, false);
    assert.equal(snapshot.workedExample.removalHref, null);
    assert.equal(snapshot.arrival, null);
    assert.equal(snapshot.nextAction.stageId, null);
    assert.equal(resolveSection(snapshot.nextAction.href).kind, "ungated");
    assert.ok(snapshot.nextAction.reason.trim().length > 40);
  });

  test("the property holds for every grant shape, not just the empty one", () => {
    for (const held of GRANT_CASES) {
      const snapshot = forGrants(held);
      for (const { href, where } of hubHrefs(snapshot)) {
        assert.equal(
          decidePathAccess(href, asMember(held)).allow,
          true,
          `[${held.join(",") || "no grants"}] offered ${href} (${where})`,
        );
      }
      // There is always somewhere to go, so the page is never a dead end.
      assert.ok(snapshot.nextAction.href.startsWith("/app/"));
    }
  });

  test("a count is printed only where the viewer can read the rows behind it", () => {
    // The second half of the leak, and the half a link filter does not touch.
    // The snapshot IS the response body of /api/app/onboarding, so a count
    // hidden in the component would still have been served.
    //
    // The condition is stated as the AREA's URL rather than as the section that
    // guards it, because a grant is no longer the whole answer: `workspace`
    // sits behind ADMIN_PATHS, so a member holding `system` can open Plan &
    // Billing and still not read the member list. Restating the mapping here
    // would have encoded that difference as a literal and gone stale the next
    // time a path moved. Asking `decidePathAccess` keeps one authority.
    const COUNT_AREAS: Record<
      keyof ReturnType<typeof buildOnboardingSnapshot>["counts"],
      OnboardingDataArea
    > = {
      briefs: "briefs",
      estimates: "estimates",
      acceptedEstimates: "estimates",
      people: "contacts",
      projects: "production",
      callSheets: "production",
      shootDays: "production",
      wrapPackets: "wrap",
      invoices: "money",
      projectBudgets: "money",
      activeMembers: "workspace",
      rateEntries: "estimates",
      enabledIntegrations: "workspace",
    };

    for (const held of GRANT_CASES) {
      const { counts } = forGrants(held);
      const label = held.join(",") || "no grants";
      for (const [key, area] of Object.entries(COUNT_AREAS)) {
        const href = ONBOARDING_DATA_AREAS[area as OnboardingDataArea];
        const value = counts[key as keyof typeof counts];
        if (decidePathAccess(href, asMember(held)).allow) {
          assert.equal(
            typeof value,
            "number",
            `[${label}] can open ${href} and should be told ${key}`,
          );
        } else {
          assert.equal(
            value,
            null,
            `[${label}] was told ${key} without being able to open ${href}`,
          );
        }
      }
    }
  });

  test("a stage the viewer can reach keeps its teaching and loses only the number", () => {
    // The case that argues for filtering over gating. A pre-pro coordinator
    // gets the Pre-pro stage, its door, and its place in the sequence. The call
    // sheets it counts are only ever opened from inside a project, so the total
    // is not theirs and the line is absent rather than reading "No call sheets
    // yet", which would be a claim about the workspace they cannot check.
    const stage = forGrants(["pre_pro"]).stages.find((s) => s.id === "pre_pro");

    assert.ok(stage, "the coordinator must still be shown their own stage");
    assert.equal(stage.count, null, "call sheets are read inside a project");
    assert.equal(stage.reached, false, "a null count is never 'reached'");
    assert.ok(stage.holds.trim().length > 20, "the teaching survives");
    assert.equal(stage.doors.length, 1);
    assert.equal(stage.doors[0].href, "/app/pre-pro");
    assert.ok(stage.entry?.rule.trim(), "the rule is a fact about the product");
    assert.equal(
      stage.entry?.evidence,
      null,
      "the evidence is the project count, which this member does not hold",
    );
  });

  test("an owner reads exactly what they read before the filter existed", () => {
    // The regression guard. Everything above is a subtraction, and the 99% case
    // must subtract nothing. An owner holds every section through the role
    // bypass, so spelling the grants out changes not one field of the page.
    const owner = buildOnboardingSnapshot(BUSY_WORKSPACE, null, "OWNER");

    assert.deepEqual(
      owner,
      buildOnboardingSnapshot(BUSY_WORKSPACE, null, "OWNER", APP_SECTION_KEYS),
      "the role bypass and an explicit full grant are the same page",
    );
    assert.equal(owner.stages.length, 7);
    assert.equal(owner.stages.every((stage) => stage.count !== null), true);
    assert.equal(owner.counts.invoices, 6);
    assert.equal(owner.workedExample.present, true);
    assert.ok(owner.workedExample.removalHref);
    assert.equal(owner.nextAction.stageId, "project");
  });

  test("the arrival note is the workspace owner's to read, not a member's", () => {
    // It is four facts about workspace settings and billing: the trial, the day
    // it ends, the document prefix printed on client paperwork, and a link into
    // /app/system/workspace to change it. A member invited into a brand-new
    // workspace was being handed their employer's billing status and a link
    // that would answer 404.
    const brandNew: OnboardingSignals = {
      ...BUSY_WORKSPACE,
      briefCount: 0,
      estimateCount: 0,
      acceptedEstimateCount: 0,
      projectCount: 0,
    };

    const owner = buildOnboardingSnapshot(brandNew, null, "OWNER");
    assert.ok(owner.arrival, "the person who created the workspace reads it");
    assert.equal(owner.arrival.settingsHref, "/app/system/workspace");

    // `system` is in the list deliberately. The grant opens Plan & Billing, but
    // /app/system/workspace is declared in ADMIN_PATHS, so a member holding the
    // whole section still cannot change the document prefix. The note follows
    // the page it links to, not the section the page happens to live under.
    const REFUSED = [[], ["production"], ["system"], COORDINATOR];
    for (const held of REFUSED as AppSection[][]) {
      assert.equal(
        buildOnboardingSnapshot(brandNew, null, "MEMBER", held).arrival,
        null,
        `[${held.join(",") || "no grants"}] must not be told the trial`,
      );
    }

    // Being able to open that page is what turns it back on, and the role is
    // half of being able to: same grants, one rung up, and the note returns.
    assert.ok(
      buildOnboardingSnapshot(brandNew, null, "ADMIN", ["system"]).arrival,
    );
  });

  test("an owner is never gated by a context that failed to carry grants", () => {
    // ROLE BYPASS, at this seam too. `sections` is optional on the tenant
    // context, and a caller that omits it must not lock an owner out of their
    // own workspace, while a member with the same omission is told nothing.
    assert.equal(
      buildOnboardingSnapshot(BUSY_WORKSPACE, null, "OWNER").stages.length,
      7,
    );
    assert.equal(
      buildOnboardingSnapshot(BUSY_WORKSPACE, null, "ADMIN").stages.length,
      7,
    );
    assert.deepEqual(
      buildOnboardingSnapshot(BUSY_WORKSPACE, null, "MEMBER").stages,
      [],
      "absent grants must read as no grants, never as all of them",
    );
  });
});

/**
 * THE FRONT DOOR MUST OPEN ONTO SOMETHING THE CALLER HOLDS.
 *
 * `/app` is ungated, so every member arrives there, and it redirected all of
 * them to /app/production/projects. app/app/layout.tsx answers 404 for anyone
 * without `production`, so the product's own entry point was a dead end for
 * exactly the memberships section permissions exist to create. It was reachable
 * two ways: dismissing Getting Started, and a failed snapshot read falling
 * through the entry page's catch.
 *
 * The destination is now read from the menu rather than from a fallback list,
 * so a section that changes its nav row changes the landing with it.
 */
describe("the app entry never lands a member on a 404", () => {
  const LANDING_CASES: AppSection[][] = [
    [],
    COORDINATOR,
    ["wrap"],
    ["financials"],
    ["system"],
    ["crew_invoices"],
    ["portal"],
    [...APP_SECTION_KEYS],
    ...APP_SECTION_KEYS.map((section) => [section]),
  ];

  test("every membership is sent somewhere it can open", () => {
    for (const held of LANDING_CASES) {
      const href = firstOpenAppHref(asMember(held));
      assert.equal(
        decidePathAccess(href, asMember(held)).allow,
        true,
        `[${held.join(",") || "no grants"}] would land on ${href}, which it cannot open`,
      );
    }
  });

  test("it prefers a working surface over the tutorial and the password screen", () => {
    // Getting Started is the floor, not the destination: a member who dismissed
    // it asked not to be put back there, and Account is nobody's home page.
    // Both are ungated, which is what `section` being null identifies, so
    // neither needed naming.
    assert.equal(firstOpenAppHref(asMember(["wrap"])), "/app/wrap");
    assert.equal(firstOpenAppHref(asMember(["financials"])), "/app/financials");
    // Settings, not /app/system: the section grant is real, but the system root
    // is declared in ADMIN_PATHS, and the walk lands on what the membership can
    // actually open rather than on the first row its grant names.
    assert.equal(firstOpenAppHref(asMember(["system"])), "/app/settings");
    assert.equal(firstOpenAppHref(asMember(COORDINATOR)), "/app/production/projects");

    // A group hands back its own front page rather than its first child, so a
    // pipeline-only membership lands on the list and not on a blank form.
    assert.equal(firstOpenAppHref(asMember(["pipeline"])), "/app/project-engine");
    assert.equal(firstOpenAppHref(asMember(["crew"])), "/app/crew");

    // And only when there is no working surface at all does the floor apply.
    assert.equal(firstOpenAppHref(asMember([])), "/app/getting-started");
    assert.equal(resolveSection(firstOpenAppHref(asMember([]))).kind, "ungated");
  });

  test("a marked row beats sibling order when the walk has to descend", () => {
    // An estimates-only membership opening /app must land on the list of what
    // it has already priced, not on a paste-your-brief box. The Bids tabs now
    // put Estimates before the three doors anyway; the flag keeps the answer
    // true if that order ever changes back.
    assert.equal(firstOpenAppHref(asMember(["estimates"])), "/app/estimates");

    // The menu itself is untouched: the row keeps its place in the group.
    const projectEngine = APP_NAV.find((item) => item.label === "Bids");
    assert.deepEqual(
      projectEngine?.children?.map((child) => child.label),
      ["Pipeline", "Estimates", "New Job", "AI Estimate", "Price a Brief"],
    );
  });

  test("the landing flag chooses among open rows and can never open one", () => {
    const marked: { href: string; where: string }[] = [];
    const walk = (items: readonly AppNavItem[], where: string) => {
      // At most one per sibling list, or "the landing" names two things.
      assert.ok(
        items.filter((item) => item.landing).length <= 1,
        `${where} marks more than one landing row`,
      );
      for (const item of items) {
        if (item.landing) marked.push({ href: item.href, where });
        if (item.children?.length) walk(item.children, item.label);
      }
    };
    walk(APP_NAV, "top level");

    for (const { href, where } of marked) {
      // A landing row must be section-gated. An ungated one would shadow the
      // Getting Started floor, which is the answer for a membership that holds
      // no working surface at all.
      const section = resolveSection(href);
      assert.equal(section.kind, "gated", `${where} landing ${href} is not gated`);

      // And it is worthless without the grant: holding nothing must not reach
      // it, so the flag orders access rather than conferring it.
      assert.equal(decidePathAccess(href, asMember([])).allow, false);
      assert.notEqual(firstOpenAppHref(asMember([])), href);
    }
  });

  test("the entry page asks before it forwards", () => {
    // Source-level, because the redirect itself cannot be exercised without the
    // Next request runtime. What is pinned is that the Projects landing is
    // CONDITIONAL and that the alternative comes from the nav authority rather
    // than a second hardcoded destination.
    const entry = readFileSync(
      path.join(process.cwd(), "app/app/page.tsx"),
      "utf8",
    );
    assert.match(
      entry,
      /decidePathAccess\("\/app\/production\/projects", authority\)/,
    );
    assert.match(entry, /redirect\(firstOpenAppHref\(authority\)\)/);
    assert.match(
      entry,
      /role: page\.ctx\.role/,
      "the ROLE has to be in the question, or an owner whose grants failed to " +
        "resolve is forwarded somewhere smaller than their own workspace",
    );
  });
});

/**
 * THE THIRD SURFACE ON THE SAME PAGE, FOUND BY LOOKING AT IT.
 *
 * The two blocks above hold the property for the sidebar and for the onboarding
 * snapshot, and both passed while /app/getting-started still offered a member
 * granted nothing four links that answered 404. They were right about what they
 * covered. They covered the hub's own stages, and the page renders more than
 * its stages: `PageGuidance` sits at the top of every workspace surface through
 * AdminPaper, and its exit strip printed "New intake", "AI estimator" and
 * "Estimates" from the same registry for everyone. The workspace name in the
 * sidebar was a hardcoded /app/production/projects, which is the same bug the
 * /app entry had, on the one row of the shell that is on every screen.
 *
 * Both now read the authority the shell already resolved. The tests below are
 * about OFFERS, not access: nothing here can open a page, and the enforcement
 * seams are unchanged.
 */
describe("no surface inside the shell offers a door it cannot open", () => {
  const read = (rel: string) =>
    readFileSync(path.join(process.cwd(), rel), "utf8");

  /** Nothing, one section at a time, and a couple of real combinations. */
  const GRANT_CASES: AppSection[][] = [
    [],
    ["production", "pre_pro"],
    ["production", "financials"],
    [...APP_SECTION_KEYS],
    ...APP_SECTION_KEYS.map((section) => [section]),
  ];

  test("every guidance exit, on every page, for every grant shape", () => {
    // The registry describes the whole product to everyone on purpose: a
    // coordinator should be able to read what Traffic is for. Only the LINKS
    // are filtered, and this walks all of them against all of it.
    for (const topic of GUIDANCE_TOPICS) {
      for (const held of GRANT_CASES) {
        const authority = asMember(held);
        for (const exit of guidanceExits(topic, authority)) {
          assert.equal(
            decidePathAccess(exit.href, authority).allow,
            true,
            `[${held.join(",") || "no grants"}] reading "${topic.title}" was ` +
              `offered ${exit.href} ("${exit.label}"), which it cannot open`,
          );
        }
      }
    }
  });

  test("a membership that holds nothing still gets the two guides", () => {
    // The filter must not empty the strip. Both remaining exits are ungated,
    // which is exactly the point: a member with no grants can still read what
    // the product is, which is why the page is ungated in the first place.
    const topic = GUIDANCE_TOPICS.find((t) => t.id === "getting_started");
    assert.ok(topic, "the one page every member can open must have an entry");
    assert.deepEqual(
      guidanceExits(topic, asMember([])).map((exit) => exit.href),
      ["/app/help", "/app/getting-started"],
      "both are ungated, so the strip keeps them for a membership with nothing",
    );
  });

  test("an owner reads the strip exactly as it was before the filter", () => {
    // The filter must be invisible to the person who holds everything, or it
    // is not a filter, it is a redesign.
    const owner = { role: "OWNER", sections: [...APP_SECTION_KEYS] };
    for (const topic of GUIDANCE_TOPICS) {
      const offered = guidanceExits(topic, owner);
      const everyExit = [
        ...(resolveGuidanceTopic(topic.primaryAction.href)?.id === topic.id
          ? []
          : [topic.primaryAction.href]),
        ...topic.relatedTopicIds
          .map((id) => guidanceTopicById(id)?.primaryAction.href)
          .filter((href): href is string => Boolean(href)),
        "/app/help",
        "/app/getting-started",
      ];
      assert.deepEqual(
        offered.map((exit) => exit.href),
        everyExit,
        `an owner lost an exit on "${topic.title}"`,
      );
    }
  });

  test("no authority published means nothing offered, never everything", () => {
    // The failure mode that matters. A future tree that renders the strip
    // without the provider must go quiet, not open up.
    for (const topic of GUIDANCE_TOPICS) {
      assert.deepEqual(guidanceExits(topic, null), []);
    }
  });

  test("the shell publishes the authority the strip reads", () => {
    // Source-level, because the provider is a client component and what is
    // worth pinning is that the value comes from the shell's already-resolved
    // membership rather than being computed a second time further down.
    const shell = read("components/app/AppShell.tsx");
    assert.match(shell, /MembershipAuthorityProvider/);
    assert.match(
      shell,
      /authority=\{\{ role, sections \}\}/,
      "the provider must publish the same two values the sidebar filters on",
    );
  });

  test("the workspace name leads somewhere this membership can open", () => {
    const brand = read("components/app/AppBrand.tsx");
    assert.match(brand, /firstOpenAppHref\(authority\)/);
    assert.ok(
      !/href="\/app\//.test(brand),
      "a hardcoded destination is how this broke: /app/production/projects is " +
        "a 404 for every membership without production",
    );
  });
});

describe("one authority answers for the nav and for the route guard", () => {
  const read = (rel: string) =>
    readFileSync(path.join(process.cwd(), rel), "utf8");

  test("the page guard reads the role requirement from the same module", () => {
    // Not `page.ctx.role !== "OWNER" && page.ctx.role !== "ADMIN"` spelled out
    // in system-page.ts, which is the second authority this change removed.
    const guard = read("lib/system-page.ts");
    assert.match(guard, /holdsWorkspaceAdmin/);
    assert.match(guard, /from "@\/lib\/section-permissions"/);
    assert.ok(
      !/role\s*!==\s*"(OWNER|ADMIN)"/.test(guard),
      "the guard must not compare role strings itself",
    );
  });

  test("check:sections holds the table and the guards together", () => {
    // Both directions, for pages AND for every exported route handler. This is
    // what makes ADMIN_PATHS an authority rather than a second opinion: it is
    // checked against the guards that actually run, per method, on every build.
    const report = scanAdminGuard(process.cwd());
    assert.deepEqual(
      report.undeclared.map((f) => `${f.method} ${f.url}`),
      [],
      "a handler carrying an admin guard must be declared in ADMIN_PATHS, or " +
        "the seams that read the table believe members can reach it",
    );
    assert.deepEqual(
      report.unenforced.map((f) => `${f.method} ${f.url}`),
      [],
      "a requirement in ADMIN_PATHS must correspond to a guard that runs, or " +
        "the gate refuses members who could previously call it",
    );
    assert.deepEqual(
      report.mismatched.map((f) => `${f.method} ${f.url}`),
      [],
      "an entry that names the wrong ROLE is the same bug in a quieter form: " +
        "the gate and the handler disagree about who gets in",
    );
    assert.deepEqual(report.stale, [], "no ADMIN_PATHS entry matches nothing");
    assert.ok(
      report.guarded.length > 100,
      `the census should see the whole admin surface, saw ${report.guarded.length}`,
    );
  });

  test("the census sees every role requirement the source states", () => {
    /**
     * THE TEST THAT WOULD HAVE CAUGHT THE FIRST CENSUS BEING WRONG.
     *
     * lib/admin-guard-scan.ts recognises role guards by NAME, so it is only as
     * complete as the list of names in it. The first version knew
     * `requireSystemAdmin` and `requireAdminUser` and had never heard of
     * `authorizeRequest`, the one-line wrapper 83 route files actually use. It
     * reported those files as unguarded, ADMIN_PATHS was derived from that, and
     * the write-up that came out of it said DELETE /api/estimates/{id} had no
     * admin guard. It has one.
     *
     * A name list cannot check itself, so this checks it against something the
     * scanner does not control: the literal option text a role guard has to
     * spell out somewhere in the file. Every route whose source says
     * `adminOnly: true` or `ownerOnly: true` must have at least one method the
     * parser attributes to a guard.
     *
     * Its limit, stated so nobody trusts it further than it goes: a NEW wrapper
     * that hides the option text one module away would satisfy this test while
     * the scanner missed it. The test below covers that case from the other
     * end, by deriving the wrappers from lib/ rather than naming them.
     */
    // The names that ARE a guard, plus the option text that makes the other
    // two into one. Both halves come from the scanner's own split, so a seam
    // added there without a matching route is still checked here.
    const stated = new RegExp(
      ["adminOnly:\\s*true", "ownerOnly:\\s*true", "if\\s*\\(\\s*!holdsWorkspaceAdmin\\(", ...ROLE_GUARD_NAMES.always].join("|"),
    );
    const missed: string[] = [];
    const invented: string[] = [];
    for (const { file } of scanSectionGuard(process.cwd()).urls) {
      if (!file.startsWith(path.join("app", "api"))) continue;
      const source = readFileSync(path.join(process.cwd(), file), "utf8");
      const guards = Object.values(adminGuardedMethods(file)).filter(Boolean);
      if (stated.test(source) && guards.length === 0) missed.push(file);
      if (!stated.test(source) && guards.length > 0) invented.push(file);
    }
    assert.deepEqual(
      missed,
      [],
      "these files state a role requirement the parser did not attribute to " +
        "any method, so the table derived from it is missing them",
    );
    assert.deepEqual(
      invented,
      [],
      "and these are the dangerous direction: a guard the parser believes in " +
        "that the file never states, which would refuse real requests",
    );
  });

  test("no helper in lib/ can guard by a route without the scanner knowing it", () => {
    // Derived, not listed. Every exported helper whose body reaches the one
    // function that actually compares a role (`requireAdminUser`, via its
    // adminOnly branch) is a way a route can be guarded, so the scanner has to
    // recognise it by name. This is the check the first census failed: it
    // would have named `authorizeRequest` on the day that wrapper was written.
    const roots = /requireAdminUser\(\s*(?:options|\{[^}]*adminOnly:\s*true)|authorizeRequest\(\s*\{[^}]*adminOnly:\s*true/;
    const wrappers = new Set<string>(["requireAdminUser"]);
    for (const file of [
      "lib/admin-auth.ts",
      "lib/system-access.ts",
      "lib/share-route-handler.ts",
    ]) {
      const source = readFileSync(path.join(process.cwd(), file), "utf8");
      if (!roots.test(source)) continue;
      for (const match of source.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)) {
        wrappers.add(match[1]);
      }
    }
    const recognised: readonly string[] = [
      ...ROLE_GUARD_NAMES.always,
      ...ROLE_GUARD_NAMES.onOption,
    ];
    for (const name of [
      "requireAdminUser",
      "authorizeRequest",
      "requireSystemAdmin",
      "createShareHandlers",
    ]) {
      assert.ok(
        wrappers.has(name),
        `${name} should have been derived from lib/, so the derivation is stale`,
      );
      assert.ok(
        recognised.includes(name),
        `${name} can guard a route but lib/admin-guard-scan.ts does not know it`,
      );
    }
  });

  test("all four ways this codebase asks for a role are recognised", () => {
    // One case per seam, read off the tree rather than described, so a seam
    // cannot be deleted from the scanner without a named test going red.
    assert.deepEqual(
      adminGuardedMethods("app/api/estimates/[id]/view-token/route.ts"),
      { POST: "admin", DELETE: "admin" },
      "authorizeRequest({ adminOnly: true }) is a guard",
    );
    assert.deepEqual(
      adminGuardedMethods("app/api/estimates/[id]/share/route.ts"),
      { GET: "admin", POST: "admin", DELETE: "admin" },
      "createShareHandlers guards inside the factory, one module away",
    );
    assert.deepEqual(
      adminGuardedMethods("app/api/system/users/[id]/route.ts"),
      { PATCH: "owner", DELETE: "owner" },
      "ownerOnly is a stronger requirement, not the same one",
    );
    // And the shape that asks only for a session is NOT a role guard.
    assert.equal(
      adminGuardedMethods("app/api/app/users/route.ts").GET,
      null,
      "requireAdminUser() with no options only proves someone is signed in",
    );
  });

  test("a granted section carries the ORDINARY WORK of the area it was granted", () => {
    /**
     * The rule the /api entries express. It started as "reads follow the
     * section, writes need the role", which fixed the reads and left the
     * absurdity behind it: a member granted `shoot` could open the DPR and not
     * log a meal break on it. Creating a record in your own area, and
     * correcting it, is now the section's. Four things keep the role and each
     * has its own test below.
     */
    const cases = [
      ["wrap", "/api/wrap/open-issues"],
      ["wrap", "/api/wrap/collections/abc"],
      ["wrap", "/api/wrap/vendor-closeouts"],
      ["shoot", "/api/traffic/versions"],
      ["shoot", "/api/traffic/qc-passes/abc"],
      ["shoot", "/api/shoot/dprs/abc/meal-events"],
      ["pipeline", "/api/scope-engine/briefs"],
      ["pre_pro", "/api/pre-pro/deal-memos"],
      ["resources", "/api/gear/items/abc"],
      ["estimates", "/api/estimates/abc/items"],
    ] as const;
    for (const [section, url] of cases) {
      const held = asMember([section]);
      for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
        assert.equal(
          decidePathAccess(url, held, method).allow,
          true,
          `a member granted ${section} must be able to ${method} ${url}`,
        );
      }
      // And the section is still the gate: not holding it refuses all of it.
      assert.equal(decidePathAccess(url, asMember([]), "GET").allow, false);
      assert.equal(decidePathAccess(url, asMember([]), "POST").allow, false);
    }
  });

  test("the person running the day is not an administrator, and no longer has to be", () => {
    // The case that decided the whole sweep, end to end. A member holding
    // `production` opens the project's shoot tab, because that is where the tab
    // lives, and the DPR routes behind it answer.
    const runner = asMember(["production"]);
    for (const url of [
      "/api/shoot/dprs",
      "/api/shoot/dprs/abc/meal-events",
      "/api/shoot/dprs/abc/company-moves",
      "/api/shoot/dprs/abc/wrap",
      "/api/shoot/hot-costs",
      "/api/shoot/set-issues",
    ]) {
      assert.equal(
        decidePathAccess("/app/production/projects/x/shoot/dprs/y", runner).allow,
        true,
        "they can open the tab",
      );
      assert.equal(
        decidePathAccess(url, runner, "POST").allow,
        true,
        `and POST ${url}, which is the tab's whole purpose`,
      );
    }
    // What they still cannot do is the sign-off at the end of it.
    assert.equal(
      decidePathAccess("/api/traffic/versions/abc/advance", runner, "POST").allow,
      false,
    );
    assert.equal(
      decidePathAccess("/api/wrap/projects/abc/close", runner, "POST").allow,
      false,
    );
  });

  test("the share link is not a read the section carries", () => {
    // The token in a share record is what lets someone with NO account see the
    // scope, so reading it stayed with the role when the rest of the subtree
    // moved. createShareHandlers guards its GET for exactly this reason.
    assert.equal(
      decidePathAccess("/api/scope-engine/briefs/abc/share", asMember(["pipeline"]), "GET")
        .allow,
      false,
    );
    assert.equal(
      resolveAdminPath("/api/scope-engine/briefs/abc/share", "GET").required,
      true,
    );
  });

  test("the shoot day belongs to whoever is running it, from either grant", () => {
    // What this used to record instead: /api/shoot kept admin reads, because
    // it is section `shoot` while every page calling it is section
    // `production`, so the section refused those pages before the role was
    // consulted and moving the reads would have repaired nothing. Both halves
    // are answered now. The role is gone, and SHARED_PATHS carries the tab.
    assert.equal(resolveAdminPath("/api/shoot/dprs", "GET").required, false);
    assert.equal(resolveAdminPath("/api/shoot/dprs", "POST").required, false);
    assert.equal(
      (resolveSection("/api/shoot/dprs") as { section: string }).section,
      "shoot",
      "the classification was always right and did not move",
    );
    assert.equal(
      (resolveSection("/app/production/projects/x/shoot/dprs/y") as { section: string })
        .section,
      "production",
      "nor did the page's",
    );
    // So both grants reach it, by different routes through the same tables.
    assert.equal(decidePathAccess("/api/shoot/dprs", asMember(["shoot"]), "POST").allow, true);
    assert.equal(
      decidePathAccess("/api/shoot/dprs", asMember(["production"]), "POST").allow,
      true,
    );
    assert.equal(decidePathAccess("/api/shoot/dprs", asMember(["crm"]), "POST").allow, false);
  });

  test("no page calls a route its own section cannot reach", () => {
    /**
     * The mismatch one layer past the role. A page is classified `documents`,
     * a member granted `documents` opens it, and the project picker on it calls
     * /api/production/projects, which is `production`. Both classifications are
     * defensible; the screen is still broken and the 403 explains nothing.
     *
     * 38 of these existed. SHARED_PATHS records the extra callers rather than
     * reclassifying either end, because both ends are real.
     */
    const report = scanPageFetches(process.cwd());
    assert.deepEqual(
      report.refused.map((f) => `${f.page}  ${f.call}`),
      [],
      "each of these is a member who can open the page and not use it",
    );
    assert.deepEqual(
      report.stale.map((entry) => entry.prefix),
      [],
      "a shared grant whose caller is gone is a permission nobody can account for",
    );
    assert.ok(
      report.calls.length > 400,
      `the scan should see the app's fetches, saw ${report.calls.length}`,
    );
  });

  test("a shared grant is narrow: the named methods, the named sections", () => {
    // /api/production/projects is `production`. `documents` may READ it, for
    // the picker on a new document, and that is the whole grant.
    const filer = asMember(["documents"]);
    assert.equal(decidePathAccess("/api/production/projects", filer, "GET").allow, true);
    assert.equal(decidePathAccess("/api/production/projects/abc", filer, "GET").allow, true);
    assert.equal(
      decidePathAccess("/api/production/projects", filer, "POST").allow,
      false,
      "reading the project list is not permission to create one",
    );
    assert.equal(
      decidePathAccess("/api/production/projects/abc/members", filer, "GET").allow,
      false,
      "and the EXACT flag keeps the grant off the project's own children",
    );
    // A section nobody named gets nothing.
    assert.equal(
      decidePathAccess("/api/production/projects", asMember(["crew"]), "GET").allow,
      false,
    );
    // The owning section is unaffected either way.
    assert.equal(
      decidePathAccess("/api/production/projects", asMember(["production"]), "POST").allow,
      true,
    );
  });

  test("every SHARED_PATHS row names sections, methods worth naming, and a reason", () => {
    for (const entry of SHARED_PATHS) {
      assert.ok(entry.sections.length > 0, `${entry.prefix} grants nobody`);
      for (const section of entry.sections) {
        assert.ok(
          APP_SECTION_KEYS.includes(section),
          `${entry.prefix} names ${section}, which is not a section`,
        );
        // A row that hands a section its own path is noise that will outlive
        // whoever wrote it.
        const owner = resolveSection(entry.prefix.split("*")[0].replace(/\/$/, ""));
        if (owner.kind === "gated") {
          assert.notEqual(
            section,
            owner.section,
            `${entry.prefix} already belongs to ${section}`,
          );
        }
      }
      assert.ok(
        entry.reason.trim().length > 10,
        `${entry.prefix} needs a real reason, not a placeholder`,
      );
    }
  });

  test("the two workspace lookups are ungated, not shared", () => {
    // A picker of the workspace's own member names, and the workspace's own
    // logo. Both were classified `system`, which refused the only pages that
    // call them, and neither has ever carried an admin guard. The shell prints
    // both already, so a shared grant per calling section would be ceremony.
    for (const url of ["/api/app/users", "/api/admin/tenant/branding"]) {
      assert.equal(resolveSection(url).kind, "ungated", url);
      assert.equal(decidePathAccess(url, asMember([]), "GET").allow, true, url);
    }
    // The rest of /api/admin is untouched.
    assert.equal(decidePathAccess("/api/admin/integrations", asMember([]), "GET").allow, false);
  });

  test("every grantable section opens at least one page", () => {
    // The floor under the whole vocabulary. A section that opens nothing is a
    // checkbox on the Users screen that promises a workspace owner something
    // and delivers a member nothing, which is the sidebar bug in its purest
    // form: an offer with no door behind it.
    const pages = scanSectionGuard(process.cwd())
      .urls.filter((entry) => entry.file.endsWith("page.tsx"))
      .map((entry) => entry.url);
    for (const section of APP_SECTION_KEYS) {
      const holder = asMember([section]);
      const opens = pages.filter((url) => {
        const owner = resolveSection(url);
        return (
          owner.kind === "gated" &&
          owner.section === section &&
          decidePathAccess(url, holder).allow
        );
      });
      assert.ok(
        opens.length > 0,
        `granting \`${section}\` opens no page at all`,
      );
    }
  });

  test("`shoot` is the traffic desk, and its summary says so", () => {
    /**
     * WHAT `shoot` MEANS, pinned so the answer does not drift back into its
     * name. It is delivery traffic plus the shoot-day record. The traffic half
     * has ten pages of its own; the shoot-day half has none outside a project,
     * because a project tab is `production` by the same rule that puts the
     * pre-pro and wrap tabs there.
     */
    const pages = scanSectionGuard(process.cwd())
      .urls.filter((entry) => entry.file.endsWith("page.tsx"))
      .map((entry) => entry.url)
      .filter((url) => {
        const owner = resolveSection(url);
        return owner.kind === "gated" && owner.section === "shoot";
      });
    assert.ok(pages.length >= 10, `shoot should own the traffic desk, owns ${pages.length}`);
    assert.ok(
      pages.every((url) => url.startsWith("/app/traffic")),
      `every page this grant opens is the traffic desk: ${pages.join(", ")}`,
    );
    // The shoot-day screens are project tabs, and stay `production`.
    assert.equal(
      (resolveSection("/app/production/projects/x/shoot/dprs") as { section: string })
        .section,
      "production",
    );
    // The summary is what the owner reads while granting it, so it has to name
    // the second grant those screens also need.
    const shoot = APP_SECTIONS.find((entry) => entry.key === "shoot");
    assert.ok(shoot);
    assert.match(shoot.summary, /^Post:/);
    assert.match(
      shoot.summary,
      /inside a project|need Projects/i,
      "a grant that does not reach the shoot-day screens must not imply it does",
    );
  });

  test("the shoot tabs write and never read, which is why a shared row was needed", () => {
    // Load-bearing for the SHARED_PATHS row above it. The tabs render the day
    // from Prisma server-side and use the API only to write, so while writes
    // were the role's there was nothing for a section grant to open and the
    // row would have been reported stale. Every one of these is now a call the
    // `production` grant has to carry, which is what the row does.
    const calls = scanPageFetches(process.cwd()).calls.filter((call) =>
      call.url.startsWith("/api/shoot"),
    );
    assert.ok(calls.length > 0, "the shoot tabs should still call their API");
    assert.deepEqual(
      [...new Set(calls.filter((call) => call.method === "GET").map((c) => c.url))],
      [],
      "a GET here would mean a read that never needed the row",
    );
  });

  test("a guard named in a comment is not read as a guard that runs", () => {
    // app/app/account/page.tsx explains the redirect in prose. It is where the
    // redirect LANDS, so requiring an administrator there would lock every
    // member out of their own password screen.
    assert.equal(resolveAdminPath("/app/account").required, false);
    assert.equal(decidePathAccess("/app/account", asMember([])).allow, true);
  });

  test("every role that survived is one of the five the policy names", () => {
    /**
     * The policy, as a rule a future entry has to pass rather than a paragraph
     * a future author has to have read. The convention this replaced was "every
     * write is an administrator's", applied one route at a time until 322
     * handlers carried it. What is left is five kinds of thing.
     */
    const RULES: readonly { why: string; test: RegExp }[] = [
      {
        why: "changes the workspace itself",
        test: /^\/api\/(system|admin\/(integrations|import|network-resources|contacts))(\/|$)|^\/api\/production\/projects\/\*\/members$/,
      },
      {
        why: "approves money or moves it",
        test: /^\/api\/(purchase-orders|crew-invoices|finance\/|admin\/(burden-profile|cash-position|quickbooks))|\/(approve|reject|waive|advance|verify|reopen|close|override|buy|rates|invoice-status|phase-gate|quickbooks)$/,
      },
      {
        why: "leaves the workspace",
        // The blog entries name one authoring surface each rather than the
        // whole /api/blog namespace, because the namespace also holds the two
        // routes a reader calls with no session: subscribe and unsubscribe.
        test: /\/(share|send|view-token|email|messages|send-options|drip-pause|sales-expansion|sales-playbook)$|^\/api\/(blog\/(posts|notify|social)|sales-force)$/,
      },
      { why: "tax and identity detail", test: /^\/api\/pre-pro\/startwork$/ },
      {
        why: "preserves exact donor admin-only operational routes",
        test: /^\/api\/(admin\/estimates\/pending-responses-count|traffic\/(expiration-events|uploads|localizations\/\*\/file|packages\/\*\/file)|preferred-rates|pre-pro\/(payroll|holds(?:\/\*)?)|production\/projects\/\*\/assistant\/draft-action|vendor-commitments(?:\/\*(?:\/(?:status|cancel))?)?|vendor-invoices\/\*|vendor-quotes(?:\/\*(?:\/(?:status|expire|convert))?)?)$/,
      },
    ];

    const byRule = new Map<string, string[]>(RULES.map((r) => [r.why, []]));
    const unexplained: string[] = [];
    for (const entry of ADMIN_PATHS) {
      if (!entry.prefix.startsWith("/api/")) continue; // pages are gated by URL
      const rule = RULES.find((r) => r.test.test(entry.prefix));
      if (rule) byRule.get(rule.why)!.push(entry.prefix);
      else unexplained.push(entry.prefix);
    }

    assert.deepEqual(
      unexplained,
      [],
      "these keep the role for a reason the policy does not name. Either they " +
        "are ordinary work of their section and the entry should go, or the " +
        "policy has another rule and both this test and the note above " +
        "ADMIN_PATHS need it written down.",
    );
    for (const [why, matched] of byRule) {
      assert.ok(matched.length > 0, `no entry is left for "${why}"`);
    }
  });

  test("the ordinary work of a section is not in the table at all", () => {
    // The other direction, and the one that would rot silently. Adding
    // `{ adminOnly: true }` back to a collection handler is a one-line change
    // that check:sections would then demand a matching entry for, and the
    // entry would look as reasonable as the 191 that were removed.
    const ORDINARY = [
      "/api/shoot/dprs",
      "/api/shoot/hot-costs",
      "/api/shoot/set-issues",
      "/api/traffic/versions",
      "/api/traffic/qc-passes",
      "/api/traffic/legal-copy",
      "/api/wrap/open-issues",
      "/api/wrap/collections",
      "/api/wrap/packets",
      "/api/pre-pro/deal-memos",
      "/api/pre-pro/coi-records",
      "/api/gear/items",
      "/api/estimates",
      "/api/scope-engine/briefs",
      "/api/people/contacts",
      "/api/people/crew",
      "/api/people/opportunities",
      "/api/change-orders",
      "/api/library/documents",
      "/api/rate-cards",
    ];
    for (const url of ORDINARY) {
      for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
        const admin = resolveAdminPath(url, method);
        assert.equal(
          admin.required,
          false,
          `${method} ${url} went back to needing a role: ${
            admin.required ? admin.reason : ""
          }`,
        );
      }
    }
  });

  test("the role requirement only ever shrank, and is pinned so it cannot grow by accident", () => {
    // 322 handlers carried a role guard before this change and 131 did after.
    // The sweep was applied as a FILTER over the guarded set, never as a rule
    // that could match something new, which is what makes "no member lost
    // access" a property rather than a hope. The number is pinned for the same
    // reason tests/platform/app-nav.ts pins the menu: a change to it should be
    // something someone did on purpose and wrote down.
    //
    // 131 -> 111 when PR #199 removed Sales Force. Every one of the 20 is a
    // DELETED file under app/api/sales-force plus the page itself, and nothing
    // was newly guarded, so the count fell for the one reason the message
    // below anticipates: the code the entries described is gone.
    //
    // 111 -> 112 with POST /api/wrap/projects/[id]/reopen. It is the exact
    // inverse of the close endpoint directly above it in ADMIN_PATHS and
    // rewrites the same four fields, so it answers to the same bar. One new
    // guard, on a handler that did not exist before, and no member lost access
    // to anything they previously had.
    //
    // 112 -> 113 with POST /api/blog/posts, the create half of the blog. The
    // ADMIN_PATHS entry it answers to already existed and already named POST:
    // publishing and deleting a post were guarded there, and writing one is
    // the same authority over the same public surface. The handler is new, so
    // nobody held access to it before, and the sibling PATCH beside it kept
    // the guard it had.
    //
    // 113 -> 116 with GET, POST and DELETE on
    // /api/admin/integrations/stripe-connect: the workspace's connected Stripe
    // account, which is where a client's deposit lands. Three new handlers, on
    // a surface that did not exist before, so no member lost access to
    // anything. They answer to the system-admin bar for the reason the rest of
    // /api/admin/integrations does, pointing the company's incoming money at
    // a bank account is the same class of decision as connecting QuickBooks,
    // and higher stakes than either. The ADMIN_PATHS entry they match is the
    // existing /api/admin/integrations one.
    //
    // 151 -> 152 with POST /api/admin/quickbooks/sync/client-payments, which
    // reads exported client invoices back from QuickBooks and files what the
    // client paid there as a receipt here. A new handler, so no member lost
    // access, and it answers to the existing /api/admin/quickbooks entry for
    // the reason its crew-payments sibling does: it writes money records.
    //
    // 152 -> 150 when the Rentals business was removed. POST
    // /api/rentals/shipments/[shipmentId]/rates and POST
    // /api/rentals/shipments/[shipmentId]/buy are deleted files; nothing was
    // newly guarded, and the two ADMIN_PATHS entries that matched them are
    // gone too.
    //
    // 150 -> 152 with GET and POST on
    // /api/system/integrations/[id]/picker: the Google Drive Picker token and
    // the files the workspace chose in it. New handlers on a new surface, so
    // no member lost access; they answer to the existing
    // /api/system/integrations entry, because the token they hand back is the
    // workspace Google connection itself.
    //
    // 152 -> 157 with GET and POST on /api/admin/integrations/webhooks, PATCH
    // and DELETE on its [id], and POST on [id]/test: the workspace's outgoing
    // webhook and Slack destinations. New handlers on a new surface, so no
    // member lost access. They answer to the existing /api/admin/integrations
    // entry because a destination receives invoice, payment and project facts
    // as they happen, which is the same class of decision as connecting
    // QuickBooks: choosing where the company's financial activity is sent.
    //
    // 157 -> 162 with the Saturation import: GET, POST and DELETE on
    // /api/admin/integrations/saturation (status, save the workspace's
    // Saturation API token, drop it), GET .../saturation/projects and POST
    // .../saturation/import. New handlers on a new surface, so no member lost
    // access. They answer to the existing /api/admin/integrations entry for the
    // reason stripe-connect does: storing a third-party credential and creating
    // a budgeted project from it is a workspace-admin decision.
    //
    // 162 -> 165 with GET and POST on /api/admin/integrations/api-tokens and
    // DELETE on its [id]: the workspace API tokens that open Production
    // Engine's MCP server. New handlers on a new surface, so no member lost
    // access. They answer to the existing /api/admin/integrations entry
    // because a token reads the whole workspace's finances as the admin who
    // made it, which is the same class of decision as connecting QuickBooks.
    //
    // 165 -> 166 with Sign in with Saturation: POST on
    // /api/admin/integrations/saturation (paste an API token) is gone, and GET
    // on .../saturation/oauth/start and .../saturation/oauth/callback replace
    // it. Same surface, same /api/admin/integrations entry, so no member
    // gained or lost access: connecting Saturation is still a workspace-admin
    // decision, it just happens on Saturation's own sign-in page now.
    //
    // 166 -> 167 with POST /api/system/workspace/brand-import: read a brand
    // off the workspace's website and hand it back for the settings form to
    // stage. A new handler, so no member lost access. It answers to the
    // existing /api/system/workspace entry for the reason its logo-upload
    // sibling does: it changes the workspace identity every document carries.
    //
    // 167 -> 172 with Plaid bank feeds: GET on /api/admin/integrations/plaid,
    // POST on .../plaid/link-token, .../plaid/exchange and .../plaid/sync, and
    // DELETE on .../plaid/[itemId]. New handlers on a new surface, so no member
    // lost access. They answer to the existing /api/admin/integrations entry
    // because connecting the company bank account exposes every balance and
    // transaction, which is the same class of decision as connecting
    // QuickBooks. Read-only: none of them moves money.
    //
    // 172 -> 173 with POST /api/vendor-invoices/[id]/quickbooks: push a
    // vendor invoice to QuickBooks as a Bill, delete that Bill, or pull its
    // paid status back. A new handler, so no member lost access. It answers
    // to a new entry rather than the existing /api/vendor-invoices/* one
    // (which does not cover POST) because it moves money outside this
    // workspace, the same class of decision as approving a purchase order.
    //
    // 173 -> 179 with Google Sheets: GET and DELETE on
    // /api/admin/integrations/google-sheets (status, stop syncing), POST on
    // .../workbook, .../sync, .../import/preview and .../import. New handlers
    // on a new surface, so no member lost access. They answer to the existing
    // /api/admin/integrations entry because the workbook copies the whole
    // workspace's finances into a Google account and the import writes the
    // directory and budgets, the same class of decision as connecting
    // QuickBooks.
    //
    // 179 -> 187 with the bank feed in the money areas: POST on
    // /api/admin/integrations/plaid/[itemId] (sync after Reconnect), GET and
    // POST on .../plaid/rules, DELETE on .../plaid/rules/[ruleId], GET and PUT
    // on .../plaid/settings, and POST and DELETE on
    // /api/crew-invoices/[id]/bank-payment. New handlers, so no member lost
    // access. The integrations ones answer to the existing
    // /api/admin/integrations entry (settings has its own, since its GET and
    // PUT are both admin): merchant rules and alert levels shape what the
    // whole workspace is told about its bank. The crew one is marking a crew
    // bill paid, the decision the existing /api/crew-invoices PATCH entry
    // already reserves for an administrator. Read-only: none moves money.
    //
    // 187 -> 190 with connecting an AI assistant by sign-in: POST on
    // /api/admin/integrations/oauth/approve (the Allow button), GET on
    // .../oauth/connections and DELETE on .../oauth/connections/[id]. New
    // handlers, so no member lost access. They answer to the existing
    // /api/admin/integrations entry because an approved connection reads the
    // whole workspace's money, the same bar the workspace API tokens it
    // replaces already required.
    const report = scanAdminGuard(process.cwd());
    assert.equal(
      report.guarded.length,
      190,
      "if this rose, a new guard was added: check it against the four rules " +
        "above and, if it belongs, add the ADMIN_PATHS entry and update this " +
        "count with the reason. If it fell, the entry it matched should go too.",
    );
  });

  test("every ADMIN_PATHS entry states a reason", () => {
    for (const entry of ADMIN_PATHS) {
      assert.ok(
        entry.reason.trim().length > 10,
        `${entry.prefix} needs a real reason, not a placeholder`,
      );
    }
  });

  test("the /app/system entry is exact, so it cannot claim the status probe", () => {
    // As a prefix it would demand a guard on app/app/system/status-probe,
    // which carries none and renders no tenant data.
    assert.equal(resolveAdminPath("/app/system").required, true);
    assert.equal(resolveAdminPath("/app/system/status-probe").required, false);
  });

  test("an owner can open every path in the table, which is what makes the route fast path safe", () => {
    // lib/route-tenant.ts skips the decision entirely for an owner. That is
    // only correct while this holds, so it is pinned rather than assumed, for
    // every entry AND every method it names.
    for (const entry of ADMIN_PATHS) {
      // `*` stands for a real id at runtime; any value exercises the pattern.
      const url = entry.prefix.replace(/\*/g, "x");
      for (const method of entry.methods ?? ["GET"]) {
        assert.equal(
          decidePathAccess(url, { role: "OWNER", sections: [] }, method).allow,
          true,
          `an owner must not be refused ${method} ${url}, even with no grants`,
        );
      }
    }
    for (const role of ["ADMIN", "MEMBER", "FIELD_PRODUCER", "owner", "", null, undefined]) {
      assert.equal(
        holdsWorkspaceOwner(role),
        false,
        `${String(role)} must not hold workspace owner`,
      );
    }
  });

  test("an administrator can open every admin-LEVEL path, and only those", () => {
    // The other half of the same guarantee, and the reason the two seams no
    // longer ask the same predicate: an admin satisfies every entry except the
    // ones that name an owner, so /api/system/users/{id} is the one place the
    // route gate now refuses them.
    for (const role of ["OWNER", "ADMIN"]) assert.equal(holdsWorkspaceAdmin(role), true);
    for (const entry of ADMIN_PATHS) {
      const url = entry.prefix.replace(/\*/g, "x");
      const expected = entry.level !== "owner";
      for (const method of entry.methods ?? ["GET"]) {
        assert.equal(
          decidePathAccess(url, { role: "ADMIN", sections: [] }, method).allow,
          expected,
          `ADMIN on ${method} ${url}`,
        );
      }
    }
    assert.equal(
      decidePathAccess("/api/system/users/x", { role: "ADMIN", sections: [] }, "DELETE")
        .refusedBy,
      "workspaceOwner",
      "and the refusal names the role that was missing, not the section",
    );
    for (const role of ["MEMBER", "FIELD_PRODUCER", "owner", "", null, undefined]) {
      assert.equal(
        holdsWorkspaceAdmin(role),
        false,
        `${String(role)} must not hold workspace admin`,
      );
    }
  });

  test("no PAGE requires an owner, which is what makes the layout fast path safe", () => {
    // app/app/layout.tsx still skips the decision for any administrator. That
    // is exactly true only while every page-level entry is satisfied by one.
    // The day someone adds an owner-only page, this fails here rather than
    // silently letting admins into it.
    for (const entry of ADMIN_PATHS) {
      if (!entry.prefix.startsWith("/app")) continue;
      assert.notEqual(
        entry.level,
        "owner",
        `${entry.prefix} needs an owner, so the layout must stop fast-pathing admins`,
      );
    }
  });

  test("the role requirement is per method, not per URL", () => {
    // The property that decided the shape of the table, on the URL that shows
    // it most plainly. A crew invoice is submitted, read and withdrawn by
    // whoever holds `crew_invoices`; PATCH is how one gets APPROVED, and that
    // is somebody else's call. A path-only table would have had to pick one of
    // those answers for the whole URL.
    const clerk = asMember(["crew_invoices"]);
    for (const [method, expected] of [
      ["GET", true],
      ["POST", true],
      ["PATCH", false],
      ["DELETE", true],
    ] as const) {
      assert.equal(
        decidePathAccess("/api/crew-invoices", clerk, method).allow,
        expected,
        `${method} /api/crew-invoices`,
      );
    }
    // And on one invoice, not just the collection.
    assert.equal(
      decidePathAccess("/api/crew-invoices/abc", clerk, "GET").allow,
      true,
    );
    assert.equal(
      decidePathAccess("/api/crew-invoices/abc", clerk, "PATCH").allow,
      false,
    );
    // An administrator is refused none of it.
    const admin = { role: "ADMIN", sections: [] as AppSection[] };
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      assert.equal(
        decidePathAccess("/api/crew-invoices", admin, method).allow,
        true,
        `an admin must not be refused ${method}`,
      );
    }
  });

  test("a method not named by the winning entry is not admin work", () => {
    // The entry decides both ways. A broader entry higher up the tree does not
    // get to re-impose a requirement the more specific one left out.
    assert.equal(resolveAdminPath("/api/crew-invoices/abc", "GET").required, false);
    assert.equal(resolveAdminPath("/api/crew-invoices/abc", "PATCH").required, true);
    // /api/system/users is EXACT and names GET, so the owner-only entry on the
    // user below it does not reach up, and POST on the collection is refused by
    // nothing here (there is no such handler; the point is that the table does
    // not invent one).
    assert.equal(resolveAdminPath("/api/system/users", "GET").required, true);
    assert.equal(resolveAdminPath("/api/system/users", "POST").required, false);
    const removal = resolveAdminPath("/api/system/users/abc", "DELETE");
    assert.equal(removal.required && removal.level, "owner");
  });

  test("the more specific row decides, and `exact` is how a row stops at itself", () => {
    // patternScore is depth first, literals second, so a longer prefix always
    // wins and a literal beats a wildcard at the same depth. The live pair is
    // the crew rows: the collection is a picker three sections need to read,
    // one crew member's record belongs to the crew desk that maintains it.
    const filer = asMember(["documents"]);
    assert.equal(
      decidePathAccess("/api/people/crew", filer, "GET").allow,
      true,
      "the picker on a new document",
    );
    assert.equal(
      decidePathAccess("/api/people/crew/abc", filer, "GET").allow,
      false,
      "and the exact flag is what stops that grant reaching one person's record",
    );
    assert.equal(
      decidePathAccess("/api/people/crew/abc", asMember(["crew"]), "PATCH").allow,
      true,
    );
    // The same-depth literal-over-wildcard tiebreak has no collision left in
    // any of the four tables, so it is carried by patternScore rather than
    // shown here. It stays because it mirrors Next.js routing: a sibling
    // literal route added tomorrow must not be claimed by its [id] neighbour.
    // The public marketing demo is the case that made it matter.
    assert.equal(resolveSection("/api/estimates/ai").kind, "ungated");
    assert.equal(
      decidePathAccess("/api/estimates/ai", asMember([]), "POST").allow,
      true,
      "the public estimator demo must not be swept up by an estimates entry",
    );
  });

  test("methods are matched case-insensitively", () => {
    assert.equal(resolveAdminPath("/api/crew-invoices", "patch").required, true);
    assert.equal(resolveAdminPath("/api/crew-invoices", "get").required, false);
  });

  test("the decision says WHICH requirement refused", () => {
    // The route wrapper tells a member holding the section that the action
    // needs an admin, rather than telling them they lack a section they have.
    const holder = asMember(["crew_invoices"]);
    assert.equal(
      decidePathAccess("/api/crew-invoices", holder, "PATCH").refusedBy,
      "workspaceAdmin",
    );
    assert.equal(
      decidePathAccess("/api/crew-invoices", asMember([]), "PATCH").refusedBy,
      "section",
      "no section is the broader refusal and is reported first",
    );
    assert.equal(
      decidePathAccess("/api/nope", asMember([]), "GET").refusedBy,
      "classification",
    );
    assert.equal(
      decidePathAccess("/api/crew-invoices", holder, "GET").refusedBy,
      null,
    );
  });

  test("the route wrapper asks with the method and names the right refusal", () => {
    const wrapper = read("lib/route-tenant.ts");
    assert.match(wrapper, /requestMethod\(args\)/);
    assert.match(
      wrapper,
      /refusedBy === "workspaceAdmin"/,
      "the 403 body must distinguish a missing role from a missing section",
    );
    assert.match(
      wrapper,
      /This action needs a workspace owner or admin\./,
      "and say something a member can act on",
    );
    // A request shape with no readable method must deny rather than skip the
    // role half: naming a method no entry lists would silently pass.
    assert.match(wrapper, /!decision\.allow \|\| !method/);
  });

  test("an unclassified URL is denied even to an administrator", () => {
    // Ordering: the classification check runs before either authority, so the
    // role bypass cannot open a URL nobody wrote down.
    assert.equal(
      decidePathAccess("/app/payroll-secrets", {
        role: "OWNER",
        sections: [...APP_SECTION_KEYS],
      }).allow,
      false,
    );
  });

  test("the shell hands the sidebar the role in its persisted case", () => {
    // A lowercased display copy is not an administrator to
    // `holdsWorkspaceAdmin`, deliberately, since an unrecognised role must
    // deny, so lowercasing here would silently strip every admin row from an
    // owner's own menu. The two places that print it lowercase it themselves.
    const layout = read("app/app/layout.tsx");
    assert.ok(
      !/role=\{[^}]*toLowerCase/.test(layout),
      "app/app/layout.tsx must pass the raw role to AppShell",
    );
    const nav = read("components/app/AppNav.tsx");
    assert.match(nav, /sidebarRows\(\s*[\s\S]*?\{\s*role,\s*sections\s*\}/);
    for (const file of [
      "components/app/AppSidebar.tsx",
      "components/app/AppDrawer.tsx",
    ]) {
      assert.match(read(file), /role=\{role\}/, `${file} must forward the role`);
    }
  });
});

describe("the build gate generalizes", () => {
  test("the repository is currently clean", () => {
    const report = scanSectionGuard(process.cwd());
    assert.deepEqual(
      report.unclassified.map((f) => f.file),
      [],
      "every page and route URL must be classified",
    );
    assert.deepEqual(
      report.unenforced.map((f) => f.file),
      [],
      "every gated API route must carry an enforcement seam",
    );
    assert.deepEqual(report.staleEntries, [], "no stale path entries");
    assert.deepEqual(
      report.misdeclared.map((f) => `${f.file} ${f.url}`),
      [],
      "no route may declare a section its URL does not resolve to",
    );
    assert.ok(report.urls.length > 500, "the scan should see the whole app");
  });

  test("file paths map to the URLs they serve", () => {
    assert.equal(urlForAppFile("app/app/financials/page.tsx"), "/app/financials");
    assert.equal(
      urlForAppFile("app/api/production/callsheets/[id]/route.ts"),
      "/api/production/callsheets/_",
    );
    assert.equal(urlForAppFile("app/app/(marketing)/x/page.tsx"), "/app/x");
    assert.equal(urlForAppFile("app/app/financials/error.tsx"), null);
  });

  test("a route declaring the wrong section would be reported", () => {
    // The bug this catches shipped once: /api/app/intake required "pipeline"
    // while the page that posts to it needed "estimates". A fixture rather
    // than a resolveSection assertion, because the finding comes from reading
    // the route's source, which only the scanner does.
    const root = mkdtempSync(path.join(tmpdir(), "pe-section-guard-"));
    try {
      const dir = path.join(root, "app", "api", "estimates", "fixture");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, "route.ts"),
        `import { requireSection } from "@/lib/section-access";\n` +
          `export async function POST() {\n` +
          `  const denied = await requireSection("crm");\n` +
          `  return denied ?? Response.json({});\n` +
          `}\n`,
      );
      const report = scanSectionGuard(root);
      assert.equal(report.misdeclared.length, 1);
      assert.equal(report.misdeclared[0].url, "/api/estimates/fixture");
      assert.match(report.misdeclared[0].message, /gated as "estimates"/);
      assert.match(report.misdeclared[0].message, /requireSection\("crm"\)/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a route declaring the section its URL resolves to is clean", () => {
    const root = mkdtempSync(path.join(tmpdir(), "pe-section-guard-"));
    try {
      const dir = path.join(root, "app", "api", "estimates", "fixture");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, "route.ts"),
        `import { requireSection } from "@/lib/section-access";\n` +
          `export async function POST() {\n` +
          `  const denied = await requireSection("estimates");\n` +
          `  return denied ?? Response.json({});\n` +
          `}\n`,
      );
      assert.deepEqual(scanSectionGuard(root).misdeclared, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a new page in an unclassified URL would be reported", () => {
    // The scanner's verdict comes from resolveSection, so this asserts the
    // same decision the gate makes without writing a file into the tree.
    assert.equal(resolveSection("/app/brand-new-module").kind, "unclassified");
    assert.equal(resolveSection("/api/brand-new-module").kind, "unclassified");
  });
});

describe("a page and the API it posts to hold the same authority", () => {
  const read = (rel: string) =>
    readFileSync(path.join(process.cwd(), rel), "utf8");

  /**
   * The estimator's paste/upload door. The page was `estimates` and its API
   * was `pipeline`, so one grant opened the screen and a different one opened
   * the button on it: a member with `estimates` could paste a brief, press
   * "Get the numbers", and be refused; a member with `pipeline` could not
   * reach the page at all. `estimates` owns the surface, because the POST ends
   * in createEstimateFromGeneration and hands back priced bands.
   */
  test("the scope read and every route it calls resolve to estimates", () => {
    for (const url of [
      "/app/estimator",
      "/app/estimator/intake",
      "/app/estimator/scope/_",
      "/api/app/intake",
      "/api/app/intake/_/correct",
      "/api/app/intake/_/regenerate",
    ]) {
      const resolution = resolveSection(url);
      assert.equal(resolution.kind, "gated", `${url} must be gated`);
      assert.equal(
        resolution.kind === "gated" ? resolution.section : null,
        "estimates",
        `${url} must need the same grant as the rest of the estimator`,
      );
    }
  });

  test("Bids keeps an intake door of its own", () => {
    // The fix must not leave `pipeline`, "Incoming work, intake, scoping, and
    // the sales pipeline", with no way to take a brief in. This is the door
    // that files a deal and prices nothing, which is why it is the pipeline's
    // and the estimator's is not.
    const resolution = resolveSection("/api/scope-engine/briefs");
    assert.equal(resolution.kind === "gated" ? resolution.section : null, "pipeline");
  });

  test("a member with only pipeline cannot mint a priced estimate", () => {
    for (const url of ["/app/estimator/intake", "/api/app/intake"]) {
      assert.equal(decidePathAccess(url, asMember(["pipeline"])).allow, false, url);
      assert.equal(decidePathAccess(url, asMember(["estimates"])).allow, true, url);
    }
  });

  test("the three intake routes declare the section their URL resolves to", () => {
    // These enter the tenant scope through withAppTenant, so the wrapper never
    // reads the table for them and the literal below is the only thing running.
    for (const rel of [
      "app/api/app/intake/route.ts",
      "app/api/app/intake/[briefId]/correct/route.ts",
      "app/api/app/intake/[briefId]/regenerate/route.ts",
    ]) {
      assert.match(read(rel), /requireSection\("estimates"\)/, rel);
    }
  });
});

describe("the migration preserves the access members already hold", () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "prisma/migrations/20260819000000_section_permissions_sessions_locks/migration.sql",
    ),
    "utf8",
  );

  test("the backfill grants exactly the current vocabulary", () => {
    for (const key of APP_SECTION_KEYS) {
      assert.match(
        sql,
        new RegExp(`'${key}'`),
        `the backfill must grant "${key}" to existing members`,
      );
    }
  });

  test("it only touches roles that are actually gated", () => {
    assert.match(sql, /WHERE "role" IN \('MEMBER', 'FIELD_PRODUCER'\)/);
    // OWNER and ADMIN must not be written: their access comes from the role
    // bypass, so a grant row for them would be a second source of truth that
    // could disagree with the gate.
    assert.ok(
      !/UPDATE "Membership"[\s\S]*'OWNER'/.test(sql),
      "the backfill must not write grants for owners",
    );
  });

  test("it is idempotent", () => {
    assert.match(sql, /NOT \(COALESCE\("permissions", '\{\}'::jsonb\) \? 'sections'\)/);
  });

  test("it is additive: no drops, no new NOT NULL on an existing table", () => {
    assert.ok(!/DROP\s+(TABLE|COLUMN)/i.test(sql), "nothing is dropped");
    assert.ok(
      !/ALTER TABLE "Membership"[^;]*SET NOT NULL/i.test(sql),
      "no existing column is tightened",
    );
  });
});

describe("the page gate is wired end to end", () => {
  const read = (rel: string) =>
    readFileSync(path.join(process.cwd(), rel), "utf8");

  test("the middleware hands the layout the path it cannot see", () => {
    const proxy = read("proxy.ts");
    assert.match(
      proxy,
      /export const PATHNAME_HEADER = "x-pe-pathname"/,
      "the header name must be exported so the layout imports it, not retypes it",
    );
    assert.match(
      proxy,
      /NextResponse\.next\(\{ request: \{ headers \} \}\)/,
      "the header must be set on the REQUEST so a browser cannot forge it",
    );
    // Signature widened when the proxy also began minting the per-request
    // correlation id (lib/observability/request-id.ts): both headers are set on
    // the same NextResponse.next() call, so the id has to be passed in. The
    // property under test is unchanged, and still only the authenticated
    // protected exit sets PATHNAME_HEADER.
    assert.match(proxy, /return withPathname\(request, requestId\)/);
  });

  test("the layout denies before it renders children", () => {
    const layout = read("app/app/layout.tsx");
    assert.match(layout, /import \{ PATHNAME_HEADER \} from "@\/proxy"/);
    assert.match(layout, /notFound\(\)/);
    // Order matters: the gate has to sit above the shell that renders the
    // page, or the page would run before anything checked it. (The earlier
    // `return <>{children}</>` is the no-session path, where there is no
    // membership to decide against and no tenant scope for a query to use.)
    assert.ok(
      layout.indexOf("notFound()") < layout.indexOf("<AppShell"),
      "the section check must run before the shell renders the page",
    );
    assert.match(
      layout,
      /roleHoldsAllSections\(page\.ctx\.role\)/,
      "owners and admins must not depend on a grant row",
    );
  });

  test("the route wrapper gates every route that enters a tenant scope", () => {
    const wrapper = read("lib/route-tenant.ts");
    assert.match(wrapper, /decidePathAccess/);
    assert.match(wrapper, /status: 403/);
    assert.match(
      wrapper,
      /holdsWorkspaceOwner\(ctx\.role\)/,
      "an owner whose grants failed to resolve must still get through, and an " +
        "owner is the only role that satisfies every entry in the table",
    );
  });

  test("no route-level loading.tsx was introduced", () => {
    // A route-level Suspense boundary flushes HTTP 200 before the page body
    // runs, which would turn a gated 404 into a streamed 200 shell.
    const report = scanSectionGuard(process.cwd());
    assert.ok(report.urls.length > 0);
    const loaders = report.urls.filter((entry) =>
      entry.file.endsWith("loading.tsx"),
    );
    assert.deepEqual(loaders, []);
  });
});

describe("session tokens are revocable by construction", () => {
  test("a token without a session id is refused", async () => {
    const { signSessionToken, verifySessionToken } = await import(
      "../../lib/session-token"
    );
    const secret = "x".repeat(48);
    const good = await signSessionToken(
      { sid: "sess_1", uid: "u1", tid: "t1", email: "a@b.c", tv: 0 },
      secret,
    );
    assert.ok(await verifySessionToken(good, secret));

    // A legacy cookie: correctly signed, but with no row behind it and so no
    // way to revoke it. It must not be honoured.
    const legacy = await signSessionToken(
      { uid: "u1", tid: "t1", email: "a@b.c", tv: 0 } as never,
      secret,
    );
    assert.equal(
      await verifySessionToken(legacy, secret),
      null,
      "a token with no sid is not revocable and must be rejected",
    );
  });
});

describe("cron authorisation is central and constant-time", () => {
  test("an unset CRON_SECRET denies", async () => {
    const { verifyCronSecret } = await import("../../lib/cron-auth");
    const previous = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    try {
      const denied = verifyCronSecret(
        new Request("https://x/api/cron/quickbooks-refresh", {
          headers: { authorization: "Bearer anything" },
        }),
      );
      assert.equal(denied?.status, 401);
    } finally {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  });

  test("only the exact secret passes", async () => {
    const { verifyCronSecret } = await import("../../lib/cron-auth");
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "correct-horse-battery-staple";
    try {
      const call = (authorization?: string) =>
        verifyCronSecret(
          new Request(
            "https://x/api/cron/quickbooks-refresh",
            authorization ? { headers: { authorization } } : undefined,
          ),
        );
      assert.equal(call("Bearer correct-horse-battery-staple"), null);
      for (const wrong of [
        undefined,
        "",
        "Bearer",
        "Bearer wrong",
        "correct-horse-battery-staple",
        "Bearer correct-horse-battery-stapleX",
        "Bearer correct-horse-battery-stapl",
      ]) {
        assert.equal(call(wrong)?.status, 401, `"${String(wrong)}" must be denied`);
      }
    } finally {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    }
  });

  test("both cron routes use the shared check, not their own copy", () => {
    for (const route of [
      "app/api/cron/quickbooks-refresh/route.ts",
      "app/api/cron/quickbooks-read-sync/route.ts",
    ]) {
      const source = readFileSync(path.join(process.cwd(), route), "utf8");
      assert.match(source, /verifyCronSecret/, `${route} must use lib/cron-auth`);
      assert.ok(
        !/process\.env\.CRON_SECRET/.test(source),
        `${route} must not read CRON_SECRET itself`,
      );
      assert.match(
        source,
        /claimWorkflowLock/,
        `${route} must refuse to stack on a running sweep`,
      );
    }
  });
});


test("the native admin refusal is a guard, while a role check alone grants nothing", () => {
  assert.equal(adminGuardedMethods("app/api/admin/integrations/oauth/connections/[id]/route.ts").DELETE, "admin");
  const root = mkdtempSync(path.join(tmpdir(), "pe-native-admin-guard-"));
  const file = path.join(root, "route.ts");
  try {
    for (const [body, expected] of [
      ['if (!holdsWorkspaceAdmin(ctx.role)) return NextResponse.json({}, { status: 403 });', "admin"],
      ['holdsWorkspaceAdmin(ctx.role);', null],
      ['if (holdsWorkspaceAdmin(ctx.role)) return NextResponse.json({}, { status: 403 });', null],
      ['if (!holdsWorkspaceAdmin(ctx.role)) NextResponse.json({}, { status: 403 });', null],
      ['if (!holdsWorkspaceAdmin(ctx.role)) return NextResponse.json({}, { status: 200 });', null],
    ] as const) {
      writeFileSync(file, `export async function DELETE() { ${body} }`);
      assert.equal(adminGuardedMethods(file).DELETE, expected, body);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
