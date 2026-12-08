/**
 * A swallowed request failure must not be addable again without saying so.
 *
 * WHAT WENT WRONG
 * The command below is quoted verbatim; its separator is git pathspec
 * syntax, not punctuation, so it carries de-glm-allow-ascii-dash.
 * `git grep -n "[Ss]ilently fail" -- 'app/**\/*.tsx' 'components/**\/*.tsx'`
 * returned 32 hits across 13 files. The clearest was
 * app/app/production/talent-callsheets/TalentCallSheetsClient.tsx, whose catch
 * read `// Silently fail: table stays empty`:
 *
 *     try {
 *       const res = await fetch("/api/production/talent-callsheets");
 *       if (res.ok) setCallSheets(await res.json());
 *     } catch {
 *       // Silently fail: table stays empty
 *     } finally {
 *       setLoading(false);
 *     }
 *
 * Two failures are invisible there, not one. The catch swallows the network
 * throw, and the missing `else` on `if (res.ok)` swallows every 500 and 401
 * without the catch ever running. Both render the component's empty state,
 * "No talent call sheets found.", which is also what a brand-new tenant sees.
 * A producer whose call sheets failed to load could not tell that from their
 * call sheets being gone.
 *
 * WHY A GUARD AND NOT PER-SITE TESTS
 * Per-site tests pass the day someone adds site 95. The failure mode is
 * structural (a handler for a request failure that produces no user-visible
 * effect), so that is what is checked. Behavioural proof that the fix renders
 * differently lives in tests/e2e/failure-honesty.spec.ts, which drives a real
 * 500 through the browser.
 *
 * WHAT THIS CHECKS, EXACTLY
 * Three shapes. Every `catch` guarding a request call, every `.catch(handler)`
 * on a chain containing one, and every `if (res.ok) { ... }` with no failure
 * path, must do one of:
 *   - report to the user (a toast, an error state, a load-failure state), or
 *   - re-throw, or log through console.error / console.warn, or
 *   - carry the marker `failure-honesty: silent because <reason>`.
 * The marker is the escape hatch for a genuinely best-effort call. It is
 * deliberately verbose and deliberately requires a reason, so that choosing
 * silence is a decision someone wrote down rather than a default.
 *
 * THE THIRD SHAPE, AND WHY IT NEEDED ITS OWN RULE
 * The comment at the top of this file already named it: "the missing `else` on
 * `if (res.ok)` swallows every 500 and 401 without the catch ever running".
 * The original rules could not see it, because there is nothing to inspect. A
 * 500 does not throw, so `fetch` resolves, `.ok` is false, the block is
 * skipped, and control leaves the function having done nothing at all:
 *
 *     const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
 *     if (res.ok) {
 *       setDocuments((prev) => prev.filter((doc) => doc.id !== id));
 *     }
 *
 * The producer presses Remove, confirms a destructive dialog, and the row is
 * still there with nothing said. It reads as a broken button rather than a
 * refused delete. There were 21 of these when this rule was added, including
 * a failed workspace switch that left the producer in the wrong workspace and
 * a failed permanent delete on a crew member.
 *
 * Two things are NOT violations, and both were checked against real code
 * rather than assumed:
 *   - an `else`, whose honesty is the same question the first two rules ask
 *     and is not re-asked here;
 *   - `if (res.ok) { ...; return; }` with the failure handling written after
 *     the block, which is the same code the other way up. Both instances,
 *     components/admin/billing/BillingActionButton.tsx and the calendar's
 *     event delete, report correctly.
 *
 * WHAT THIS DOES NOT CLAIM
 * It is a LEXICAL check. It cannot tell whether the copy is good, whether the
 * failure state is visually distinct from the empty state, or whether a
 * handler that calls setSomethingError actually renders that state. It also
 * does not follow a catch that returns a value some caller reports on; those
 * sites take the marker. And it only looks at .tsx under app/ and components/,
 * because that is where a swallowed failure reaches a human.
 *
 * `setState` counts as reporting, which is the loosest rule here and is worth
 * naming. Several pre-existing handlers report through a single reducer-shaped
 * `setState({ ok: false, msg })` or `setState("error")`, and excluding the name
 * would have made the guard fail on code that is already honest. The cost is
 * that a hypothetical `catch { setState(initial) }` would pass. Nothing in the
 * tree does that today; if one appears, tighten this to the argument shape
 * rather than deleting the check.
 *
 * `ok: false` and `ok = false` count too, for the handler that does not report
 * itself but hands a failure result to a caller that does. Both instances were
 * read before this was allowed, rather than assumed:
 *   components/admin/KanbanBoard.tsx      `ok = false` -> the caller reverts the
 *                                         optimistic stage and setToast()s
 *                                         "The stage change could not be saved."
 *   app/app/production/projects/[id]/tabs/CreativeTab.tsx
 *                                         `{ ok: false, error }` -> aggregated
 *                                         into setShotDetailError so partial
 *                                         shot-list data is marked incomplete.
 * A lexical rule cannot follow the value to its consumer, so this is the one
 * place the guard trusts a convention. If `ok: false` ever starts being
 * returned into a void, this is where the hole is.
 *
 * localStorage, clipboard, Date/Intl parsing, and `res.json().catch(() => ...)`
 * body-parse fallbacks are out of scope by construction: none of them is a
 * request failure, and their existing fallbacks are correct.
 */
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const ROOTS = ["app", "components"];

