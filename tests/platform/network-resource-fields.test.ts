import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { networkResourceSchema } from "@/app/api/admin/network-resources/schema";

/**
 * NetworkResource carries two overlapping sets of columns, and the surfaces
 * had split across them.
 *
 * scripts/seed-pe-baseline.ts writes the shared rows with `role` and
 * `dayRateCents`. The Network screen writes a workspace's own rows with
 * `category`, `metroArea`, `contactEmail` and `contactPhone`. The Reference
 * page read only the first set:
 *
 *   meta={meta([n.role, n.market, n.email, n.phone])}
 *
 * so every resource a workspace added through the screen that page points them
 * at rendered with a completely blank line under its name, sitting beside
 * shared rows that showed a role, a market and a phone number. The empty state
 * there says "Add one on the Network screen and it appears here badged Yours",
 * which it did, carrying none of what was typed.
 *
 * `dayRateCents` remains a stored compatibility field used by the Reference
 * page and API. GLM Admin does not expose it on the Network screen, so the
 * donor-visible page must not select, serialize, edit, or display it.
 *
 * A third component, components/resources/NetworkDirectoryClient.tsx, was a
 * whole second Network directory written against the first column set. It was
 * imported by nothing, and its POST omitted `category`, which the schema
 * requires, so every submit would have answered 400.
 */

const REFERENCE = "app/app/reference/page.tsx";
const CLIENT = "app/app/network/NetworkPageClient.tsx";
const PAGE = "app/app/network/page.tsx";
const CREATE = "app/api/admin/network-resources/route.ts";
const UPDATE = "app/api/admin/network-resources/[id]/route.ts";
const DEAD = "components/resources/NetworkDirectoryClient.tsx";

/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("the schema accepts a day rate in cents, or null to clear it", () => {
  assert.equal(networkResourceSchema.safeParse({
    name: "Fixer", category: "crew", dayRateCents: 85000,
  }).success, true);
  assert.equal(networkResourceSchema.safeParse({
    name: "Fixer", category: "crew", dayRateCents: null,
  }).success, true);
  // Absent is untouched, which is what the PATCH spread depends on.
  assert.equal(networkResourceSchema.safeParse({
    name: "Fixer", category: "crew",
  }).success, true);
});

test("the schema refuses a rate that is not integer cents", () => {
  for (const bad of [850.5, -1, "85000", Number.NaN]) {
    assert.equal(
      networkResourceSchema.safeParse({ name: "Fixer", category: "crew", dayRateCents: bad })
        .success,
      false,
      String(bad),
    );
  }
});

test("both writers persist the day rate", () => {
  assert.match(code(CREATE), /dayRateCents: d\.dayRateCents \?\? null/);
  // undefined leaves it alone; explicit null clears it.
  assert.match(
    code(UPDATE),
    /d\.dayRateCents !== undefined \? \{ dayRateCents: d\.dayRateCents \}/,
  );
});

test("the day rate both writers persist is readable and settable on the page", () => {
  // The two tests above prove the schema accepts integer cents and that both
  // writers store it. A column that is written and never shown is the same
  // defect as one that is shown and never written: the producer can put a rate
  // on a partner and never see it again.
  const page = code(PAGE);
  const client = code(CLIENT);
  assert.match(page, /dayRateCents: true/, "the server read has to select it");
  assert.match(client, /Day rate/, "the column has to be on screen");
  assert.match(
    client,
    /placeholder="Day rate \(USD\)"/,
    "and it has to be settable, or it can only arrive by import",
  );
  assert.match(
    client,
    /Math\.round\(dollars \* 100\)/,
    "dollars in, integer cents out, converted once at the boundary",
  );
});

test("the reference row reads both column sets", () => {
  const reference = code(REFERENCE);
  for (const pair of [
    /n\.role \?\? n\.category/,
    /n\.market \?\? n\.metroArea/,
    /n\.email \?\? n\.contactEmail/,
    /n\.phone \?\? n\.contactPhone/,
  ]) {
    assert.match(reference, pair, `${pair} is how a workspace's own row stops rendering blank`);
  }
});

test("the second Network directory is gone", () => {
  assert.equal(
    existsSync(DEAD),
    false,
    "an unimported duplicate whose POST omitted the required category",
  );
});
