/**
 * The public estimator runs no model for a visitor.
 *
 * No workspace pays for a call made at /api/estimates/ai, so the route answers
 * every visitor with a 402 before its rate limits, retrieval or brief gate run.
 * This test has no database and no gateway: if the refusal came any later, the
 * rate-limit read would fail here instead of the route answering.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PUBLIC_ESTIMATOR_CLOSED_MESSAGE,
  isCreditsExhaustedMessage,
} from "../../lib/ai-stream-error";

function estimateRequest(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/estimates/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      mode: "quick",
      messages: [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "A 30 second spot, two shoot days in Austin." }],
        },
      ],
    }),
  });
}

test("a visitor gets the closed answer, before any work that could cost money", async () => {
  const saved = {
    smoke: process.env.ESTIMATES_AI_RAG_SMOKE_SECRET,
    cron: process.env.CRON_SECRET,
  };
  try {
    const { POST } = await import("../../app/api/estimates/ai/route");

    // No operator secret configured: nobody is the operator, not everybody.
    delete process.env.ESTIMATES_AI_RAG_SMOKE_SECRET;
    delete process.env.CRON_SECRET;
    for (const response of [
      await POST(estimateRequest()),
      await POST(estimateRequest({ authorization: "Bearer " })),
    ]) {
      assert.equal(response.status, 402);
      assert.equal(await response.text(), PUBLIC_ESTIMATOR_CLOSED_MESSAGE);
    }

    // A configured secret the visitor does not hold.
    process.env.ESTIMATES_AI_RAG_SMOKE_SECRET = "operator-only";
    const guessed = await POST(estimateRequest({ authorization: "Bearer guess" }));
    assert.equal(guessed.status, 402);
    assert.equal(await guessed.text(), PUBLIC_ESTIMATOR_CLOSED_MESSAGE);
  } finally {
    if (saved.smoke === undefined) delete process.env.ESTIMATES_AI_RAG_SMOKE_SECRET;
    else process.env.ESTIMATES_AI_RAG_SMOKE_SECRET = saved.smoke;
    if (saved.cron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved.cron;
  }
});

test("the estimator panel shows the closed answer verbatim", () => {
  // components/AIEstimatePanel.tsx renders a message verbatim only when this
  // matcher accepts it; anything else becomes "Failed to generate estimate".
  assert.equal(isCreditsExhaustedMessage(PUBLIC_ESTIMATOR_CLOSED_MESSAGE), true);
  assert.doesNotMatch(PUBLIC_ESTIMATOR_CLOSED_MESSAGE, /\u2014|\u2013/);
});
