/**
 * The client portal must never leave a client on a spinner.
 *
 * Both portal entry pages loaded inside a bare `useEffect`. `!res.ok`
 * redirected, so a refused session was handled, but a THROWN fetch, or a 200
 * whose body is not JSON, rejected the load function, `setLoading(false)`
 * never ran, and the page showed "Loading..." for as long as the client was
 * willing to wait. A proxy or gateway error page is exactly that second shape.
 *
 * Reproduced in a browser by returning `<html>504 Gateway Time-out</html>`
 * with a 200 from /api/portal/me: both requests logged 200 OK, the project
 * data was already in the browser, and the page never rendered it.
 *
 * This is the client's only channel to the production team, so the difference
 * between an honest retry and a black screen is the difference between "the
 * connection dropped" and "my producer sent me a broken link".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGES = [
  "app/portal/[projectId]/PortalProjectClient.tsx",
  "app/portal/page.tsx",
];

/**
 * The body of the `load()` declared inside the page's loading effect.
 *
 * Brace-counted rather than matched on indentation, so nesting a block inside
 * load() cannot silently truncate the body this file then asserts against.
 */
function loadBody(source: string, path: string): string {
  const start = source.indexOf("async function load()");
  assert.notEqual(start, -1, `${path} no longer declares its load() function`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${path}: load() has no body`);

  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail(`${path}: load() body is unbalanced`);
}

for (const path of PAGES) {
  test(`${path} tells the client when it cannot load`, () => {
    const source = readFileSync(path, "utf8");
    const body = loadBody(source, path);

    // Not vacuous: the body must be the real one, with its fetches in it.
    // `fetch(`, not `await fetch(`: the project page awaits a Promise.all of
    // two of them, so the await is on the combinator, not on either call.
    assert.match(body, /fetch\(/, `${path}: parsed a load() with no fetch in it`);

    assert.match(
      body,
      /\}\s*catch\s*\{/,
      `${path}: load() has no catch, so a thrown fetch or a non-JSON 200 leaves the client on the spinner forever`,
    );
    assert.match(
      body,
      /setLoadFailed\(true\)/,
      `${path}: load() catches but records nothing, so the page cannot tell the client anything`,
    );
    assert.match(
      body,
      /setLoading\(false\)/,
      `${path}: load() can exit without clearing loading, which is the spinner that never ends`,
    );

    // And the state has somewhere to render.
    assert.match(
      source,
      /if \(loadFailed\)/,
      `${path}: records the failure and never renders it`,
    );
    assert.match(
      source,
      /setReloadKey/,
      `${path}: reports the failure with no way to retry, which for a client is the same dead end`,
    );
  });
}

test("a failed greeting cannot take the project page down with it", () => {
  const path = PAGES[0];
  const body = loadBody(readFileSync(path, "utf8"), path);

  // The name is a greeting. The page has always been meant to render without
  // it. That was true when /api/portal/me 404s, and has to stay true when
  // its body is unparseable, which is the case that used to blank the page.
  const greeting = body.slice(body.indexOf("if (meRes.ok)"));
  assert.ok(greeting.length > 0, "the greeting branch is gone");
  const parse = greeting.indexOf("meRes.json()");
  const catches = greeting.indexOf("catch");
  assert.notEqual(parse, -1, "the greeting no longer parses a body");
  assert.ok(
    catches !== -1 && catches > parse,
    "the greeting's parse is not caught, so an unreadable name blanks the whole project",
  );
});
