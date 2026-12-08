/**
 * scripts/check-tenancy.mjs, Layer C static guard.
 *
 * Bans in app code:
 *  1. prisma.<scopedModel>.findUnique / findUniqueOrThrow, the documented
 *     extension bypass; use lib/tenant-db wrappers instead.
 *  2. prismaUnsafe outside the allowlist (platform-admin, prisma/, scripts/,
 *     tests/): cross-tenant reads must be explicit and quarantined.
 *
 * Phase-0 hardening (verification matrix 4.6):
 *  H1. Nullable tenantId (`tenantId String?`) on a scoped model.
 *  H2. Single-column @unique (or @@unique omitting tenantId) on a scoped
 *      model's non-token column; ApprovalToken.token and the documented
 *      allowlist pass.
 *  H3. Raw SQL in lib//scripts/ reading a tenant_id-bearing table (derived
 *      from prisma/migrations SQL, self-arming) without a `tenant_id = $n`
 *      bind in the same query string.
 *
 * Tested against planted violations in a temp directory so the repo itself
 * never contains one. H1/H2 cases write CUSTOM schema fixtures; H3 cases
 * plant a fixture migration plus raw-query lib files.
 */
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { checkTenancy } from "../../scripts/check-tenancy.mjs";

const roots: string[] = [];

function makeFixtureRepo(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pe-tenancy-guard-"));
  roots.push(root);
  // Real schema so the guard derives scoped models the same way production does.
  mkdirSync(path.join(root, "prisma"), { recursive: true });
  cpSync(
    path.join(process.cwd(), "prisma", "schema.prisma"),
    path.join(root, "prisma", "schema.prisma")
  );
  mkdirSync(path.join(root, "app", "api", "x"), { recursive: true });
  mkdirSync(path.join(root, "app", "(platform-admin)", "reports"), { recursive: true });
  mkdirSync(path.join(root, "lib"), { recursive: true });
  return root;
}

/** Overwrite the copied real schema with a custom fixture (H1/H2 cases). */
function writeSchema(root: string, models: string): void {
  writeFileSync(path.join(root, "prisma", "schema.prisma"), models);
}

/** Plant a fixture migration SQL file (H3 self-arming cases). */
function writeMigration(root: string, sql: string): void {
  const dir = path.join(root, "prisma", "migrations", "20990101000000_fixture");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "migration.sql"), sql);
}

const KB_PRIVATE_MIGRATION = `-- fixture: the phase-13-style tenant-private chunk table
CREATE TABLE "kb_private_chunks" (
    "id" SERIAL PRIMARY KEY,
    "tenant_id" TEXT NOT NULL,
    "content" TEXT,
    "embedding" vector(1536)
);
`;

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("check-tenancy guard", () => {
  test("flags findUnique on a scoped model in app code", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      // Enters tenant scope so H4 stays silent and only the findUnique rule fires.
      `import { prisma } from "@/lib/prisma";\nimport { withTenantRoute } from "@/lib/route-tenant";\nexport const GET = withTenantRoute(async () =>\n  prisma.membership.findUnique({ where: { id: "m1" } })\n);\n`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /findUnique/);
    assert.match(violations[0].file, /route\.ts$/);
  });

  test("allows findUnique on a platform model", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "lib", "plans.ts"),
      `import { prisma } from "./prisma";\nexport const t = () => prisma.planTier.findUnique({ where: { key: "STUDIO" } });\n`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("flags findUniqueOrThrow on a scoped model", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "lib", "config.ts"),
      `import { prisma } from "./prisma";\nexport const c = () => prisma.tenantConfig.findUniqueOrThrow({ where: { id: "c1" } });\n`
    );
    assert.equal(checkTenancy(root).violations.length, 1);
  });

  test("flags prismaUnsafe outside the allowlist", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      `import { prismaUnsafe } from "@/lib/prisma";\nexport const dynamic = "force-dynamic";\n`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /prismaUnsafe/);
  });

  test("allows prismaUnsafe inside lib/public-tokens.ts (the quarantined token resolver)", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "lib", "public-tokens.ts"),
      `import { prismaUnsafe } from "./prisma";\nexport const resolve = (t: string) => prismaUnsafe.approvalToken.findFirst({ where: { token: t } });\n`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("allows prismaUnsafe inside app/(platform-admin)", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "(platform-admin)", "reports", "page.tsx"),
      `import { prismaUnsafe } from "@/lib/prisma";\nexport default function Page() { return null; }\n`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("clean tree reports zero violations", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      // Scoped route handler: clean under every rule, H4 included.
      `import { prisma } from "@/lib/prisma";\nimport { withTenantRoute } from "@/lib/route-tenant";\nexport const GET = withTenantRoute(async () =>\n  prisma.membership.findMany({ where: { role: "ADMIN" } })\n);\n`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("real schema passes H1/H2 as-is (allowlist covers the documented uniques)", () => {
    // makeFixtureRepo copies the REAL prisma/schema.prisma: ApprovalToken.token
    // and TenantConfig.portalSubdomain are allowlisted, TenantConfig.tenantId
    // @unique is exempt by rule, and the Budget doc comment quoting
    // "@@unique([tenantId," across two comment lines must not fire.
    assert.equal(checkTenancy(makeFixtureRepo()).violations.length, 0);
  });
});

