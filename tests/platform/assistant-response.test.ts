import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { UIMessage } from "ai";
import AssistantResponseStrip from "@/components/admin/production/project-shell/AssistantResponseStrip";

const user: UIMessage = { id: "question", role: "user", parts: [{ type: "text", text: "Show open items" }] };
const reply: UIMessage = { id: "answer", role: "assistant", parts: [{ type: "text", text: "Let me pull the open items." }] };
function render(messages: UIMessage[], isBusy = false, hasError = false) {
  return renderToStaticMarkup(createElement(AssistantResponseStrip, {
    projectId: "fixture", messages, isBusy, hasError,
    onDismiss() {}, onProposalDecided() {},
  }));
}

test("working remains visible after text starts and response opens expanded", () => {
  const html = render([user, reply], true);
  assert.match(html, /Working\.\.\./);
  assert.match(html, /Let me pull/);
  assert.match(html, /aria-expanded="true"/);
  assert.doesNotMatch(html, /line-clamp-3/);
});
test("finished, interrupted, and empty turns have distinct visible states", () => {
  assert.match(render([user, reply]), /Response finished/);
  const failed = render([user, reply], false, true);
  assert.match(failed, /Response interrupted/);
  assert.doesNotMatch(failed, /Response finished/);
  assert.match(render([user]), /No answer was returned/);
});
test("a new question cannot display the previous answer as its response", () => {
  const html = render([reply, user], true);
  assert.match(html, /Working\.\.\./);
  assert.doesNotMatch(html, /Let me pull/);
});
test("a pending action remains an approval, never a completed action", () => {
  const proposal: UIMessage = { id: "proposal", role: "assistant", parts: [{
    type: "tool-send_email", toolCallId: "call", state: "output-available", input: {},
    output: { __requiresApproval: true, actionClass: "external", summary: "Send call time", proposedPayload: {} },
  }] };
  const html = render([user, proposal]);
  assert.match(html, /Needs your approval/);
  assert.match(html, /Send call time/);
  assert.doesNotMatch(html, /1 tool ran|Response finished/);
});
