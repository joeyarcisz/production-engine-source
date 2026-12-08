/**
 * The role half of the build gate: ADMIN_PATHS against the tree it describes.
 *
 * lib/section-guard-scan.ts asks whether every URL is classified. This asks the
 * other question the sidebar bug taught us to ask: does the table agree with
 * the guards that actually run? Two authorities that merely happen to match
 * today is how /app/system/sessions came to be offered to members who were
 * redirected out of it, and 221 route files under /api carry the same kind of
 * requirement.
 *
 * WHY THIS PARSES RATHER THAN GREPS. The requirement is per METHOD, not per
 * file: `GET /api/documents` is open to the `documents` section and
 * `POST /api/documents` is not. Deciding that from the file's text means
 * knowing which exported handler a call sits inside, through the
 * `export const POST = withTenantRoute(POST_inner)` indirection this codebase
 * uses everywhere. A regex answered that wrongly for 84 of 136 files when it
 * was tried (destructured parameters alone broke brace matching) and a table
 * derived from a wrong census would have denied real requests in production.
 * The TypeScript parser is a devDependency and this module is imported only by
 * the check script and the tests, never by the app.
 *
 * `requirePlatformOwner` is deliberately not a seam here. It answers a
 * different question (an allowlist of AuthUser ids, not a role on a Membership)
 * and the shell already asks it.
 */
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ADMIN_PATHS, resolveAdminPath } from "./section-permissions";
import { urlForAppFile } from "./section-guard-scan";

/** Methods Next.js will route to an exported handler of the same name. */
export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export interface AdminGuardFinding {
  file: string;
  url: string;
  method: string;
  message: string;
}

export interface AdminGuardReport {
  /** Handlers that guard but whose (url, method) is not in ADMIN_PATHS. */
  undeclared: AdminGuardFinding[];
  /** (url, method) pairs ADMIN_PATHS claims, whose handler does not guard. */
  unenforced: AdminGuardFinding[];
  /** Both agree a role is needed, but disagree about WHICH role. */
  mismatched: AdminGuardFinding[];
  /** ADMIN_PATHS entries matching no file at all. */
  stale: { prefix: string }[];
  /** Every guarded (file, url, method, level), for tests that want the census. */
  guarded: { file: string; url: string; method: string; level: GuardLevel }[];
}