/** Calls that put a request on the wire, directly or through a wrapper. */
const REQUEST_CALL = /\bfetch\s*\(|\bapi\s*\(|\badminJson\b|\badminOk\b/;

/**
 * Evidence that a handler produced a user-visible effect. Broad on purpose:
 * a false pass costs one unreported site, a false failure costs trust in the
 * guard and gets it deleted. Anything this misses can carry the marker.
 */
const REPORTS =
  /toast|set[A-Za-z]*(Error|Note|Message|Result|Status|Warning)|setNotFound|setState|showStatus|onError|alert\(|console\.(error|warn)|throw\b|captureException|reportError|logError|LoadFailureNotice|[Ff]ail|set[A-Za-z]+\(\s*["'](error|failed)|\bok\s*[:=]\s*false/;

/**
 * Comments are not reporting. They are the exact thing that made this bug
 * survive: `// Silently fail: table stays empty` is prose describing an
 * absence, and a naive scan of the raw handler would see the word "fail" and
 * conclude the handler was honest. Strip comments, then look for code.
 */
function codeOnly(body: string): string {
  return body.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

/** The written-down decision to stay quiet. A reason is required after it. */
const SILENCE_MARKER = /failure-honesty:\s*silent because\s+\S+/;

/**
 * Files that still swallow request failures and belong to another lane's
 * working tree, so this change could not touch them. Each entry must STILL
 * violate the rule: a stale entry fails the test, so the list can only shrink.
 */
const OTHER_LANE_FILES: Record<string, string> = {
  "app/app/estimates/EstimateBuilder.tsx": "estimates lane owns app/app/estimates/**",
};

interface Site {
  file: string;
  line: number;
  kind: "catch" | ".catch" | "if (res.ok)";
  body: string;
}

function tsxFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) found.push(path);
    }
  };
  for (const root of ROOTS) walk(root);
  return found.sort();
}

/** Index just past the `}` or `)` that closes the block opened at `open`. */
function matchingClose(source: string, open: number, o: string, c: string) {
  let depth = 1;
  let i = open + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === o) depth++;
    else if (ch === c) depth--;
    i++;
  }
  return i;
}

const lineOf = (source: string, index: number) =>
  source.slice(0, index).split("\n").length;

/**
 * Whether a block's last statement leaves the enclosing function. When it
 * does, whatever follows the block is the failure path.
 */
function exitsAtEnd(body: string): boolean {
  const lines = codeOnly(body)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 && /\b(return|throw)\b/.test(lines[lines.length - 1]);
}