describe("H1 nullable-tenantId ban", () => {
  test("flags tenantId String? on a scoped model, including with trailing attributes", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String  @id
  tenantId String? @default("t_orphan")
  name     String
}
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /nullable/);
    assert.match(violations[0].message, /Widget/);
    assert.equal(violations[0].file, "prisma/schema.prisma");
    assert.equal(violations[0].line, 3);
  });

  test("models with NOT NULL tenantId or no tenantId at all pass", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String
}

model PlanThing {
  id   String @id
  name String
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("a comment mentioning tenantId String? does not fire", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  // tenantId String? would be a violation if it were live
  tenantId String
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });
});

describe("H2 global-unique ban", () => {
  test("flags a single-column @unique on a scoped model's non-token column", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String
  email    String @unique
}
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /@unique on "email"/);
    assert.match(violations[0].message, /Widget/);
    assert.equal(violations[0].line, 4);
  });

  test("still fires through @unique(map: ...) and ignores @unique in comments", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String
  slug     String @unique(map: "widget_slug_key")
  // a comment mentioning @unique must not fire
}
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /@unique on "slug"/);
  });

  test("allowlisted public tokens pass (ApprovalToken.token, TenantConfig.portalSubdomain)", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model ApprovalToken {
  id       String @id
  tenantId String
  token    String @unique
}

model TenantConfig {
  id              String  @id
  tenantId        String  @unique
  portalSubdomain String? @unique
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("the same field name outside its allowlisted model still fires", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model CrewInviteToken {
  id       String @id
  tenantId String
  token    String @unique
}
`
    );
    // Allowlist is keyed Model.field: CrewInviteToken.token is NOT blessed.
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /@unique on "token"/);
  });

  test("@unique on tenantId itself (1:1-per-tenant) is exempt by rule", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model WidgetConfig {
  id       String @id
  tenantId String @unique
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("@@unique omitting tenantId fires; tenant-leading composites pass, including multiline", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String
  key      String
  name     String

  @@unique([tenantId, key])
  @@unique([
    tenantId,
    name
  ])
  @@unique([name])
}
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /@@unique\(\[name\]\) omits tenantId/);
    assert.equal(violations[0].line, 12);
  });

  test("@@unique([tenantId]) alone passes (documented 1:1-per-tenant form)", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model WidgetConfig {
  id       String @id
  tenantId String

  @@unique([tenantId])
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("a global @unique on a NON-scoped model is not H2's business", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model PlanThing {
  id   String @id
  name String @unique
}
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });
});

describe("H3 KB raw-SQL tenant_id grep-assert", () => {
  test("flags a raw query reading a tenant_id-bearing table without a bind", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-private.ts"),
      `export const sql = \`
  SELECT id, content
  FROM kb_private_chunks
  ORDER BY embedding <=> $1
  LIMIT 10
\`;
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /kb_private_chunks/);
    assert.match(violations[0].message, /tenant_id = \$n/);
    assert.equal(violations[0].file, "lib/kb-private.ts");
    assert.equal(violations[0].line, 3);
  });

  test("passes when the same query string carries the tenant_id bind", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-private.ts"),
      `export const sql = \`
  SELECT id, content
  FROM kb_private_chunks
  WHERE tenant_id = $1
  ORDER BY embedding <=> $2
\`;
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });

  test("a bound query elsewhere in the file does not excuse an unbound one", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-private.ts"),
      `export const bound = \`SELECT id FROM kb_private_chunks WHERE tenant_id = $1\`;
export const unbound = \`SELECT id FROM kb_private_chunks LIMIT 5\`;
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.equal(violations[0].line, 2);
  });

  test("JOINs on the armed table are checked too, and scripts/ is scanned", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(
      path.join(root, "scripts", "backfill.mts"),
      `const q = \`SELECT o.id FROM other_table o JOIN kb_private_chunks c ON c.doc_id = o.id\`;
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.equal(violations[0].file, "scripts/backfill.mts");
  });

  test("self-arms from ALTER TABLE ... ADD COLUMN tenant_id migrations", () => {
    const root = makeFixtureRepo();
    writeMigration(
      root,
      `CREATE TABLE "kb_shared_chunks" ("id" SERIAL PRIMARY KEY, "content" TEXT);
ALTER TABLE "kb_shared_chunks" ADD COLUMN "tenant_id" TEXT;
`
    );
    writeFileSync(
      path.join(root, "lib", "kb-shared.ts"),
      `export const sql = \`SELECT id FROM kb_shared_chunks LIMIT 5\`;
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /kb_shared_chunks/);
  });

  test("estimator_chunks-style tables (no tenant_id column) stay exempt", () => {
    const root = makeFixtureRepo();
    // No fixture migration defines tenant_id anywhere: mirrors today's repo,
    // where estimator_chunks is baseline-only and not in prisma/migrations.
    writeFileSync(
      path.join(root, "lib", "kb-baseline.ts"),
      `export const sql = \`SELECT id FROM estimator_chunks ORDER BY embedding <=> $1 LIMIT 5\`;
`
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });
});

