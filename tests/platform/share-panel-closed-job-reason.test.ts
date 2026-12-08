/**
 * On a closed job the producer pressed Create share link and read "The share
 * link was not created. Nothing has been shared." with no hint the job was
 * closed or that reopening it is the way out, though the 409 body said so.
 *
 * lib/share-link-failure.ts is the one place that decides what the share
 * panel shows for a failed create: the server's own sentence on a closed
 * job's 409, and the generic line for every other failure. This holds that
 * helper to both halves of that promise, and holds its output word for word
 * against the sentence the real share routes send.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";
import {
  CLOSED_JOB_SHARE_REFUSAL,
  SHARE_LINK_NOT_CREATED,
  shareLinkCreateFailure,
} from "../../lib/share-link-failure";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("the share panel's create failure message", () => {
  test("a closed job's 409 returns the server's reason", async () => {
    const res = jsonResponse(409, { error: CLOSED_JOB_SHARE_REFUSAL });
    assert.equal(await shareLinkCreateFailure(res), CLOSED_JOB_SHARE_REFUSAL);
  });

  test("any other 409's reason is passed through as-is", async () => {
    const res = jsonResponse(409, { error: "Some other conflict." });
    assert.equal(await shareLinkCreateFailure(res), "Some other conflict.");
  });

  for (const status of [500, 404, 401]) {
    test(`a ${status} never returns the raw server text`, async () => {
      const res = jsonResponse(status, { error: "Server error" });
      assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
    });
  }

  test("a non-JSON 409 body falls back to the generic line", async () => {
    const res = new Response("<html>oops</html>", {
      status: 409,
      headers: { "Content-Type": "text/html" },
    });
    assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
  });

  test("a 409 with no error field falls back", async () => {
    assert.equal(await shareLinkCreateFailure(jsonResponse(409, {})), SHARE_LINK_NOT_CREATED);
  });

  test("a 409 with an empty error string falls back", async () => {
    const res = jsonResponse(409, { error: "" });
    assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
  });

  test("a 409 with a whitespace-only error string falls back", async () => {
    const res = jsonResponse(409, { error: "   " });
    assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
  });

  test("a 409 with a non-string error falls back", async () => {
    const res = jsonResponse(409, { error: 42 });
    assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
  });

  test("a 409 with a null JSON body falls back", async () => {
    const res = jsonResponse(409, null);
    assert.equal(await shareLinkCreateFailure(res), SHARE_LINK_NOT_CREATED);
  });
});

describe("the client sentence is the server's sentence", () => {
  test("CLOSED_JOB_SHARE_REFUSAL matches wrap-access's template and share-route-handler's action", () => {
    const wrapAccessSource = readFileSync(join(process.cwd(), "lib/wrap-access.ts"), "utf8");
    const templateMatch = /closedProjectRefusal[\s\S]*?error:\s*`([^`]+)`/.exec(wrapAccessSource);
    assert.ok(templateMatch, "expected to find closedProjectRefusal's template string in lib/wrap-access.ts");
    const template = templateMatch![1];

    const routeHandlerSource = readFileSync(join(process.cwd(), "lib/share-route-handler.ts"), "utf8");
    const actionMatch = /refuseIfLinkedProjectClosed\(\s*[\w.]+,\s*"([^"]+)"/.exec(routeHandlerSource);
    assert.ok(actionMatch, "expected to find the action string passed to refuseIfLinkedProjectClosed in lib/share-route-handler.ts");
    const action = actionMatch![1];

    const rendered = template.replace("${action}", action);
    assert.equal(rendered, CLOSED_JOB_SHARE_REFUSAL);
  });
});

describe("ShareDocPanel uses the server's reason and keeps revoke open", () => {
  const source = readFileSync(join(process.cwd(), "components/shared/ShareDocPanel.tsx"), "utf8");

  test("imports shareLinkCreateFailure from the helper", () => {
    assert.match(
      source,
      /import\s*\{[^}]*\bshareLinkCreateFailure\b[^}]*\}\s*from\s*["']@\/lib\/share-link-failure["']/,
    );
  });

  test("the res.ok branch calls the helper", () => {
    assert.match(source, /setFailure\(await shareLinkCreateFailure\(res\)\)/);
  });

  test("the generic line no longer appears literally, and the catch branch uses the constant", () => {
    assert.ok(
      !source.includes("The share link was not created. Nothing has been shared."),
      "the generic line should come from the helper, not be written out again",
    );
    assert.match(source, /setFailure\(SHARE_LINK_NOT_CREATED\)/);
  });

  test("the panel knows the job is closed", () => {
    assert.match(source, /useProjectClosed\(\)/);
    assert.match(source, /projectClosed/);
  });

  test("revoke stays open on a closed job", () => {
    const start = source.indexOf("onClick={revoke}");
    const end = source.indexOf("Revoke share link", start);
    assert.ok(start !== -1 && end !== -1, "expected to find the revoke button in ShareDocPanel.tsx");
    const revokeButton = source.slice(start, end);
    assert.match(revokeButton, /disabled=\{busy\}/);
    assert.doesNotMatch(revokeButton, /closed/);
  });

  test("create and rotate are disabled on a closed job", () => {
    const matches = source.match(/disabled=\{busy \|\| closed\}/g) ?? [];
    assert.ok(matches.length >= 2, `expected at least 2 matches of disabled={busy || closed}, found ${matches.length}`);
  });
});
