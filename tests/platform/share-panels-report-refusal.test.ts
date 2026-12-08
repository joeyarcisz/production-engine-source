/**
 * A revoke that was refused left the producer believing a live link was dead.
 *
 * Both share panels put a dialog in front of the producer saying the URL will
 * stop working immediately, and they agree to it. If the DELETE was refused,
 * nothing on screen changed and nothing was said. They close the modal, and
 * the link goes on serving the call sheet, or the whole production book, to
 * anyone still holding it. That is the one failure in these files with a
 * reader on the other end of it.
 *
 * generate was the mirror image. The panel stayed on "Create share link" with
 * no reason given, which reads as a mis-click rather than a refusal.
 *
 * load was a hang. `if (res.ok) setState(...)` with no else leaves state null
 * forever, and `!state` renders "Loading…", so a failed read sat there for as
 * long as anyone was willing to watch it.
 *
 * The two files are near-identical by design, so this guard covers both and
 * asserts they stay in step: the same action gets the same words.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILES = [
  "components/shared/ShareDocPanel.tsx",
  "components/production-book/ShareBookPanel.tsx",
];

const sources = new Map(
  FILES.map((f) => [f, readFileSync(join(process.cwd(), f), "utf8")]),
);

const MUTATING = /method:\s*"(?:POST|DELETE)"/;

function handlers(source: string): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:const \w+ = (?:async|useCallback)|async function|function )\s?)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a share link that was not created or not revoked says so", () => {
  for (const file of FILES) {
    const source = sources.get(file)!;

    test(`${file}: no handler writes without being able to report a refusal`, () => {
      const writers = handlers(source).filter((h) => MUTATING.test(h.body));
      assert.equal(writers.length, 2, `expected generate and revoke, found ${writers.length}`);

      const silent = writers.filter((h) => !/setFailure/.test(h.body)).map((h) => h.name);
      assert.deepEqual(silent, [], `these handlers cannot report a refusal: ${silent.join(", ")}`);
    });

    test(`${file}: a refused revoke says the link is still live`, () => {
      const revoke = handlers(source).find((h) => h.name === "revoke");
      assert.ok(revoke, "revoke must still exist");
      // Not "something went wrong". The producer needs to know the document is
      // still reachable, because they were about to stop thinking about it.
      assert.match(revoke.body, /still live/);
      assert.match(revoke.body, /can still open it/);
      // Both the non-ok answer and the thrown request have to say it.
      assert.equal(
        (revoke.body.match(/still live/g) ?? []).length,
        2,
        "the res.ok branch and the catch must both report",
      );
    });

    test(`${file}: a failed read does not leave the modal loading forever`, () => {
      const load = handlers(source).find((h) => h.name === "load");
      assert.ok(load, "load must still exist");
      assert.match(load.body, /if \(!res\.ok\)/);
      assert.match(load.body, /setFailure\(/);
      // `!state` still renders "Loading…", so the failure branch has to give
      // the reader something other than that.
      assert.match(source, /failure \? \(/);
      assert.match(source, /Try again/);
    });

    test(`${file}: the message reaches a rendered slot`, () => {
      assert.match(source, /\{failure && \(/);
      assert.match(source, /role="alert"/);
    });
  }

  test("the two panels say the same thing about the same action", () => {
    // They are near-identical by design. A producer who learns what the
    // revoke warning means on a call sheet should read the same sentence on a
    // production book.
    const sentences = FILES.map((f) => {
      const revoke = handlers(sources.get(f)!).find((h) => h.name === "revoke");
      return /setFailure\(\s*\n?\s*"([^"]+)"/.exec(revoke!.body)?.[1];
    });
    assert.ok(sentences[0], "ShareDocPanel must report a revoke failure");
    assert.equal(sentences[0], sentences[1], "the revoke wording must match across both panels");
  });
});
