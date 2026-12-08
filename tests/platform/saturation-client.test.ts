/**
 * Saturation's error body names the cause of a failure, so the client keeps
 * its code and message instead of a bare status.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { SaturationClient, SaturationError } from "../../lib/saturation/client";

const reply = (status: number, body: unknown) =>
  (async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;

test("a Saturation error carries Saturation's code and message", async () => {
  const client = new SaturationClient("t", reply(500, { success: false, code: "internal_error", message: "Transactions are unavailable." }));
  await assert.rejects(client.transactions("prj_1"), (error: unknown) => {
    assert.ok(error instanceof SaturationError);
    assert.equal(error.message, "Saturation returned an error (500): internal_error: Transactions are unavailable.");
    return true;
  });
});

test("a Saturation error with no readable body still names the status", async () => {
  const client = new SaturationClient("t", reply(500, "<html>oops</html>"));
  await assert.rejects(client.transactions("prj_1"), /^SaturationError: Saturation returned an error \(500\)\.$|returned an error \(500\)\./);
});

test("transactions ask Saturation for pages of 25", async () => {
  let recordedLimit: string | null = null;
  const fakeFetch = (async (input: RequestInfo | URL) => {
    recordedLimit = new URL(String(input)).searchParams.get("limit");
    return new Response(JSON.stringify({ data: [], nextCursor: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;

  const client = new SaturationClient("t", fakeFetch);
  await client.transactions("prj_1");
  assert.equal(recordedLimit, "25");
});
