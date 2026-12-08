import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ACCOUNT_NAV, APP_NAV } from "../../lib/app-nav";

const hub = readFileSync("components/onboarding/OnboardingHub.tsx", "utf8");
const sheet = readFileSync("components/onboarding/StartJobSheet.tsx", "utf8");
const contract = readFileSync("lib/onboarding-contract.ts", "utf8");

/** Rendered code only, so the comments that tell the history do not trip a guard. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * A new workspace's first screen once offered "start a job" in five places: a
 * primary button, a rate-baseline button beside it, a direct-project link
 * under both, three links in the map, and the worked example. They now sit in
 * StartJobSheet behind one "Start a job" button.
 */

test("the first-job action is one button, and the sheet holds the routes", () => {
  assert.match(hub, /<StartJobSheet\b/);
  assert.match(code(hub), />\s*Start a job\s*</);
  assert.match(code(hub), /directProjectAction && !startsFirstJob/);

  assert.match(sheet, /snapshot\.stages\.find/);
  assert.match(sheet, /snapshot\.directProjectAction/);
  assert.match(sheet, /snapshot\.workedExample/);
  assert.match(sheet, /acknowledge_market_baseline/);
  assert.doesNotMatch(
    code(sheet),
    /decidePathAccess|canOpen/,
    "the sheet draws the snapshot; access is decided once, in the contract",
  );
});

test("the page says where it really lives", () => {
  assert.equal(ACCOUNT_NAV[0]?.href, "/app/getting-started");
  assert.ok(!APP_NAV.some((item) => item.href === "/app/getting-started"));
  assert.doesNotMatch(code(hub), /row in the sidebar/);
  assert.match(code(hub), /menu\s+under your name/);
});

test("the map calls the bid routes what the sidebar calls them", () => {
  const bids = APP_NAV.find((item) => item.label === "Bids");
  const labelFor = (href: string) =>
    bids?.children?.find((child) => child.href === href)?.label;

  for (const href of [
    "/app/estimator",
    "/app/estimator/intake",
    "/app/project-engine/new",
  ]) {
    const label = labelFor(href);
    assert.ok(label, `${href} has no sidebar row`);
    const door = new RegExp(
      `href: "${href.replaceAll("/", "\\/")}",\\s*label: "${label}"`,
    );
    assert.match(contract, door, `${href} should be labelled "${label}"`);
  }
});

test("a workspace with no example gets no empty example section", () => {
  assert.doesNotMatch(code(hub), /holds no guided example/);
});
