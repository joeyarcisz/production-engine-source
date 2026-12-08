import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildBriefPayload,
  emptyIntakeFields,
} from "../../lib/project-engine/intake-autofill";

/**
 * New Job filed every brief under one fixed market written into the page, and
 * brief.market is read ahead of the workspace's home market by the parse and
 * pricing prompts. A workspace anywhere else had every job priced as if it
 * shot in that one city. Separately, a brief that saved before a later step
 * failed left the drop zone open, so a retry filed the job a second time.
 */

const PAGE = "app/app/project-engine/new/page.tsx";
const ROUTE = "app/api/scope-engine/briefs/route.ts";

const strip = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("the New Job payload carries no market of its own", () => {
  const payload = buildBriefPayload({
    fields: { ...emptyIntakeFields(), rawText: "Two-day brand film for a kitchen maker." },
    filenames: [],
  });
  assert.equal("market" in payload, false);
  assert.doesNotMatch(strip(readFileSync(PAGE, "utf8")), /market:|DEFAULT_MARKET/);
});

test("the briefs route files a market-less brief under the home market", () => {
  const route = strip(readFileSync(ROUTE, "utf8"));
  assert.match(route, /tenantConfig\.findFirst\(\{ select: \{ homeMarket: true \} \}\)/);
  assert.match(
    route,
    /const market = body\.market\?\.trim\(\) \|\| tenantConfig\?\.homeMarket\?\.trim\(\) \|\| null;/,
  );
  assert.match(route, /^\s+market,$/m, "the create writes the resolved market");
  assert.doesNotMatch(route, /market: body\.market \?\? null/);
});

test("a saved brief closes the page to a second run", () => {
  const page = strip(readFileSync(PAGE, "utf8"));
  assert.match(page, /if \(running \|\| briefHref\) return;/, "runIntake refuses a second run");
  assert.match(page, /const takingNewJob = !running && !briefHref;/);
  assert.equal(page.match(/\{takingNewJob \? \(/g)?.length, 3, "drop zone, paste box and details form");
  assert.doesNotMatch(page, /\{!running \? \(/);
  // The way back to the saved brief no longer depends on an error that typing
  // could clear.
  assert.match(page, /\{briefHref && !running \? \(/);
});
