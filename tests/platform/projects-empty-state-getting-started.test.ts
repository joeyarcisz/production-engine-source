import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ACCOUNT_NAV, APP_NAV } from "../../lib/app-nav";
import { decidePathAccess } from "../../lib/section-permissions";

// Getting Started left the sidebar for the account menu. A brand-new workspace
// opens Projects first, so the empty list is where it has to be offered.
test("the empty Projects list offers Getting Started, which every member can open", () => {
  const source = readFileSync(
    "app/app/production/projects/ProjectsPageClient.tsx",
    "utf8",
  );
  const empty = source.slice(source.indexOf('title="No projects yet."'));
  const block = empty.slice(0, empty.indexOf("/>"));
  assert.match(block, /secondary=\{\{[\s\S]*href: "\/app\/getting-started"/);

  assert.ok(ACCOUNT_NAV.some((item) => item.href === "/app/getting-started"));
  assert.ok(!APP_NAV.some((item) => item.href === "/app/getting-started"));
  assert.equal(
    decidePathAccess("/app/getting-started", { role: "MEMBER", sections: [] }).allow,
    true,
  );
});