describe("adversarial regressions (verify pass, 2026-07-09)", () => {
  test("H1 fires even when the model's closing brace is indented", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String?
  }
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /nullable/);
  });

  test("H2 fires on @@unique with reordered named arguments", () => {
    const root = makeFixtureRepo();
    writeSchema(
      root,
      `model Widget {
  id       String @id
  tenantId String
  slug     String

  @@unique(map: "w_slug", fields: [slug])
}
`
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /omits tenantId/);
  });

  test("H3 fires on schema-qualified reads (FROM public.<table>)", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-qualified.ts"),
      "export const q = `SELECT id FROM public.kb_private_chunks LIMIT 5`;\n"
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
  });

  test("H3 fires on old-style comma joins", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-comma.ts"),
      "export const q = `SELECT c.id FROM other o, kb_private_chunks c LIMIT 5`;\n"
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 1);
  });

  test("H3 fires on string-concatenated and interpolated-table queries", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-concat.ts"),
      'export const q = "SELECT id FROM " + "kb_private_chunks";\n'
    );
    writeFileSync(
      path.join(root, "lib", "kb-interp.ts"),
      'const T = "kb_private_chunks";\nexport const q = `SELECT id FROM ${T} LIMIT 5`;\n'
    );
    const { violations } = checkTenancy(root);
    assert.equal(violations.length, 2);
  });

  test("H3 stays quiet for a bound schema-qualified read and for prose in keyword-free files", () => {
    const root = makeFixtureRepo();
    writeMigration(root, KB_PRIVATE_MIGRATION);
    writeFileSync(
      path.join(root, "lib", "kb-bound.ts"),
      "export const q = `SELECT id FROM public.kb_private_chunks WHERE tenant_id = $1`;\n"
    );
    writeFileSync(
      path.join(root, "lib", "kb-prose.ts"),
      'export const label = "kb_private_chunks ingest status";\n'
    );
    assert.equal(checkTenancy(root).violations.length, 0);
  });
});

