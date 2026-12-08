import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";

/**
 * The three seams that resolve a tenant session directly. Everything else that
 * authenticates does so by calling one of them, so these are roots, not the
 * whole list.
 */
const AUTH_ROOTS = [
  "requireAdminUser",
  "authorizeRequest",
  "getSessionUserFromRequest",
];

/**
 * What a hardcoded name list missed: `lib/prod-co-bid/product-auth.ts` wraps
 * requireAdminUser as `requireProductApiUser`, and four routes authenticate
 * through that name alone. None of the three roots appears in those files, so
 * the filter skipped them and this test passed while checking nothing. All four
 * were unwrapped, and every scoped query in them threw TenantContextError:
 * enterTenantScope (enterWith) does not reach a route body's continuation after
 * an await, which is the whole reason withTenantRoute exists (lib/route-tenant.ts).
 *
 * So the set is DERIVED now: any lib/ function whose body calls a known auth
 * name is itself an auth name, to a fixpoint. A new wrapper joins the set the
 * moment it is written, and this test cannot silently stop looking again.
 */
function authNames(): Set<string> {
  const names = new Set(AUTH_ROOTS);
  const files = collectFiles(resolve("lib"), (name) => name.endsWith(".ts"));
  const functions = files.flatMap((file) =>
    exportedFunctions(readFileSync(file, "utf8")),
  );
  for (let pass = 0; pass < functions.length + 1; pass += 1) {
    let grew = false;
    for (const fn of functions) {
      if (names.has(fn.name)) continue;
      const calls = [...names].some((known) =>
        new RegExp(`\\b${known}\\s*\\(`).test(fn.body),
      );
      if (calls) {
        names.add(fn.name);
        grew = true;
      }
    }
    if (!grew) break;
  }
  return names;
}

test("every session-authenticated API route enters the durable tenant scope", () => {
  const names = authNames();
  assert.ok(
    names.has("requireProductApiUser"),
    "the derivation should follow a wrapper one level down; it is why this test stopped being honest",
  );
  const guard = new RegExp(`\\b(?:${[...names].join("|")})\\s*\\(`);

  const routes = collectFiles(
    resolve("app/api"),
    (name) => name === "route.ts",
  );
  const authenticated = routes.filter((route) =>
    guard.test(stripComments(readFileSync(route, "utf8"))),
  );
  assert.ok(authenticated.length > 100);

  for (const route of authenticated) {
    const source = readFileSync(route, "utf8");
    assert.match(
      source,
      /withTenantRoute/,
      `${relative(process.cwd(), route)} authenticates a tenant session without withTenantRoute`,
    );
  }
});

/** Comments are stripped before matching so a name in prose is not a call. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** Exported functions as {name, body}, bodies brace-balanced from the source. */
function exportedFunctions(raw: string): { name: string; body: string }[] {
  const source = stripComments(raw);
  const found: { name: string; body: string }[] = [];
  const declaration =
    /export\s+(?:async\s+)?function\s+(\w+)|export\s+const\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?\(/g;
  for (let m = declaration.exec(source); m; m = declaration.exec(source)) {
    const open = source.indexOf("{", m.index + m[0].length - 1);
    if (open === -1) continue;
    found.push({
      name: m[1] ?? m[2],
      body: source.slice(open, balancedEnd(source, open)),
    });
  }
  return found;
}

function balancedEnd(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return source.length;
}

function collectFiles(
  directory: string,
  keep: (name: string) => boolean,
): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectFiles(fullPath, keep);
    return keep(entry.name) ? [fullPath] : [];
  });
}
