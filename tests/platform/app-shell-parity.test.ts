/**
 * Donor-shell parity barrier. The cloned pages must remain inside the same
 * 220px / 48px GLM Admin chassis and use the donor's compact navigation and
 * breadcrumb treatment. This catches the exact failure that made a complete
 * route clone still look like a different application.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("tenant admin uses the donor 220px sidebar and 48px topbar chassis", () => {
  const css = read("app/globals.css");
  assert.match(
    css,
    /\.app-shell\s*\{[\s\S]*grid-template-columns:\s*220px 1fr/,
  );
  assert.match(css, /\.app-shell\s*\{[\s\S]*grid-template-rows:\s*48px 1fr/);
  assert.match(css, /\.app-shell-sidebar\s*\{[\s\S]*border-right:\s*1px solid/);
  assert.match(css, /\.app-shell-topbar\s*\{[\s\S]*border-bottom:\s*1px solid/);
});

test("tenant admin copies the donor compact rail and mobile drawer breakpoints", () => {
  const css = read("app/globals.css");
  const nav = read("components/app/AppNav.tsx");

  assert.match(
    css,
    /@media \(min-width: 1024px\) and \(max-width: 1279px\)[\s\S]*grid-template-columns:\s*64px 1fr/,
  );
  assert.match(
    css,
    /@media \(max-width: 1023px\)[\s\S]*\.app-shell-sidebar\s*\{[\s\S]*display:\s*none/,
  );
  assert.match(css, /\.app-nav-compact-icon\s*\{[\s\S]*display:\s*none/);
  assert.match(
    css,
    /\.app-shell-sidebar \.app-nav-compact-icon\s*\{[\s\S]*display:\s*block/,
  );
  assert.match(nav, /<CompactNavIcon label=\{item\.label\} \/>/);
  assert.match(nav, /title=\{item\.label\}/);
});

test("authenticated workspace entry preserves Projects after a dynamic onboarding decision", () => {
  const config = read("next.config.ts");
  const entry = read("app/app/page.tsx");

  assert.doesNotMatch(
    config,
    /source:\s*"\/app"[\s\S]*destination:\s*"\/app\/production\/projects"[\s\S]*permanent:\s*false/,
  );
  assert.match(entry, /getOnboardingSnapshot/);
  assert.match(entry, /redirect\("\/app\/getting-started"\)/);
  assert.match(entry, /redirect\("\/app\/production\/projects"\)/);
  assert.doesNotMatch(
    entry,
    /Recent estimates|Where everything lives|AppDashboard/,
  );
});

test("brand, nav, and account footer retain donor compact typography", () => {
  const brand = read("components/app/AppBrand.tsx");
  const nav = read("components/app/AppNav.tsx");
  const sidebar = read("components/app/AppSidebar.tsx");

  assert.match(brand, /border-b border-card-border px-4 py-4/);
  assert.match(brand, /text-\[11px\].*tracking-\[0\.12em\]/);
  assert.match(nav, /px-4 py-2/);
  assert.match(nav, /text-\[11px\] uppercase tracking-widest/);
  assert.match(sidebar, /mt-auto.*border-t border-card-border px-4 py-4/);
  assert.match(sidebar, /\{userName\}/);
  // Still "(Owner)" on screen, now through MEMBERSHIP_ROLE_LABELS rather than
  // a raw `role.toLowerCase()`, because the persisted enum ("FIELD_PRODUCER")
  // read as "(field_producer)", jargon, not a role a producer recognizes.
  // The sidebar still DECIDES with the raw role as well as printing its label,
  // and `holdsWorkspaceAdmin` compares against the persisted enum, so this
  // printed label is display-only and never the value access checks compare.
  assert.match(
    sidebar,
    /\(\{MEMBERSHIP_ROLE_LABELS\[role as MembershipRoleKey\] \?\? role\}\)/,
  );
});

test("topbar preserves donor labels and the login uses the user's display name", () => {
  const topbar = read("components/app/AppTopBar.tsx");
  const layout = read("app/app/layout.tsx");
  const auth = read("lib/app-auth.ts");

  assert.match(topbar, /financials:\s*"Money"/);
  assert.match(topbar, /traffic:\s*"Post"/);
  assert.match(
    topbar,
    /"\/project-engine\/new":\s*"Bids \/ New Job"/,
  );
  assert.match(topbar, /text-xs uppercase tracking-widest text-muted/);
  assert.match(layout, /userName=\{page\.userName\}/);
  assert.match(auth, /select:\s*\{ name: true \}/);
});

test("sidebar rows are links with no open state to keep", () => {
  // The sidebar used to remember which group the operator had opened, in
  // localStorage. Every group is now one row whose pages are tabs on the page
  // (lib/app-nav.ts `tabs`), so there is nothing to open and nothing to keep.
  const nav = read("components/app/AppNav.tsx");
  const source = read("lib/app-nav.ts");
  assert.doesNotMatch(nav, /localStorage/);
  assert.doesNotMatch(nav, /aria-expanded/);
  assert.doesNotMatch(source, /defaultOpen/);
  // Rows no longer carry their own border; the section wrapper draws the
  // rule between groups instead of a ladder of per-row rules.
  assert.doesNotMatch(nav, /app-nav-row border-b border-card-border/);
});
