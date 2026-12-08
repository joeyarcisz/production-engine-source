import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("proof-of-life preserves the donor durable workflow contract", () => {
  const route = read("app/api/workflows/proof-of-life/route.ts");
  const workflow = read("lib/workflows/proof-of-life.ts");
  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /start\(proofOfLifeWorkflow, \[new Date\(\)\.toISOString\(\)\]\)/);
  assert.match(route, /runId: run\.runId/);
  assert.match(workflow, /"use step"/);
  assert.match(workflow, /"use workflow"/);
  assert.match(workflow, /await sleep\("2s"\)/);
});

test("proof-of-life trigger refuses an invalid cron secret before starting", async () => {
  process.env.CRON_SECRET = "proof-secret";
  const { GET } = await import("../../app/api/workflows/proof-of-life/route");
  const response = await GET(
    new Request("https://example.test/api/workflows/proof-of-life", {
      headers: { authorization: "Bearer wrong-secret" },
    }),
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized" });
});
