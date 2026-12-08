import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const ROUTE = "app/api/scope-engine/briefs/[id]/promote/route.ts";

test("promotion reports only work that was persisted", () => {
  const source = readFileSync(ROUTE, "utf8");
  assert.doesNotMatch(
    source,
    /backgroundEnrichment|Assistant is filling optional fields in the background/,
    "the route claims a background assistant job exists, but no job is queued",
  );
  assert.match(source, /projectId:\s*project\.id/);
  assert.match(source, /href:\s*projectCommandHref\(project\.id\)/);
});