function silentSites(file: string): Site[] {
  const source = readFileSync(file, "utf8");
  const sites: Site[] = [];

  // `try { ...request... } catch (e) { ...handler... }`
  const tryRe = /\btry\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = tryRe.exec(source))) {
    const tryOpen = match.index + match[0].length - 1;
    const tryEnd = matchingClose(source, tryOpen, "{", "}");
    const tryBody = source.slice(tryOpen + 1, tryEnd - 1);
    const catchMatch = source
      .slice(tryEnd, tryEnd + 200)
      .match(/^\s*catch\s*(\([^)]*\))?\s*\{/);
    if (!catchMatch) continue;
    const catchOpen = tryEnd + catchMatch[0].length - 1;
    const catchEnd = matchingClose(source, catchOpen, "{", "}");
    const body = source.slice(catchOpen + 1, catchEnd - 1);
    if (!REQUEST_CALL.test(tryBody)) continue;
    if (REPORTS.test(codeOnly(body)) || SILENCE_MARKER.test(body)) continue;
    sites.push({ file, line: lineOf(source, tryEnd), kind: "catch", body });
  }

  // `.catch((e) => ...)` on a chain that put a request on the wire.
  const catchRe = /\.catch\(\s*(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g;
  while ((match = catchRe.exec(source))) {
    const openParen = source.indexOf("(", match.index + ".catch".length);
    const end = matchingClose(source, openParen, "(", ")");
    const body = source.slice(match.index + match[0].length, end - 1);
    if (REPORTS.test(codeOnly(body)) || SILENCE_MARKER.test(body)) continue;
    const before = source.slice(Math.max(0, match.index - 900), match.index);
    if (!REQUEST_CALL.test(before)) continue;
    // `res.json().catch(() => null)` is a body-parse fallback, not a request.
    if (/\.(json|text)\(\)\s*$/.test(before.slice(-40))) continue;
    sites.push({ file, line: lineOf(source, match.index), kind: ".catch", body });
  }

  // `if (<res>.ok) { ...success... }` with no failure path at all.
  const okRe = /\bif\s*\(\s*[A-Za-z_$][\w$]*\.ok\s*\)\s*\{/g;
  while ((match = okRe.exec(source))) {
    const open = match.index + match[0].length - 1;
    const end = matchingClose(source, open, "{", "}");
    const body = source.slice(open + 1, end - 1);

    const before = source.slice(Math.max(0, match.index - 900), match.index);
    if (!REQUEST_CALL.test(before)) continue;

    const after = source.slice(end);
    if (/^\s*else\b/.test(after)) continue;
    if (exitsAtEnd(body) && REPORTS.test(codeOnly(after.slice(0, 400)))) continue;

    const around = source.slice(Math.max(0, match.index - 300), end + 300);
    if (SILENCE_MARKER.test(around)) continue;

    sites.push({
      file,
      line: lineOf(source, match.index),
      kind: "if (res.ok)",
      body,
    });
  }

  return sites;
}

describe("failure honesty", () => {
  const files = tsxFiles();

  test("finds .tsx to check at all", () => {
    assert.ok(files.length > 100, `only ${files.length} .tsx files found`);
  });

  test("no request failure is swallowed without a written reason", () => {
    const offences = files
      .filter((file) => !(file in OTHER_LANE_FILES))
      .flatMap(silentSites);

    const report = offences
      .map(
        (site) =>
          `  ${site.file}:${site.line} [${site.kind}] handler: ${JSON.stringify(
            site.body.trim().replace(/\s+/g, " ").slice(0, 100),
          )}`,
      )
      .join("\n");

    assert.equal(
      offences.length,
      0,
      `${offences.length} request failure(s) are swallowed with no user-visible effect.\n` +
        `Each one renders a 500 the same as success or the same as an empty workspace.\n\n` +
        `${report}\n\n` +
        `Fix by reporting the failure (LoadFailureNotice for a failed load, toast.error\n` +
        `for a failed write; see lib/failure-honesty.ts), or, if the call is genuinely\n` +
        `best-effort, replace the comment with:\n` +
        `  // failure-honesty: silent because <concrete reason>`,
    );
  });

  test("the other-lane allowlist has not gone stale", () => {
    for (const [file, reason] of Object.entries(OTHER_LANE_FILES)) {
      const sites = silentSites(file);
      assert.ok(
        sites.length > 0,
        `${file} is allowlisted (${reason}) but no longer swallows a request ` +
          `failure. Delete the entry so the guard covers it.`,
      );
    }
  });

  test("the load-failure notice says it is not an empty workspace", () => {
    const source = readFileSync("lib/failure-honesty.ts", "utf8");
    assert.match(
      source,
      /not an empty workspace/,
      "LOAD_FAILURE_DISTINCTION no longer distinguishes a failed load from an " +
        "empty one, which is the entire point of the component.",
    );
  });
});
