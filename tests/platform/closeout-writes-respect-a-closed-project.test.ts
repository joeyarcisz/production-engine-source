/**
 * The closed-project banner promised a lock that was never installed.
 *
 * components/wrap/ClosedProjectBanner.tsx was written with a careful honesty
 * boundary. Its comment says the copy "deliberately claims only what is
 * enforced", lists what is enforced, and explicitly declines to say "wrap is
 * read-only" because the other wrap routes still accept a direct request. One
 * item on that list was this:
 *
 *   "the closeout routes really do refuse a write while the project is closed
 *    (`refuseIfProjectClosed` in lib/wrap-access.ts)"
 *
 * `refuseIfProjectClosed` had zero callers. Two of the six closeout write
 * paths blocked a closed project by accident, answering 404, telling a
 * producer their own finished job did not exist. The other four did not block
 * at all: PATCH, DELETE and reopen went straight through on a project that had
 * been closed and archived.
 *
 * The guard is installed now, so the sentence is true. This test is what keeps
 * it true, because the failure mode is silent in both directions: a route can
 * drop the call and nothing turns red, and the banner can grow a new claim
 * with nothing behind it.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

/**
 * Every closeout write path, and the handler in each that must refuse.
 *
 * GET is absent on purpose: reading a finished job is the whole point of the
 * wrap pages, and the banner never claimed otherwise.
 */
const CLOSEOUT_WRITES: Array<{ file: string; handlers: string[] }> = [
  { file: "app/api/wrap/payroll-closeouts/route.ts", handlers: ["POSTInner"] },
  {
    file: "app/api/wrap/payroll-closeouts/[id]/route.ts",
    handlers: ["PATCHInner", "DELETEInner"],
  },
  { file: "app/api/wrap/vendor-closeouts/route.ts", handlers: ["POSTInner"] },
  {
    file: "app/api/wrap/vendor-closeouts/[id]/route.ts",
    handlers: ["PATCHInner", "DELETEInner"],
  },
  {
    file: "app/api/wrap/vendor-closeouts/[id]/reopen/route.ts",
    handlers: ["POSTInner"],
  },
];

/** The body of one `async function <name>(` through the end of the file. */
function handlerBody(source: string, name: string): string {
  const start = source.indexOf(`async function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist to be checked`);
  const next = source
    .slice(start + 1)
    .search(/\nasync function |\nexport const /);
  return next === -1
    ? source.slice(start)
    : source.slice(start, start + 1 + next);
}

test("every closeout write refuses on a closed project", () => {
  for (const { file, handlers } of CLOSEOUT_WRITES) {
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      /import \{ refuseIfProjectClosed \} from "@\/lib\/wrap-access"/,
      `${file} must import the guard`,
    );
    for (const handler of handlers) {
      assert.match(
        handlerBody(source, handler),
        /refuseIfProjectClosed\(/,
        `${file} ${handler} writes to a project and must refuse a closed one`,
      );
    }
  }
});

test("a closed project is refused, not reported missing", () => {
  // The two paths that did block used 404 and a message about the record the
  // producer was holding. `refuseIfProjectClosed` answers 409 and names the
  // action that undoes it, which is the only thing the banner can offer.
  const guard = readFileSync("lib/wrap-access.ts", "utf8");
  assert.match(
    guard,
    /status: 409/,
    "a closed project is a conflict, not a 404",
  );
  assert.match(
    guard,
    /Reopen it to \$\{action\}/,
    "the refusal must carry the way out",
  );

  const vendorCreate = readFileSync(
    "app/api/wrap/vendor-closeouts/route.ts",
    "utf8",
  );
  assert.doesNotMatch(
    vendorCreate,
    /commitment\.project\.deletedAt !== null/,
    "the closed check must not be folded back into the not-found branch",
  );

  const payrollCreate = readFileSync(
    "app/api/wrap/payroll-closeouts/route.ts",
    "utf8",
  );
  assert.doesNotMatch(
    payrollCreate,
    /project\.deletedAt !== null/,
    "the closed check must not be folded back into the not-found branch",
  );
});

test("the banner claims no lock the server does not hold", () => {
  // Comment prose wraps, and the wrap points move whenever a word changes, so
  // the claims are matched against the text with its line breaks and leading
  // asterisks flattened away.
  const banner = readFileSync("components/wrap/ClosedProjectBanner.tsx", "utf8")
    .replace(/\n\s*\*/g, " ")
    .replace(/\s+/g, " ");

  // The claim this test exists to back. If someone rewrites the comment, they
  // should have to decide here whether the new sentence is also enforced.
  assert.match(
    banner,
    /closeout routes really do refuse a write while the project is closed/,
    "the banner's enforcement claim moved; re-check what backs it",
  );

  // And the boundary it draws around itself. The guard is on the closeout
  // routes, not on every wrap route, so the banner must keep saying so.
  assert.match(
    banner,
    /other wrap mutation routes still accept a direct request/,
    "the banner must keep admitting what is NOT locked",
  );
});