const PAGE_ROOT = path.join("app", "app");
const API_ROOT = path.join("app", "api");
const PAGE_SEAM = /requireSystemPageAdmin\s*\(/;

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** The authority a guard demands, strongest first. */
export type GuardLevel = "owner" | "admin";

function optionIsTrue(node: ts.CallExpression, option: string): boolean {
  const arg = node.arguments[0];
  if (!arg || !ts.isObjectLiteralExpression(arg)) return false;
  return arg.properties.some(
    (property) =>
      ts.isPropertyAssignment(property) &&
      property.name.getText() === option &&
      property.initializer.kind === ts.SyntaxKind.TrueKeyword,
  );
}

/**
 * The level a call demands, or null if it is not a role guard.
 *
 * FOUR SEAMS, and finding the fourth is why this function is a function.
 * `authorizeRequest({ adminOnly: true })` is a one-line wrapper over
 * `requireAdminUser` (lib/admin-auth.ts) that returns the refusal instead of
 * the user, and 83 route files use it. A census that knew only about
 * `requireSystemAdmin` and `requireAdminUser` reported those files as
 * unguarded, which produced a confident and completely wrong claim: that
 * `DELETE /api/estimates/{id}` had no admin guard while `PUT` did. It has one.
 *
 * `createShareHandlers` (lib/share-route-handler.ts) is the fourth: a factory
 * whose every handler calls `authorizeRequest({ adminOnly: true })` before it
 * does anything. Six share routes export its result directly, so the guard is
 * one module away from the file that serves the URL.
 *
 * `requireAdminUser()` and `authorizeRequest()` with no options ask only for a
 * session and are NOT role guards.
 */
/**
 * Every name a route can guard by, split by what makes the call a guard.
 *
 * Exported so tests can check the list against the tree instead of against
 * itself. The split matters: `authorizeRequest()` bare is a session check and
 * 40-odd portal routes use it that way, so the option is the evidence, not the
 * name.
 */
export const ROLE_GUARD_NAMES = {
  /** A call to these is a role guard on its own. */
  always: ["requireSystemAdmin", "createShareHandlers"],
  /** These guard only when the call carries adminOnly or ownerOnly. */
  onOption: ["requireAdminUser", "authorizeRequest"],
} as const;

const RECOGNISED: readonly string[] = [
  ...ROLE_GUARD_NAMES.always,
  ...ROLE_GUARD_NAMES.onOption,
];

function guardLevel(node: ts.Node): GuardLevel | null {
  // Native account-security routes use a verified session context directly.
  // Count only an explicit rejecting branch, never a boolean role check alone.
  if (ts.isIfStatement(node) && ts.isPrefixUnaryExpression(node.expression) &&
      node.expression.operator === ts.SyntaxKind.ExclamationToken && ts.isReturnStatement(node.thenStatement)) {
    const check = node.expression.operand;
    const refusal = node.thenStatement.expression;
    if (ts.isCallExpression(check) && ts.isIdentifier(check.expression) && check.expression.text === "holdsWorkspaceAdmin" &&
        refusal && ts.isCallExpression(refusal) && ts.isPropertyAccessExpression(refusal.expression) &&
        refusal.expression.expression.getText() === "NextResponse" && refusal.expression.name.text === "json") {
      const options = refusal.arguments[1];
      if (options && ts.isObjectLiteralExpression(options) && options.properties.some((property) =>
        ts.isPropertyAssignment(property) && property.name.getText() === "status" &&
        ts.isNumericLiteral(property.initializer) && property.initializer.text === "403")) return "admin";
    }
  }
  if (!ts.isCallExpression(node)) return null;
  const name = ts.isIdentifier(node.expression) ? node.expression.text : null;
  if (!name || !RECOGNISED.includes(name)) return null;
  if (name === "requireSystemAdmin") {
    return optionIsTrue(node, "ownerOnly") ? "owner" : "admin";
  }
  if (name === "requireAdminUser" || name === "authorizeRequest") {
    return optionIsTrue(node, "adminOnly") ? "admin" : null;
  }
  // Every handler this factory returns guards before it runs.
  if (name === "createShareHandlers") return "admin";
  return null;
}

/**
 * Which exported HTTP methods of this route file reach an admin guard.
 *
 * Follows two indirections, which between them cover every shape in the tree:
 * a handler passed by name to a wrapper (`withTenantRoute(POST_inner)`), and a
 * call to a helper declared in the same file.
 */
export function adminGuardedMethods(file: string): Record<string, GuardLevel | null> {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const methods: readonly string[] = HTTP_METHODS;

  const declared = new Map<string, ts.Node>();
  const exported = new Map<string, ts.Node>();

  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      declared.set(statement.name.text, statement);
      const isExported = statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      );
      if (isExported && methods.includes(statement.name.text)) {
        exported.set(statement.name.text, statement);
      }
    }
    if (ts.isVariableStatement(statement)) {
      const isExported = statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      );
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        declared.set(declaration.name.text, declaration.initializer);
        if (isExported && methods.includes(declaration.name.text)) {
          exported.set(declaration.name.text, declaration.initializer);
        }
      }
    }
    // `export { POST } from "../other/route"`, the re-export shape used by the
    // cinematography route. Nothing local to analyse, so fall back to the file.
    if (
      ts.isExportDeclaration(statement) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (!methods.includes(element.name.text)) continue;
        const local = element.propertyName?.text ?? element.name.text;
        exported.set(element.name.text, declared.get(local) ?? statement);
      }
    }
  }

  // Strongest level found wins, so a handler that asks for an owner is not
  // recorded as merely needing an admin.
  const stronger = (a: GuardLevel | null, b: GuardLevel | null) =>
    a === "owner" || b === "owner" ? "owner" : a ?? b;

  const reaches = (node: ts.Node, seen: Set<ts.Node>): GuardLevel | null => {
    if (seen.has(node)) return null;
    seen.add(node);
    let found: GuardLevel | null = null;
    const visit = (current: ts.Node) => {
      found = stronger(found, guardLevel(current));
      if (ts.isCallExpression(current)) {
        // withTenantRoute(POST_inner): follow handlers passed by name.
        for (const argument of current.arguments) {
          if (!ts.isIdentifier(argument)) continue;
          const target = declared.get(argument.text);
          if (target) found = stronger(found, reaches(target, seen));
        }
        // A call to, or a property read from, a helper declared in this file.
        if (ts.isIdentifier(current.expression)) {
          const target = declared.get(current.expression.text);
          if (target) found = stronger(found, reaches(target, seen));
        }
      }
      // `export const GET = handlers.GET`: follow the object the property
      // comes from, which is how the six share routes are written.
      if (ts.isPropertyAccessExpression(current) && ts.isIdentifier(current.expression)) {
        const target = declared.get(current.expression.text);
        if (target) found = stronger(found, reaches(target, seen));
      }
      ts.forEachChild(current, visit);
    };
    visit(node);
    return found;
  };

  const out: Record<string, GuardLevel | null> = {};
  for (const [method, node] of exported) {
    out[method] = reaches(node, new Set());
  }
  return out;
}

