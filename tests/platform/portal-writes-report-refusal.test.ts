/**
 * Six writes on the client portal could be refused without the client
 * learning anything, and this page is the only channel they have.
 *
 * From the client's side of the glass, a refused write and a completed one
 * looked identical: the request form closed, the task list reloaded, the
 * screening page redrew. Nothing said the production team had not heard it.
 *
 *   submitReviewAction is the costliest. A client who approves a cut and sees
 *   nothing assumes it is approved. The production team never got it, and the
 *   cut either sits waiting for a review that already happened or ships
 *   without one.
 *
 *   createRequest is the client's only way to ask for something. Silently
 *   dropping it, and clearing the form on the way out, took the only copy of
 *   a request nobody would ever receive.
 *
 *   handleLogout pushed to the login page whether or not the session was
 *   actually ended. On a shared machine the client walks away believing they
 *   signed out while the cookie is still live and the next person is one Back
 *   press from the project.
 *
 *   deleteAsset never bound the response at all, so a refused delete drew the
 *   row straight back and read as a mis-click on a file still shared.
 *
 * WHAT THIS GUARD ALSO CHECKS
 *
 * No server text reaches this page. The reasoning is written out above
 * loadProjectFiles and predates this change: the client's whole company can
 * read this screen, and an API's account of why it refused is not for them.
 * So the messages are fixed sentences, and readApiError must stay out.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/portal/[projectId]/PortalProjectClient.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
const REPORTS = /reportWriteFailed\(|alert\(/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = async|function )\s?)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a portal write that is refused says so to the client", () => {
  test("no handler writes without being able to report a refusal", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(writers.length >= 6, `expected the write handlers, found ${writers.length}`);

    const silent = writers
      .filter((h) => !REPORTS.test(h.body))
      // Fire-and-forget, and nothing on screen claims otherwise.
      .filter((h) => h.name !== "markNotificationsRead")
      .map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}`,
    );
  });

  test("no server text reaches a client-facing screen", () => {
    // Every message here is a fixed sentence written for the client. The
    // moment one is built from a response body, the portal starts quoting
    // stack-adjacent detail to whoever the client shares their screen with.
    assert.doesNotMatch(source, /readApiError/);
    assert.doesNotMatch(source, /loadFailureMessage/);
    assert.doesNotMatch(
      source,
      /reportWriteFailed\(\s*(?:await|data|json|err|body)/,
      "the sentence must be a literal, not something the server sent",
    );
  });

  test("a failed sign out does not land the client on the login page", () => {
    const logout = handlers().find((h) => h.name === "handleLogout");
    assert.ok(logout, "handleLogout must still exist");
    // The redirect has to sit after the guard. Ahead of it, the page claims a
    // sign-out that did not happen while the cookie is still live.
    assert.ok(
      logout.body.indexOf("if (!res.ok)") < logout.body.indexOf('router.push("/portal/login")'),
      "the refusal must be handled before the redirect",
    );
    assert.match(logout.body, /still signed in/);
  });

  test("a refused request keeps what the client typed", () => {
    const h = handlers().find((x) => x.name === "createRequest");
    assert.ok(h, "createRequest must still exist");
    const clear = /setNewRequestTitle\(""\)/.exec(h.body);
    assert.ok(clear, "createRequest must still clear its field on success");
    assert.ok(
      h.body.indexOf("return;") < clear.index,
      "createRequest clears the field before its guard, discarding an unsent message",
    );
  });

  // Client notes and decisions now go through the review room. Its portal
  // connection names which of the two did not reach anyone, and the composer
  // keeps the note when the save fails.
  test("a refused note or decision in the review room says so and keeps the note", () => {
    const transports = readFileSync(join(process.cwd(), "components/review/transports.ts"), "utf8");
    const portal = transports.slice(transports.indexOf("export function portalTransport"));
    assert.match(portal, /The note was not saved\./);
    assert.match(portal, /The decision was not saved\./);
    const notes = readFileSync(join(process.cwd(), "components/review/ReviewNotes.tsx"), "utf8");
    const submit = notes.slice(notes.indexOf("await transport.addNote("));
    assert.ok(
      submit.indexOf("return;") < submit.indexOf('setBody("")'),
      "the note composer clears the note before checking the save, discarding an unsent note",
    );
  });
});
