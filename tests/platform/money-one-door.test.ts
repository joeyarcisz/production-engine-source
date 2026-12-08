import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { MONEY_ROUTES } from "../../lib/money-routes";
import { decidePathAccess } from "../../lib/section-permissions";

const page = readFileSync("app/app/financials/page.tsx", "utf8");

/**
 * Money was read-only: every way to record something sat on another screen.
 * One "Record money" sheet now reaches each screen that creates a record.
 */

test("the Money header mounts the one record button", () => {
  assert.match(page, /<RecordMoneyButton routes=\{moneyRoutes\} \/>/);
});

test("every row points at a page that exists and is classified", () => {
  for (const [key, route] of Object.entries(MONEY_ROUTES)) {
    const path = route.href.split("?")[0];
    const file = `app${path}/page.tsx`;
    assert.ok(existsSync(file), `${key}: no page at ${file}`);
    const owner = decidePathAccess(path, { role: "OWNER", sections: [] });
    assert.equal(owner.allow, true, `${key}: ${owner.reason}`);
  }
});

test("a member with no sections is offered no doors", () => {
  for (const route of Object.values(MONEY_ROUTES)) {
    const decision = decidePathAccess(route.href.split("?")[0], {
      role: "FIELD_PRODUCER",
      sections: [],
    });
    assert.equal(decision.allow, false);
  }
  assert.match(page, /decidePathAccess\(MONEY_ROUTES\[key\]\.href\.split\("\?"\)\[0\]/);
});
