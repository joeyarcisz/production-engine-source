/**
 * Portal access rows are stamped with their workspace, but their projectId is
 * a plain reference. Two checks keep a row from opening another workspace's
 * project:
 *
 *  1. the grant route refuses a project that is not in the admin's workspace;
 *  2. hasProjectAccess refuses any project whose workspace is not the one the
 *     portal session was issued in, so an old or hand-made row cannot open it.
 *
 * tenant-fk-injection.integration.test.ts proves on a real database that
 * assertRelationTenant answers 404 for another workspace's id.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

test("the grant route checks the project's workspace before writing access", () => {
  const source = read("app/api/admin/portal/[projectId]/clients/route.ts");
  const post = source.slice(source.indexOf("async function POST_inner"));

  const guard = post.indexOf("assertRelationTenant(prisma.project, projectId)");
  assert.ok(guard !== -1, "expected assertRelationTenant(prisma.project, projectId) in POST");
  assert.match(post, /if \(deniedProject\) return deniedProject;/);

  const write = post.indexOf("clientProjectAccess.create(");
  assert.ok(write !== -1, "expected the access write");
  assert.ok(guard < write, "the project check must run before the access row is written");
});

test("hasProjectAccess refuses a project from another workspace", () => {
  const source = read("lib/client-auth.ts");
  const fn = source.slice(
    source.indexOf("export async function hasProjectAccess"),
    source.indexOf("export async function authenticateClient"),
  );

  assert.match(
    fn,
    /if \(!tenantId \|\| tenantId !== session\.tenantId\) return false;/,
    "the project's workspace must equal the session's",
  );
  const check = fn.indexOf("tenantId !== session.tenantId");
  const scope = fn.indexOf("enterTenantScope(");
  assert.ok(scope !== -1 && check < scope, "the workspace check must come before entering the scope");
});

test("portal sessions carry the workspace they were issued in", () => {
  const source = read("lib/client-auth.ts");
  const getSession = source.slice(
    source.indexOf("export async function getClientSession"),
    source.indexOf("async function getTenantIdForProject"),
  );
  const returns = getSession.match(/return \{\s*type: "(user|code)",\s*tenantId: session\.tenantId,/g) ?? [];
  assert.equal(returns.length, 2, "both the user and the code session must carry tenantId");
});
