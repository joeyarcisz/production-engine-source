import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/**
 * The same file with block and line comments removed.
 *
 * Several assertions below are bans on a construct appearing in the CODE, and
 * these files explain at length why that construct is banned. Grepping the raw
 * text makes the explanation trip its own rule.
 */
const readCode = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");

test("onboarding persistence is tenant scoped and registered", () => {
  const schema = read("prisma/schema.prisma");
  const registry = read("lib/model-registry.ts");

  assert.match(schema, /model OnboardingProgress\s*\{[\s\S]*tenantId\s+String/);
  assert.match(schema, /model OnboardingProgress\s*\{[\s\S]*userId\s+String/);
  assert.match(
    schema,
    /model OnboardingProgress\s*\{[\s\S]*@@unique\(\[tenantId, userId\]\)/,
  );
  assert.match(schema, /onboardingProgress\s+OnboardingProgress\[\]/);
  assert.match(registry, /"OnboardingProgress"/);
});

test("onboarding API uses the native tenant seam and private strict mutations", () => {
  const source = read("app/api/app/onboarding/route.ts");

  assert.match(source, /withTenantRoute/);
  assert.match(source, /requireAdminUser/);
  assert.match(source, /OnboardingMutationSchema\.safeParse/);
  assert.match(source, /Cache-Control/);
  assert.match(source, /private, no-store/);
  assert.match(source, /user\.id/);
  assert.match(source, /status:\s*400/);
  assert.match(source, /status:\s*402/);
});

test("authenticated entry uses canonical onboarding state instead of a static redirect", () => {
  const config = read("next.config.ts");
  const entry = read("app/app/page.tsx");

  assert.doesNotMatch(
    config,
    /source:\s*"\/app"[\s\S]*?destination:\s*"\/app\/production\/projects"/,
  );
  assert.match(entry, /getOnboardingSnapshot/);
  assert.match(entry, /snapshot\.activated/);
  assert.match(entry, /snapshot\.dismissed/);
  assert.match(entry, /redirect\("\/app\/getting-started"\)/);
  assert.match(entry, /redirect\("\/app\/production\/projects"\)/);
});

test("onboarding does not modify the existing shell, global styles, or estimator UI", () => {
  const unchangedSurfaces = [
    "app/globals.css",
    "app/app/layout.tsx",
    "components/app/AppShell.tsx",
    "components/app/AppTopBar.tsx",
    "components/app/AppSidebar.tsx",
    "components/app/AppDrawer.tsx",
    "app/app/estimator/AppEstimatorClient.tsx",
    "components/AIEstimatePanel.tsx",
  ];

  // One sanctioned exception, by the owner's call on 2026-09-23: the app
  // layout mounts the corner walkthrough launcher (OnboardingBubble). It is
  // the only onboarding import the shell may carry; anything else still fails.
  const LAUNCHER_IMPORT =
    'import { OnboardingBubble } from "@/components/onboarding/OnboardingBubble";';
  // A second, by the owner's call on 2026-09-24 ("the whole first-run journey,
  // Getting Started plus the help on each page; guide in the page, never block
  // work"): the one-line next step for a workspace still on its way to its
  // first project. In flow, retired at the first project; the test below pins
  // that it cannot float.
  const NEXT_STEP_IMPORT =
    'import { NextStepLine } from "@/components/onboarding/NextStepLine";';

  for (const file of unchangedSurfaces) {
    const source = read(file).replace(LAUNCHER_IMPORT, "").replace(NEXT_STEP_IMPORT, "");
    assert.doesNotMatch(source, /OnboardingProvider/);
    assert.doesNotMatch(source, /GuidanceDrawer/);
    assert.doesNotMatch(source, /ContextualGuidanceStrip/);
    assert.doesNotMatch(source, /components\/onboarding/);
    assert.doesNotMatch(source, /onboarding-(?:hub|page|rail|hero|step)/);
    assert.doesNotMatch(source, /guidance-(?:drawer|page|strip|card)/);
  }

  const shell = [
    read("components/app/AppShell.tsx"),
    read("components/app/AppTopBar.tsx"),
    read("components/app/AppSidebar.tsx"),
    read("components/app/AppDrawer.tsx"),
  ].join("\n");
  assert.doesNotMatch(shell, /\/app\/getting-started/);
  assert.doesNotMatch(shell, /Open guide/i);
});

test("the walkthrough launcher is the one floating piece, and it is not a tour", () => {
  const layout = read("app/app/layout.tsx");
  assert.match(layout, /<OnboardingBubble/);
  // Offered only for screens the viewer can open.
  assert.match(layout, /decidePathAccess\(w\.href, authority\)/);

  const bubble = readCode("components/onboarding/OnboardingBubble.tsx");
  // It never points at the product or pulses for attention: a launcher the
  // producer opens, a welcome card they can dismiss, and nothing else.
  assert.doesNotMatch(bubble, /CoachMark|Tooltip|Popover|createPortal/);
  assert.doesNotMatch(bubble, /animate-(?:ping|pulse|bounce)/);
  assert.match(bubble, /writeWelcomeDismissed/);
});

test("new pages use the existing Admin paper, header, and control patterns", () => {
  const onboardingPage = read("app/app/getting-started/page.tsx");
  const helpPage = read("app/app/help/page.tsx");
  const hub = read("components/onboarding/OnboardingHub.tsx");
  const library = read("components/onboarding/GuidanceLibrary.tsx");

  assert.match(onboardingPage, /AdminPaperPage width="standard"/);
  assert.match(onboardingPage, /runPageInTenantScope/);
  assert.match(onboardingPage, /getOnboardingSnapshot/);
  assert.match(onboardingPage, /initialSnapshot=\{snapshot\}/);
  assert.match(helpPage, /AdminPaperPage width="standard"/);
  assert.match(helpPage, /AdminPaperHeader/);
  assert.match(hub, /AdminPaperHeader/);
  // The library uses the workspace's own panel edge. This asserted
  // `rounded-lg border border-white/10 p-5` when the catalogue rendered
  // sixty-three tall cards, which pinned the one class that is NOT the Admin
  // paper pattern: paper draws its edges with `border-card-border`.
  assert.match(library, /border border-card-border/);

  // The hub's own surfaces are paper tokens, not hand-mixed colors, so the
  // page follows .admin-paper if that palette ever moves.
  assert.match(hub, /border-card-border/);
  assert.doesNotMatch(
    hub,
    /(?:bg|text|border)-\[(?:#|rgb|hsl)/,
    "no hardcoded color literals; use the paper tokens",
  );

  for (const source of [onboardingPage, helpPage, hub, library]) {
    assert.doesNotMatch(
      source,
      /className="[^"]*(?:onboarding|guidance)-(?:page|hub|rail|hero|drawer|strip|card)/,
    );
    assert.doesNotMatch(source, /<style/);
    assert.doesNotMatch(source, /style=\{\{/);
  }
});

test("the hub teaches the sequence and stays reachable, without interrupting", () => {
  const hub = read("components/onboarding/OnboardingHub.tsx");
  const library = read("components/onboarding/GuidanceLibrary.tsx");

  // The map, the single next action, and the worked example are all rendered
  // from the snapshot rather than hardcoded copy.
  assert.match(hub, /snapshot\.stages/);
  assert.match(hub, /snapshot\.nextAction|const \{ nextAction \}/);
  assert.match(hub, /workedExample/);
  assert.match(hub, /You are here/);

  // Dismissal must never strand a producer: the page says where it lives, and
  // a dismissed hub still offers the way back.
  assert.match(hub, /restart_onboarding/);
  assert.match(hub, /dismiss_onboarding/);
  assert.match(hub, /\/app\/getting-started/);
  assert.match(hub, /href="\/app\/help"/);

  // The fiction is the producer's to clear, from here.
  assert.match(hub, /removalHref/);

  // Activation cannot be hand-waved from the surface.
  assert.doesNotMatch(hub, /stepId:\s*"first_estimate"/i);

  // Nothing intrusive. The owner was explicit: guidance appears inline or not
  // at all, so no modal, overlay, coach mark, tour, or attention dot. Read from
  // the comment-stripped source so this file's own rationale cannot trip it.
  const hubCode = readCode("components/onboarding/OnboardingHub.tsx");
  assert.doesNotMatch(
    hubCode,
    /Modal|Dialog|Popover|Tooltip|CoachMark|createPortal|role="dialog"|role="alertdialog"/,
  );
  assert.doesNotMatch(hubCode, /animate-(?:ping|pulse|bounce)/);
  assert.doesNotMatch(hubCode, /\bfixed\b|\bz-\d/, "nothing floats over the work");

  // A search affordance, checked by what it is rather than by the words above
  // it. The visible heading became an `sr-only` label when the catalogue became
  // an index: a labelled box that says "Estimate, rate, project…" does not also
  // need a heading telling the reader it is a search box.
  assert.match(library, /id="product-guidance-search"/);
  assert.match(library, /type="search"/);
  // A filtered list can always be emptied back out, asserted on the handler
  // rather than the button's words. The button reads "Clear" beside a box that
  // already says what it searches.
  assert.match(library, /setQuery\(""\)/);
  assert.match(library, /GUIDANCE_TOPICS/);
});

test("the signed-in app stops using the marketing tagline as its tab title", () => {
  const rootLayout = read("app/layout.tsx");
  const appLayout = readCode("app/app/layout.tsx");
  const onboardingPage = read("app/app/getting-started/page.tsx");

  // The leak: a plain-string root title is inherited verbatim by every
  // descendant that sets no title of its own. What matters is the SHAPE of
  // that title, not its wording. This used to pin the exact marketing
  // tagline ("The production OS for shops that ship"), which made a routine
  // marketing rewrite fail a test about the signed-in app's tab titles. The
  // tagline is expected to change; the leak it causes is what is pinned.
  assert.match(rootLayout, /title: "Production Engine \| \w/);

  // The fix, at the one layout that covers all of /app/**.
  assert.match(appLayout, /export const metadata/);
  assert.match(appLayout, /title:\s*\{/);
  assert.match(appLayout, /default:\s*"Workspace · Production Engine"/);
  // Whatever the marketing title currently says, the app shell must not
  // repeat it. Derived from the root layout so this cannot go stale again.
  const marketingTitle = rootLayout.match(/title: "(Production Engine \| [^"]+)"/)?.[1];
  assert.ok(marketingTitle, "root layout should carry a marketing title");
  assert.doesNotMatch(appLayout, new RegExp(marketingTitle.replace(/[|\\]/g, "\\$&")));

  // Pass-through template, so the pages that already spell out the suffix are
  // not double-suffixed.
  assert.match(appLayout, /template:\s*"%s"/);

  // Capital S, matching the sidebar row. lib/app-nav.ts labels the row
  // "Getting Started" and this page titled the tab "Getting started", so the
  // menu and the browser tab disagreed by one character. The #218 titles test
  // normalises case before comparing nav label to page title, so it passed and
  // would have kept passing. What is pinned here is the tagline being gone; the
  // casing is pinned as well now that the two agree.
  assert.match(onboardingPage, /title:\s*"Getting Started · Production Engine"/);
});

test("authenticated estimator retains its existing copy, destination, and component API", () => {
  const appEstimator = read("app/app/estimator/AppEstimatorClient.tsx");
  const panel = read("components/AIEstimatePanel.tsx");

  assert.match(appEstimator, /href="\/app"/);
  assert.match(appEstimator, /← Dashboard/);
  assert.doesNotMatch(appEstimator, /refreshUntilActivated/);
  assert.doesNotMatch(appEstimator, /successMessage=/);
  assert.match(panel, /Estimate generated\. Review and save below\./);
  assert.doesNotMatch(panel, /successMessage\?: string/);
});