describe("H5: foreign-tenant FK injection", () => {
  const HEAD = 'import { prisma } from "@/lib/prisma";\n';

  /**
   * H5 diagnostics only. The fixtures read scoped models outside a tenant
   * scope, which is a real H4 (nested-scope) finding in the same file. These
   * cases are about H5, so filter rather than let the two rules' counts blur.
   */
  function h5(root: string): { file: string; line: number; message: string }[] {
    return checkTenancy(root).violations.filter((v) =>
      v.message.includes("client-supplied relation FK"),
    );
  }

  /** The "schema I cannot read" diagnostic, which is not an FK finding. */
  function unresolvable(root: string): { file: string; line: number; message: string }[] {
    return checkTenancy(root).violations.filter((v) =>
      v.message.includes("could not be resolved to field names"),
    );
  }

  /** Wrap a handler body in a POST route under app/api/x/route.ts. */
  function route(root: string, bodyText: string, extraImports = ""): void {
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      `${HEAD}${extraImports}export async function POST(request: Request) {\n${bodyText}\n}\n`,
    );
  }

  const GUARD =
    "  const denied = await assertRelationTenant(prisma.contact, body.contactId);\n" +
    "  if (denied) return denied;\n";

  test("fires on a client-supplied relation FK in a write payload", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        '  return prisma.project.create({ data: { name: body.title, contactId: body.contactId || null } });',
    );
    const violations = h5(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /contactId/);
    assert.match(violations[0].message, /assertRelationTenant/);
  });

  test("a matching pre-flight above the write clears it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        GUARD +
        '  return prisma.project.create({ data: { contactId: body.contactId || null } });',
    );
    assert.equal(h5(root).length, 0);
  });

  // ---- the nine shapes an earlier draft of this rule missed ----

  test("shape 1: a destructured variable is still client-supplied", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n  const { contactId } = body;\n" +
        "  return prisma.project.create({ data: { contactId } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 2: a helper-function value carrying the body is client-supplied", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  return prisma.project.create({ data: { contactId: pickContact(body) } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 3: connect: { id: body.x }; the lowercase id key", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  return prisma.project.create({\n" +
        "    data: { contact: { connect: { id: body.contactId } } },\n  });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /connect/);
  });

  test("shape 4: a payload assembled into a variable and spread into data", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const contactConnect = { contactId: body.contactId };\n" +
        "  return prisma.project.create({ data: { ...contactConnect, name: 'x' } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 5: optional chaining (body?.x) is not a one-character bypass", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  return prisma.project.create({ data: { contactId: body?.contactId ?? null } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 6: .map() feeding createMany", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  return prisma.activity.createMany({\n" +
        "    data: body.rows.map((row) => ({ contactId: row.contactId })),\n  });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 7: a wrong-model findFirst cannot launder an unrelated column", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const p = await prisma.project.findFirst({\n" +
        '    where: { id: body.projectId, contactId: "never" },\n  });\n' +
        "  return prisma.project.create({ data: { contactId: body.contactId } });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "a project findFirst must not clear a contactId write");
    assert.match(violations[0].message, /contactId/);
  });

  test("shape 8: a value wrapped across lines is still classified", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  return prisma.project.create({\n    data: {\n      contactId:\n" +
        "        body.contactId !== undefined\n          ? body.contactId\n" +
        "          : null,\n    },\n  });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 9: a baseline assignment onto a payload variable", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const data: Record<string, unknown> = {};\n" +
        "  data.contactId = body.contactId || null;\n" +
        "  return prisma.project.update({ where: { id: '1' }, data });",
    );
    assert.equal(h5(root).length, 1);
  });

  // ---- quiet cases: the rule must not cry wolf ----

  test("a matching-model findFirst pre-flight does clear the write", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const c = await prisma.contact.findFirst({ where: { id: body.contactId } });\n" +
        '  if (!c) return new Response("no", { status: 404 });\n' +
        "  return prisma.project.create({ data: { contactId: body.contactId } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("a pre-flight BELOW the write does not clear it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const r = await prisma.project.create({ data: { contactId: body.contactId } });\n" +
        GUARD +
        "  return r;",
    );
    assert.equal(h5(root).length, 1);
  });

  /**
   * Round 2 asserted the opposite of this, that a bare-route-param
   * `assertProjectTenant` covered any projectId write in the function. That was
   * wrong and this test now pins the correction: the guard proves `params.id`
   * is ours, and `body.projectId` is a DIFFERENT value the client chose. The
   * pair below is the whole behaviour: same id clears, different id fires.
   */
  test("assertProjectTenant(params.id) does NOT cover a write of body.projectId", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const denied = await assertProjectTenant(params.id, user.tenantId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.callSheet.create({ data: { projectId: body.projectId } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("assertProjectTenant(params.id) DOES cover a write of that same id", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const denied = await assertProjectTenant(params.id, user.tenantId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.callSheet.create({ data: { projectId: params.id } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("server-derived values, literals, where clauses and non-relation ids stay quiet", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const parent = await prisma.project.findFirst({ where: { contactId: body.contactId } });\n" +
        "  return prisma.callSheet.create({\n" +
        "    data: { projectId: parent.id, scheduleDayId: null, externalId: body.externalId },\n  });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("client components are not scanned: their body is a fetch response", () => {
    const root = makeFixtureRepo();
    mkdirSync(path.join(root, "app", "ui"), { recursive: true });
    writeFileSync(
      path.join(root, "app", "ui", "Editor.tsx"),
      '"use client";\nexport function E({ body, payload }: never) {\n' +
        "  return { contactId: body?.contactId ?? payload.contactId };\n}\n",
    );
    assert.equal(h5(root).length, 0);
  });

  test("guarding one FK does not clear a SIBLING FK onto the same model", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const denied = await assertRelationTenant(prisma.contact, body.contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.season.create({\n" +
        "    data: { contactId: body.contactId, hostContactId: body.hostContactId },\n  });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "hostContactId is a separate id and needs its own check");
    assert.match(violations[0].message, /hostContactId/);
  });

  test("a model match alone does NOT clear a write: the guard must name the id", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const ids: string[] = body.updates.map((u) => u.parentColumnId);\n" +
        "  const denied = await assertRelationTenants(\n" +
        "    ids.map((elementId) => [prisma.boardElement, elementId] as const),\n  );\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.boardElement.updateMany({\n" +
        "    where: { id: '1' },\n    data: { parentColumnId: body.parentColumnId },\n  });",
    );
    // The guard validates `elementId`; the write sends `parentColumnId`. Those
    // may well be the same value, but nothing here proves it, so the rule
    // refuses to assume: name the local after the column it guards.
    assert.equal(h5(root).length, 1);
  });

  // ---- round-3 misses: guards that exist but cannot protect the write ----

  test("a guard inside an if-branch that need not execute does not clear it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  if (!body.parentId) {\n" +
        "    const existing = await prisma.board.findFirst({\n" +
        "      where: { projectId, parentId: null },\n    });\n" +
        "    if (existing) return existing;\n  }\n" +
        "  return prisma.board.create({ data: { parentId: body.parentId || null } });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "the findFirst cannot run when parentId is set");
    assert.match(violations[0].message, /parentId/);
  });

  test("a guard in handler A does not clear an unguarded write in handler B", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      HEAD +
        "export async function POST(request: Request) {\n" +
        "  const body = await request.json();\n" +
        "  const denied = await assertRelationTenant(prisma.contact, body.contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.project.create({ data: { contactId: body.contactId } });\n}\n" +
        "export async function PATCH(request: Request) {\n" +
        "  const body = await request.json();\n" +
        "  return prisma.project.update({\n" +
        "    where: { id: '1' },\n    data: { contactId: body.contactId },\n  });\n}\n",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "PATCH has no guard of its own");
    assert.match(violations[0].message, /contactId/);
  });

  test("a guard that is called but never awaited does not clear it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  assertRelationTenant(prisma.contact, body.contactId);\n" +
        "  return prisma.project.create({ data: { contactId: body.contactId } });",
    );
    assert.equal(h5(root).length, 1, "a floating promise decides nothing");
  });

  test("a guard in a try with a swallowing catch does not clear it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  try {\n" +
        "    const denied = await assertRelationTenant(prisma.contact, body.contactId);\n" +
        "    if (denied) return denied;\n" +
        "  } catch {}\n" +
        "  return prisma.project.create({ data: { contactId: body.contactId } });",
    );
    assert.equal(h5(root).length, 1, "a swallowed guard is not a guard");
  });

  test("bracket assignment onto a payload is still a write", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const data: Record<string, unknown> = {};\n" +
        '  data["clientId"] = body.clientId;\n' +
        "  return prisma.project.update({ where: { id: '1' }, data });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("a for-of loop over client rows is still client data", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  for (const row of body.rows) {\n" +
        "    await prisma.activity.create({ data: { contactId: row.contactId } });\n  }\n" +
        "  return new Response('ok');",
    );
    assert.equal(h5(root).length, 1);
  });

  test("a same-model findFirst cannot launder an UNRELATED FK", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const c = await prisma.contact.findFirst({ where: { id: body.contactId } });\n" +
        "  if (!c) return new Response('no', { status: 404 });\n" +
        "  return prisma.season.create({\n" +
        "    data: { contactId: body.contactId, hostContactId: body.hostContactId },\n  });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "hostContactId is a different id onto the same model");
    assert.match(violations[0].message, /hostContactId/);
  });

  test("a local helper that performs the scoped checks counts for its caller", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      HEAD +
        "async function validateIdentityScope(contactId: string) {\n" +
        "  const ok = await prisma.contact.findFirst({ where: { id: contactId } });\n" +
        "  return ok ? null : 'Contact not found';\n}\n" +
        "export async function POST(request: Request) {\n" +
        "  const body = await request.json();\n" +
        "  const err = await validateIdentityScope(body.contactId);\n" +
        "  if (err) return new Response(err, { status: 400 });\n" +
        "  return prisma.project.create({ data: { contactId: body.contactId } });\n}\n",
    );
    assert.equal(h5(root).length, 0);
  });

  // ---- round 4: the spread shape, invisible to every other matcher ----

  test("shape 10: `...parsed.data` spread into a create; FK named only in the schema", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ contactId: z.string().optional() });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data, name: 'x' } });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "the spread carries contactId with no guard");
    assert.match(violations[0].message, /contactId/);
    assert.match(violations[0].message, /spread/);
  });

  test("shape 11: `...parsed.data` spread into an update (traffic versions PATCH shape)", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ contactId: z.string().optional() });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const current = await prisma.project.findFirst({ where: { id } });\n" +
        "  if (!current) return new Response('no', { status: 404 });\n" +
        "  return prisma.project.update({ where: { id }, data: { ...parsed.data } });",
    );
    const violations = h5(root);
    assert.equal(
      violations.length,
      1,
      "a tenant-filtered `where` proves the ROW is ours, not the rows the FKs point at",
    );
    assert.match(violations[0].message, /contactId/);
  });

  test("a guard above the spread clears it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ contactId: z.string().optional() });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const denied = await assertRelationTenant(prisma.contact, parsed.data.contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.project.create({ data: { ...parsed.data, name: 'x' } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("a spread that is not a write payload is quiet", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ contactId: z.string().optional() });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const merged = { ...parsed.data, extra: 1 };\n" +
        "  return Response.json(merged);",
    );
    assert.equal(h5(root).length, 0);
  });

  // ---- round 4: the implied-model guards no longer clear everything ----

  test("assertProjectTenant(id, …) does NOT clear a different project FK", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const err = await assertProjectTenant(id, session.tenantId);\n" +
        "  if (err) return err;\n" +
        "  return prisma.season.create({ data: { contactId: body.contactId } });",
    );
    assert.equal(
      h5(root).length,
      1,
      "the guard validated the route param, not body.contactId",
    );
  });

  test("assertProjectTenant(id, …) still clears a write of that same id", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const err = await assertProjectTenant(id, session.tenantId);\n" +
        "  if (err) return err;\n" +
        "  return prisma.season.create({ data: { projectId: id } });",
    );
    assert.equal(h5(root).length, 0);
  });

  // ---- round 5: the rest-spread shape ----

  test("shape 12: a rest binding carries the FK into the spread", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ projectId: z.string(), contactId: nullableText });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const { projectId, ...data } = parsed.data;\n" +
        "  return prisma.project.update({ where: { id: projectId }, data: { ...data } });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "contactId rides the rest into data");
    assert.match(violations[0].message, /contactId/);
  });

  test("shape 13: a rest binding in a FUNCTION PARAMETER is client data", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      HEAD +
        "export const tools = {\n" +
        "  update_thing: {\n" +
        "    inputSchema: z.object({ thingId: z.string(), contactId: nullableText }),\n" +
        "    execute: async ({ thingId, ...data }) =>\n" +
        "      prisma.project.updateMany({ where: { id: thingId }, data: { ...data } }),\n" +
        "  },\n};\n",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "the rest of a destructured parameter is client data");
    assert.match(violations[0].message, /contactId/);
  });

  test("a key destructured OUT of the rest does not ride it", () => {
    const root = makeFixtureRepo();
    route(
      root,
      '  const schema = z.object({ projectId: z.string(), contactId: nullableText });\n' +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const { projectId, contactId, ...data } = parsed.data;\n" +
        "  return prisma.project.update({ where: { id: projectId }, data: { ...data } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("a guard on the pulled-out FK clears the rest-spread write", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      HEAD +
        "export const tools = {\n" +
        "  update_thing: {\n" +
        "    inputSchema: z.object({ thingId: z.string(), contactId: nullableText }),\n" +
        "    execute: async ({ thingId, contactId, ...data }) =>\n" +
        "      prisma.project.updateMany({ where: { id: thingId }, data: { ...data,\n" +
        "        contactId: await ownRelationId(prisma.contact, contactId, 'Contact') } }),\n" +
        "  },\n};\n",
    );
    assert.equal(h5(root).length, 0);
  });

  test("a schema key declared through a shared const is still found", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const schema = z.object({ projectId: z.string(), contactId: nullableText });\n" +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
    );
    const violations = h5(root);
    assert.ok(
      violations.some((v) => /contactId/.test(v.message)),
      "`contactId: nullableText` has no `z.` on its value, and was invisible before",
    );
  });

  test("a guard in a SIBLING arrow executor does not clear this one", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "route.ts"),
      HEAD +
        "export const tools = {\n" +
        "  create_thing: {\n" +
        "    inputSchema: z.object({ contactId: nullableText }),\n" +
        "    execute: async (input) =>\n" +
        "      prisma.project.create({ data: { contactId: await ownRelationId(prisma.contact, input.contactId, 'Contact') } }),\n" +
        "  },\n" +
        "  update_thing: {\n" +
        "    inputSchema: z.object({ thingId: z.string(), contactId: nullableText }),\n" +
        "    execute: async ({ thingId, ...data }) =>\n" +
        "      prisma.project.updateMany({ where: { id: thingId }, data: { ...data } }),\n" +
        "  },\n};\n",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "each executor is its own scope");
    assert.match(violations[0].message, /contactId/);
  });

  test("`// tenancy-safe:` is NOT a suppression channel: it was removed", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  // tenancy-safe: this comment must not suppress anything\n" +
        "  return prisma.project.create({ data: { contactId: body.contactId } });",
    );
    assert.equal(h5(root).length, 1, "the escape hatch is gone; guard the write instead");
  });

  // ---- round 6: the two taint sets, and the schemas the harvest could not see ----

  test("shape 13: an ASSIGNMENT-tainted name written as a shorthand FK", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const contactId = body.contactId?.trim() ?? null;\n" +
        "  return prisma.project.create({ data: { contactId, name: 'x' } });",
    );
    const violations = h5(root);
    assert.equal(
      violations.length,
      1,
      "the assignment taint path must reach the shorthand matcher, not just the destructuring one",
    );
    assert.match(violations[0].message, /contactId/);
    assert.match(violations[0].message, /shorthand/);
  });

  test("a guard clears the assignment-tainted shorthand", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const contactId = body.contactId?.trim() ?? null;\n" +
        "  const denied = await assertRelationTenant(prisma.contact, contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.project.create({ data: { contactId, name: 'x' } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("a client root read only as a ternary CONDITION does not taint the shorthand", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const quote = await prisma.quote.findFirst({ where: { id } });\n" +
        "  const contactId = body.attach ? quote.contactId : null;\n" +
        "  return prisma.project.create({ data: { contactId, name: 'x' } });",
    );
    assert.equal(
      h5(root).length,
      0,
      "both branches are server rows; the request only chose between them",
    );
  });

  test("a tainted shorthand inside a nested non-write sub-object is quiet", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const body = await request.json();\n" +
        "  const contactId = body.contactId?.trim() ?? null;\n" +
        "  return prisma.project.update({ where: { id }, data: { payload: { ...body, contactId } } });",
    );
    assert.equal(
      h5(root).length,
      0,
      "a Json column is not the model's contactId FK",
    );
  });

  test("shape 14: a `.extend()` schema spread into a write", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const base = z.object({ name: z.string() });\n" +
        "  const schema = base.extend({ contactId: z.string().optional() });\n" +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "`.extend` declares fields exactly like `z.object`");
    assert.match(violations[0].message, /contactId/);
  });

  test("a guard clears the `.extend()` schema spread", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const base = z.object({ name: z.string() });\n" +
        "  const schema = base.extend({ contactId: z.string().optional() });\n" +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  const denied = await assertRelationTenant(prisma.contact, parsed.data.contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
    );
    assert.equal(h5(root).length, 0);
  });

  test("shape 15: `z.strictObject` declares fields too", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const schema = z.strictObject({ contactId: z.string().optional() });\n" +
        "  const parsed = schema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
    );
    assert.equal(h5(root).length, 1);
  });

  test("shape 16: an IMPORTED schema is resolved across the module boundary", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "schema.ts"),
      'import { z } from "zod";\n' +
        "export const bodySchema = z.object({ contactId: z.string().optional() });\n",
    );
    route(
      root,
      "  const parsed = bodySchema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
      'import { bodySchema } from "./schema";\n',
    );
    const violations = h5(root);
    assert.equal(violations.length, 1, "a cross-file schema must not be a blind spot");
    assert.match(violations[0].message, /contactId/);
  });

  test("a guard clears the imported-schema spread", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "schema.ts"),
      'import { z } from "zod";\n' +
        "export const bodySchema = z.object({ contactId: z.string().optional() });\n",
    );
    route(
      root,
      "  const parsed = bodySchema.safeParse(await request.json());\n" +
        "  const denied = await assertRelationTenant(prisma.contact, parsed.data.contactId);\n" +
        "  if (denied) return denied;\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
      'import { bodySchema } from "./schema";\n',
    );
    assert.equal(h5(root).length, 0);
  });

  test("an imported schema with no relation FK stays quiet", () => {
    const root = makeFixtureRepo();
    writeFileSync(
      path.join(root, "app", "api", "x", "schema.ts"),
      'import { z } from "zod";\n' +
        "export const bodySchema = z.object({ name: z.string(), note: z.string() });\n",
    );
    route(
      root,
      "  const parsed = bodySchema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
      'import { bodySchema } from "./schema";\n',
    );
    assert.equal(h5(root).length, 0);
    assert.equal(unresolvable(root).length, 0, "the schema WAS resolved: it simply has no FK");
  });

  test("an UNRESOLVABLE schema fails loudly instead of harvesting zero keys", () => {
    const root = makeFixtureRepo();
    route(
      root,
      "  const parsed = mysterySchema.safeParse(await request.json());\n" +
        "  return prisma.project.create({ data: { ...parsed.data } });",
      'import { mysterySchema } from "some-package";\n',
    );
    const violations = unresolvable(root);
    assert.equal(violations.length, 1, "a schema H5 cannot read must not pass silently");
    assert.match(violations[0].message, /mysterySchema/);
  });

  test("the real repo is clean: H5 has zero false positives on the shipped tree", () => {
    assert.equal(
      checkTenancy(process.cwd()).violations.length,
      0,
      "check:tenancy must pass on the shipped tree, or the gate gets disabled",
    );
  });
});
