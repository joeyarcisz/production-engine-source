import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const listClient = readFileSync(
  "app/app/people/PeopleListClient.tsx",
  "utf8",
);
const listPage = readFileSync("app/app/people/page.tsx", "utf8");
const locality = readFileSync("lib/people-locality.ts", "utf8");

/**
 * PR #113 removed two Contacts tools that only made sense for one company: a
 * "DFW Crew" filter with the metro's cities written into the query, and a
 * "Recent iMessages" filter that read the owner's own Mac.
 *
 * The local-crew filter has since come back, driven by the workspace's own
 * TenantConfig home market instead of a literal list, which is the thing #113
 * was actually objecting to. So this file pins the invariant rather than the
 * absence: no market may be hardcoded anywhere in the filter's path, and the
 * iMessage filter stays gone. General communication history, which #113
 * explicitly preserved, is untouched by any of this.
 */

/** Market names that must never appear in filter logic. Comments and doc
 *  examples are stripped before the check, since naming a market to explain
 *  the parser is not the same as querying for it. */
const HARDCODED_MARKETS =
  /\b(dallas|fort\s*worth|dfw|plano|arlington|irving|frisco|denton)\b/i;

function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

test("no market is hardcoded into the local-crew filter", () => {
  for (const [name, source] of [
    ["lib/people-locality.ts", locality],
    ["app/app/people/page.tsx", listPage],
    ["app/app/people/PeopleListClient.tsx", listClient],
  ] as const) {
    assert.doesNotMatch(
      withoutComments(source),
      HARDCODED_MARKETS,
      `${name} names a specific market in code; the filter must read the workspace's own home market`,
    );
  }
});

test("the local-crew clause is built from the workspace home market", () => {
  assert.match(
    locality,
    /homeMarket/,
    "the clause must take the workspace's configured market as its input",
  );
  assert.doesNotMatch(
    listClient,
    /DFW Crew/,
    "the label belongs to one company, not to every workspace",
  );
});

test("Contacts omits the owner-specific messaging filter", () => {
  assert.doesNotMatch(listClient, /Recent iMessages/);
  assert.doesNotMatch(listClient, /toggleRecentImessage|recentFilter/);
  assert.doesNotMatch(listPage, /parseRecentFilter/);
  assert.doesNotMatch(listPage, /params\.recent/);
});

test("Focus and Find crew survive", () => {
  assert.match(listClient, />\s*Find crew\s*</);
  assert.match(listClient, />\s*Focus\s*</);
});