export function scanAdminGuard(root: string): AdminGuardReport {
  const undeclared: AdminGuardFinding[] = [];
  const unenforced: AdminGuardFinding[] = [];
  const mismatched: AdminGuardFinding[] = [];
  const guarded: { file: string; url: string; method: string; level: GuardLevel }[] = [];
  const matched = new Set<string>();

  /** What the table says, and a note that its entry is not stale. */
  const declared = (url: string, method: string): GuardLevel | null => {
    const decision = resolveAdminPath(url, method);
    if (!decision.required) return null;
    matched.add(decision.prefix);
    return decision.level;
  };

  // Pages. One implicit method: a page load is a GET.
  for (const file of walk(path.join(root, PAGE_ROOT))) {
    const rel = path.relative(root, file);
    const url = urlForAppFile(rel);
    if (!url) continue;
    const declaresAdmin = declared(url, "GET");
    const guards = PAGE_SEAM.test(stripComments(readFileSync(file, "utf8")));
    if (guards) guarded.push({ file: rel, url, method: "GET", level: "admin" });
    if (guards && !declaresAdmin) {
      undeclared.push({
        file: rel,
        url,
        method: "GET",
        message:
          `${url} carries a workspace-admin guard but ADMIN_PATHS does not ` +
          `list it, so the sidebar believes a member who holds its section ` +
          `can open it. Add the prefix with the reason, or drop the guard.`,
      });
    }
    if (declaresAdmin && !guards) {
      unenforced.push({
        file: rel,
        url,
        method: "GET",
        message:
          `${url} is listed in ADMIN_PATHS but the page carries no admin ` +
          `guard, so the table hides a row from members who can open it. ` +
          `Call requireSystemPageAdmin(), or remove the entry.`,
      });
    }
  }

  // Routes. Per method, because the requirement is per method.
  for (const file of walk(path.join(root, API_ROOT))) {
    const rel = path.relative(root, file);
    const url = urlForAppFile(rel);
    if (!url) continue;
    const byMethod = adminGuardedMethods(file);
    for (const [method, guards] of Object.entries(byMethod)) {
      const declaresAdmin = declared(url, method);
      if (guards && declaresAdmin && guards !== declaresAdmin) {
        mismatched.push({
          file: rel,
          url,
          method,
          message:
            `${method} ${url} is guarded at the "${guards}" level but ` +
            `ADMIN_PATHS declares "${declaresAdmin}". The gate in ` +
            `lib/route-tenant.ts would ${
              guards === "owner"
                ? "let an admin through to a handler that refuses them"
                : "refuse an admin the handler would have served"
            }. Set { level: "${guards}" } on the entry, or change the guard.`,
        });
      }
      if (guards) guarded.push({ file: rel, url, method, level: guards });
      if (guards && !declaresAdmin) {
        undeclared.push({
          file: rel,
          url,
          method,
          message:
            `${method} ${url} calls an admin guard but ADMIN_PATHS does not ` +
            `require an administrator for it, so lib/route-tenant.ts lets the ` +
            `request through to a handler that then refuses it. Add the ` +
            `prefix with { methods: ["${method}"] }, or drop the guard.`,
        });
      }
      if (declaresAdmin && !guards) {
        unenforced.push({
          file: rel,
          url,
          method,
          message:
            `${method} ${url} is required to be an administrator by ` +
            `ADMIN_PATHS, but the handler carries no admin guard. The gate in ` +
            `lib/route-tenant.ts will now refuse members who could previously ` +
            `call it. Narrow the entry's methods, or add the guard.`,
        });
      }
    }
  }

  const stale = ADMIN_PATHS.filter((entry) => !matched.has(entry.prefix)).map(
    (entry) => ({ prefix: entry.prefix }),
  );

  return { undeclared, unenforced, mismatched, stale, guarded };
}

/**
 * Comments removed, so a guard NAMED in prose is not read as one CALLED.
 * app/app/account/page.tsx explains the redirect in a block comment and is
 * where the redirect lands; requiring an administrator there would lock every
 * member out of their own password screen. The line-comment rule skips `//`
 * preceded by a colon so a `https://` URL in a string survives.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}
