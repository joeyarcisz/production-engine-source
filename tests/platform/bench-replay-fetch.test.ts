import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateText } from "ai";

import { installReplayFetch, ReplayMissError } from "../../scripts/bench/replay-fetch";

const GATEWAY = "https://ai-gateway.vercel.sh/v3/ai/language-model";

function fakeFetch(calls: string[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${String(input)} ${String(init?.body ?? "")}`);
    return new Response(JSON.stringify({ answer: calls.length }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

describe("bench replay fetch", () => {
  test("record saves a gateway response and replay serves it without the network", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "replay-"));
    const recordCalls: string[] = [];
    const rec = installReplayFetch({ mode: "record", dir, fetchImpl: fakeFetch(recordCalls) });
    try {
      const res = await fetch(GATEWAY, { method: "POST", body: '{"prompt":"a"}' });
      assert.deepEqual(await res.json(), { answer: 1 });
    } finally {
      rec.restore();
    }
    assert.equal(recordCalls.length, 1);
    assert.equal(readdirSync(dir).length, 1);

    const replayCalls: string[] = [];
    const rep = installReplayFetch({ mode: "replay", dir, fetchImpl: fakeFetch(replayCalls) });
    try {
      const res = await fetch(GATEWAY, { method: "POST", body: '{"prompt":"a"}' });
      assert.deepEqual(await res.json(), { answer: 1 });
      await assert.rejects(
        fetch(GATEWAY, { method: "POST", body: '{"prompt":"changed"}' }),
        ReplayMissError,
      );
    } finally {
      rep.restore();
    }
    assert.equal(replayCalls.length, 0, "replay must never reach the network");
    assert.deepEqual({ hits: rep.stats.hits, misses: rep.stats.misses }, { hits: 1, misses: 1 });
  });

  test("non-gateway traffic passes through untouched", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "replay-"));
    const calls: string[] = [];
    const rep = installReplayFetch({ mode: "replay", dir, fetchImpl: fakeFetch(calls) });
    try {
      await fetch("https://example.com/x");
    } finally {
      rep.restore();
    }
    assert.equal(calls.length, 1);
    assert.equal(readdirSync(dir).length, 0);
  });

  test("a real AI SDK gateway call is intercepted by replay, and nothing is sent", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "replay-"));
    const calls: string[] = [];
    const saved = process.env.AI_GATEWAY_API_KEY;
    process.env.AI_GATEWAY_API_KEY = "replay-test-placeholder";
    const rep = installReplayFetch({ mode: "replay", dir, fetchImpl: fakeFetch(calls) });
    try {
      await assert.rejects(
        generateText({ model: "anthropic/claude-opus-4.7", prompt: "hi", maxRetries: 0 }),
        (error: unknown) => String(error).includes("replay miss"),
      );
    } finally {
      rep.restore();
      if (saved === undefined) delete process.env.AI_GATEWAY_API_KEY;
      else process.env.AI_GATEWAY_API_KEY = saved;
    }
    assert.equal(calls.length, 0);
    assert.equal(rep.stats.misses, 1);
  });
});
