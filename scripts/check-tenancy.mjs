#!/usr/bin/env node
/**
 * Layer C static guard (`npm run check:tenancy`): bans the documented
 * ways around the Prisma tenant-scoping extension:
 *
 *  1. `prisma.<scopedModel>.findUnique/findUniqueOrThrow` in app code:
 *     unique-key lookups bypass where-injection. Use lib/tenant-db wrappers
 *     or a tenant-carrying composite unique.
 *  2. `prismaUnsafe` outside the allowlist (app/(platform-admin)/, lib/prisma.ts,
 *     prisma/, scripts/, tests/): cross-tenant access must be explicit and
 *     quarantined to platform-admin surfaces.
 *  3. H1, nullable-tenantId ban: a scoped model whose scoping column is
 *     `tenantId String?` fails. Scoped business models must be NOT NULL;
 *     models with no tenantId at all (Tenant, PlanTier, StripeEvent) are
 *     unaffected.
 *  4. H2, global-unique ban: a single-column `@unique` on a scoped model's
 *     non-token column breaks per-tenant namespacing. Composite
 *     `@@unique([tenantId, ...])` is the required form. See
 *     GLOBAL_UNIQUE_ALLOWLIST for the documented exceptions.
 *  5. H3, KB raw-SQL tenant_id grep-assert: any raw pg query string in lib/
 *     or scripts/ that reads a raw-SQL table carrying a `tenant_id` column
 *     must contain a `tenant_id = $n` parameterized predicate. Self-arming:
 *     the table set is derived from prisma/migrations/**\/*.sql, so the rule
 *     turns on the moment a migration ships a tenant_id-bearing raw table
 *     (the phase-13 private KB table). Today `estimator_chunks`, the only
 *     raw KB table (lib/estimator-kb.ts), has NO tenant_id column and is
 *     exempt while it stays baseline-only, so the rule passes vacuously.
 *  6. H4, nested-scope ban: a tenant-scoped read in app/ or components/ that
 *     sits outside every tenant-scope entry, which is how a nested async
 *     Server Component 500s a page. Defined in its own delimited BEGIN/END
 *     "H4" block further down; see that comment for the full rule.
 *  6. H5, foreign-tenant FK injection ban: a relation foreign key written
 *     from a CLIENT-SUPPLIED value into a database write, with no MATCHING
 *     tenant-scoped pre-flight above it. The scoping extension rewrites only
 *     the top-level `where` and stamps only a top-level `tenantId`; it never
 *     validates relation FKs inside a write payload, and every schema relation
 *     is a plain `references: [id]`, so Postgres accepts a foreign-tenant FK.
 *     Defined in its own delimited BEGIN/END "H5" block further down; see that
 *     comment for the shapes covered and the documented limits.
 *
 * Scoped models are derived from prisma/schema.prisma (any model with a
 * `tenantId String` column), so the guard can never drift from the schema.
 * Exits 1 with file:line diagnostics on violations.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCAN_DIRS = ["app", "lib", "components"];
const RAW_SQL_SCAN_DIRS = ["lib", "scripts"];
const SCAN_EXT = /\.(ts|tsx|js|jsx|mjs|mts)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "generated"]);

const UNSAFE_ALLOWLIST = [
  /^app\/\(platform-admin\)\//,
  // The isolation machinery itself (defines prismaUnsafe / names it in its
  // fail-closed error guidance).
  /^lib\/prisma\.ts$/,
  /^lib\/tenant-scope\.ts$/,
  // The quarantined public-token resolver: public URLs resolve the tenant
  // FROM the token row, so this lookup necessarily runs unscoped.
  /^lib\/public-tokens\.ts$/,
  // The quarantined login-time identity resolver: at login there is no
  // tenant scope yet, so the user's memberships are read by AuthUser id.
  // The per-request seam (lib/app-auth.ts) re-checks membership INSIDE the
  // tenant scope, so this read grants nothing by itself.
  /^lib\/auth-login\.ts$/,
  // Public client-portal bootstrap resolves the tenant from an unguessable
  // session, setup, access-code, or download token before entering scope.
  /^lib\/client-auth\.ts$/,
  /^lib\/portal-route\.ts$/,
  // The platform-owner command center's cross-tenant read layer. Reachable
  // only behind the platform-owner gate (lib/platform/access.ts).
  /^lib\/platform\//,
  /^prisma\//,
  /^scripts\//,
  /^tests\//,
];

/**
 * H2 allowlist, single-column @unique on a scoped model, keyed "Model.field".
 * A field-level @unique on the `tenantId` column itself is exempt by RULE
 * (it is the 1:1-per-tenant pattern, equivalent to @@unique([tenantId]):
 * keyed on the tenant, it cannot cross tenants) and never needs listing here.
 */
const GLOBAL_UNIQUE_ALLOWLIST = new Set([
  // The documented cross-tenant public-token key (schema.prisma ApprovalToken
  // doc comment, launch-plan convention #4): public URLs resolve the TENANT
  // from the token row via lib/public-tokens.ts; the 64-hex entropy minted by
  // lib/tokens.ts generatePublicToken() is the key and the access control.
  "ApprovalToken.token",
  // Crew timecard sign-off link: a lib/tokens.ts 64-hex public capability
  // token, resolved to its tenant only in lib/public-tokens.ts.
  "TimecardSignoffLink.token",
  "CrewStartPacketLink.token",
  // Review space client link: a lib/tokens.ts 64-hex public capability token,
  // resolved to its tenant only in lib/public-tokens.ts resolveReviewLinkByToken.
  "ReviewLink.token",
  // Workspace invitation lookup key. Only the SHA-256 hash of the 32-byte
  // public token is stored; lib/public-tokens.ts resolves its tenant.
  "MembershipInvite.tokenHash",
  // MCP server API token lookup key. Only the SHA-256 of the 32-byte token is
  // stored; lib/api-tokens.ts resolves its tenant from the row, then re-checks
  // the creating member's role on every call.
  "ApiToken.tokenHash",
  // OAuth connection lookup keys for the same MCP server. Each is the SHA-256
  // of 32 random bytes (the code, the access token, the refresh token);
  // lib/public-tokens.ts resolves the tenant from the row, then
  // lib/oauth/server.ts re-checks the approving member's role on every call.
  "OAuthGrant.codeHash",
  "OAuthGrant.accessTokenHash",
  "OAuthGrant.refreshTokenHash",
  "OAuthGrant.previousRefreshTokenHash",
  // Consumed refresh hashes use the same exact capability lookup to revoke replayed grants.
  "OAuthConsumedRefreshToken.tokenHash",
  // TODO(phase-14): allowlist DEBT, not a lib/tokens.ts public token. The
  // schema comment says "Unique across the platform when set (portal
  // routing)", the subdomain resolves the tenant, so global uniqueness is
  // the point, but it is a human-chosen, enumerable name, not 64-hex
  // entropy. When phase 14 (System → Integrations / portal runtime) wires
  // subdomain routing, either bless this with its own documented resolver
  // (lib/public-tokens.ts-style quarantine) or move it to a platform-level
  // routing table and drop this entry.
  "TenantConfig.portalSubdomain",
  // People-domain clone (module 1): both are unguessable EXTERNAL tokens in
  // the ApprovalToken.token class: schedulerEventId is the scheduling
  // provider's opaque event id (webhook lookup key arrives tenant-blind);
  // unsubscribeToken is minted entropy resolving the tenant from the row.
  "Contact.schedulerEventId",
  "Contact.unsubscribeToken",
  // W-9 public-link key: uuid entropy, resolves the tenant from the row
  // (ApprovalToken.token class). The FILE is behind the authed proxy route.
  "W9Request.token",
  // The no-login invoice pay link. Same mint and same resolver as every other
  // entry in this class: 64 hex from lib/tokens.ts, tenant resolved FROM the
  // row by lib/public-tokens.ts.
  "ClientInvoice.payToken",
  // Stripe's `acct_...` id for the workspace's connected payout account. Not a
  // minted token but the same shape of exemption as Contact.schedulerEventId:
  // an external provider's opaque id that must be globally unique because the
  // Connect webhook arrives tenant-blind and this row is what names the tenant.
  "TenantPaymentAccount.stripeAccountId",
  "Document.token",
  "CompanyDocumentShare.token",
  // Same class and the same mint: 32 random bytes resolving the tenant from
  // the row, through lib/public-tokens.ts. It replaces the donor's design,
  // where a project file's own cuid was the capability and no link could be
  // expired or revoked.
  "ProjectFileShare.token",
  "ClientUser.setupToken",
  "ClientSession.token",
  "ClientAccessCode.code",
  "DownloadableFile.downloadToken",
  "ClientPortalConfig.projectId",
  "SetIssue.approvalHoldId",
  // Project Engine clone (module 2): client-facing share/view links, all
  // unguessable minted tokens resolving the tenant from the row
  // (ApprovalToken.token class; lib/share-tokens + estimate-portal).
  "Brief.shareToken",
  "Estimate.viewToken",
  "Estimate.shareToken",
  // Rate-card version chain: forward FK to the superseding card, same row
  // class as ScopeSnapshot.supersededById (a cuid, not a lookup key).
  "PersonRateCard.supersededByCardId",
  // Projects clone (module 3), unguessable minted public link keys, all in
  // the ApprovalToken.token class (tenant resolves FROM the row):
  "Project.shareToken", // project share link
  "CallSheet.shareToken", // crew call sheet share link
  "TalentCallSheet.shareToken", // talent call sheet share link
  "ShotList.shareToken", // shot list share link
  "ProjectBudget.shareToken", // budget share link
  "ShootDaySchedule.shareToken", // shoot-day schedule share link
  "Treatment.viewToken", // client treatment-deck link (Estimate.viewToken class)
  "CinematographyPlan.shareToken", // revocable/expiring public plan share link
  "CallSheetRecipient.token", // per-recipient distribution token
  "TalentCallSheetRecipient.token", // per-talent distribution token
  "CrewAvailabilityRequest.token", // public /avail/[token] first-touch answer
  "CrewAvailabilityRequest.projectCrewId", // 1:1 with the roster line (Prisma 1:1 FK)
  "CalendarSubscription.token", // private calendar feed link polled by calendar apps
  // Projects clone (module 3), 1:1 cuid FK columns (PersonRateCard.
  // supersededByCardId class: globally-unique cuids, not lookup keys; Prisma
  // 1:1 relations require the single-column @unique on the FK side):
  "CallSheet.scheduleDayId", // call sheet ↔ shoot day 1:1
  "TalentCallSheet.scheduleDayId", // talent call sheet ↔ shoot day 1:1
  "ShootDaySchedule.scheduleDayId", // block schedule ↔ shoot day 1:1
  "ShootDaySchedule.callSheetId", // block schedule ↔ call sheet 1:1
  "ShootDaySchedule.talentCallSheetId", // block schedule ↔ talent sheet 1:1
  "DailyProductionReport.callSheetId", // DPR ↔ call sheet 1:1
  "Treatment.supersededByTreatmentId", // treatment version chain
  "SafetyPlan.projectId", // one safety plan per project
  "TaskBoard.projectId", // one task board per project
  // Platform model (no tenantId): unguessable public share token in the
  // ApprovalToken.token class. Listed defensively / for consistency with
  // that token class; H2 only examines scoped models so this entry is not
  // currently required for the rule to pass.
  "EstimatorShare.token",
]);

/** Must appear in any raw query string that reads a tenant_id-bearing table. */
const TENANT_BIND_RE = /tenant_id\s*=\s*\$\d+/i;

function lowerFirst(name) {
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** 1-based line number of a character offset within `text`. */
function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Neutralize a schema line for attribute matching: blank out double-quoted
 * strings FIRST (so a `//` inside @default("https://…") cannot truncate real
 * attributes: that would fail open), then drop `//`/`///` comments (so a
 * comment mentioning @unique or tenantId String? cannot fire: that would
 * fail noisy).
 */
function stripSchemaLine(line) {
  return line.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/, "");
}

/** Parse prisma models with enough position info for file:line diagnostics. */
function parseModels(schemaText) {
  const models = [];
  // Closing brace may be indented (valid Prisma): anchor on optional leading
  // whitespace so an indented `}` cannot hide a model from the parser.
  const modelRe = /^model\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm;
  for (let m = modelRe.exec(schemaText); m; m = modelRe.exec(schemaText)) {
    models.push({
      name: m[1],
      body: m[2],
      // Line of `model X {`, body line i (0-based, where line 0 is the tail
      // of the header line) sits at schema line headerLine + i.
      headerLine: lineAt(schemaText, m.index),
    });
  }
  return models;
}

/** A model is scoped iff it declares a tenantId String column (incl. String?). */
function isScopedModel(model) {
  return model.body
    .split("\n")
    .some((line) => /^\s*tenantId\s+String/.test(stripSchemaLine(line)));
}

/**
 * H1 + H2, schema-level tenancy rules. Operates on parsed models so line
 * numbers point into prisma/schema.prisma.
 */
function checkSchemaRules(models, violations) {
  const schemaFile = "prisma/schema.prisma";
  for (const model of models) {
    if (!isScopedModel(model)) continue; // ROOT/PLATFORM models unaffected
    const lines = model.body.split("\n");

    lines.forEach((raw, i) => {
      const line = stripSchemaLine(raw);
      const schemaLine = model.headerLine + i;

      // H1, nullable tenantId (trailing attributes on the line are fine).
      if (/^\s*tenantId\s+String\?/.test(line)) {
        violations.push({
          file: schemaFile,
          line: schemaLine,
          message:
            `model "${model.name}": tenantId is nullable (String?); scoped business ` +
            `models must declare \`tenantId String\` NOT NULL so every row is owned`,
        });
      }

      // H2 (field form), single-column @unique on a non-token column.
      // (?<!@) keeps `@@unique(...)` block attributes out; @unique(map: …)
      // still matches on the bare attribute name.
      const field = line.match(/^\s*(\w+)\s+\w/);
      if (field && /(?<!@)@unique\b/.test(line)) {
        const fieldName = field[1];
        // @unique on tenantId itself is the 1:1-per-tenant pattern, keyed on
        // the tenant, it cannot break per-tenant namespacing.
        if (
          fieldName !== "tenantId" &&
          !GLOBAL_UNIQUE_ALLOWLIST.has(`${model.name}.${fieldName}`)
        ) {
          violations.push({
            file: schemaFile,
            line: schemaLine,
            message:
              `model "${model.name}": single-column @unique on "${fieldName}" is a global ` +
              `unique on a scoped model: it breaks per-tenant namespacing; use ` +
              `@@unique([tenantId, ${fieldName}]) (public tokens go on the documented allowlist)`,
          });
        }
      }
    });

    // H2 (block form), @@unique whose column list omits tenantId. Matched on
    // the comment-stripped body (a comment quoting @@unique([tenantId, … must
    // not fire) and multiline-safe: the [...] list may wrap across lines.
    // Decision: @@unique([tenantId]) alone PASSES. It includes tenantId and
    // is exactly the 1:1-per-tenant pattern (same as tenantId @unique).
    const strippedBody = lines.map(stripSchemaLine).join("\n");
    // Named arguments may appear in any order (`@@unique(map: "x", fields:
    // [slug])` is valid Prisma), so locate the first [...] list anywhere in
    // the balanced-paren argument span instead of anchoring it to the open
    // paren.
    const openRe = /@@unique\s*\(/g;
    for (
      let open = openRe.exec(strippedBody);
      open;
      open = openRe.exec(strippedBody)
    ) {
      let depth = 1;
      let end = openRe.lastIndex;
      while (end < strippedBody.length && depth > 0) {
        const ch = strippedBody[end];
        if (ch === "(") depth += 1;
        else if (ch === ")") depth -= 1;
        end += 1;
      }
      const span = strippedBody.slice(openRe.lastIndex, end);
      const list = span.match(/\[([\s\S]*?)\]/);
      if (!list) continue;
      const m = { 1: list[1], index: open.index };
      const columns = m[1]
        .split(",")
        .map((c) => c.split("(")[0].trim()) // tolerate name(sort: …) args
        .filter(Boolean);
      if (!columns.includes("tenantId")) {
        violations.push({
          file: schemaFile,
          line: model.headerLine + lineAt(strippedBody, m.index) - 1,
          message:
            `model "${model.name}": @@unique([${columns.join(", ")}]) omits tenantId; ` +
            `composite uniques on scoped models must lead with the tenant key: ` +
            `@@unique([tenantId, ...])`,
        });
      }
    }
  }
}

function* walk(dir, ext = SCAN_EXT) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name))
        yield* walk(path.join(dir, entry.name), ext);
    } else if (ext.test(entry.name)) {
      yield path.join(dir, entry.name);
    }
  }
}

/**
 * H3 arming scan, the set of raw-SQL table names that carry a tenant_id
 * column, derived from prisma/migrations/**\/*.sql (CREATE TABLE bodies and
 * ALTER TABLE … ADD COLUMN). Prisma-model tables use camelCase "tenantId" in
 * generated SQL, so they never land here unless a model @map's the column to
 * snake_case, and then ANY raw FROM/JOIN on it in code bypasses the Prisma
 * extension anyway, so enforcing the bind is still correct (this is the
 * "or is accessed via raw pg in code" branch of the spec: enforcement only
 * triggers at raw access sites). Today this set is EMPTY: estimator_chunks
 * has no tenant_id and is not in migrations, so H3 passes vacuously until
 * the phase-13 private table's migration ships, then it arms itself.
 */
function tenantIdTablesFromMigrations(rootDir) {
  const tables = new Set();
  const migrationsDir = path.join(rootDir, "prisma", "migrations");
  if (!existsSync(migrationsDir)) return tables;
  const hasTenantIdColumn = /(?:^|[\s,("])tenant_id(?:["\s,)]|$)/i;
  for (const file of walk(migrationsDir, /\.sql$/)) {
    const sql = readFileSync(file, "utf8");
    const createRe =
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?\w+"?\.)?"?(\w+)"?\s*\(([^;]*)\)/gi;
    for (let m = createRe.exec(sql); m; m = createRe.exec(sql)) {
      if (hasTenantIdColumn.test(m[2])) tables.add(m[1]);
    }
    const alterRe =
      /ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?(?:"?\w+"?\.)?"?(\w+)"?[^;]*?ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?tenant_id"?/gi;
    for (let m = alterRe.exec(sql); m; m = alterRe.exec(sql)) tables.add(m[1]);
  }
  return tables;
}

/**
 * Extract string literals (template, double-, single-quoted) with their
 * offsets. Raw pg queries live in template literals; checking the bind
 * WITHIN the same literal is what makes H3 a per-query assertion rather than
 * a per-file one (a bound query elsewhere in the file must not excuse an
 * unbound one). Known limits, both fail-closed or vacuous: nested template
 * literals inside ${…} and quote characters inside JS comments can skew
 * extraction, but can only ever ADD a diagnostic, never hide one.
 */
function* stringLiterals(source) {
  const re =
    /`(?:\\[\s\S]|\$\{[^}]*\}|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    yield { text: m[0], index: m.index };
  }
}

/**
 * H3: every string in lib/ and scripts/ that references a tenant_id-bearing
 * raw table in a query context must carry a `tenant_id = $n` bind. A raw
 * private-lane query that forgets the predicate otherwise fails OPEN by
 * omission: this is the only static backstop the raw pg lane has.
 *
 * Deliberately over-broad (fail-closed): the armed-table token is flagged in
 * ANY string literal lacking the bind, whenever that literal, or any other
 * literal in the same file, contains a SQL query keyword. This closes the
 * evasion shapes a plain `FROM <table>` grep misses: schema-qualified reads
 * (FROM public.t), comma joins (FROM a, t), string-concatenated queries
 * ("SELECT … FROM " + "t"), and interpolated table names (`FROM ${T}`). A
 * prose string naming the table in a query-keyword-bearing file may be
 * flagged too; that noise is accepted: rename the prose or bind the query.
 */
function checkRawSqlTenantBind(rootDir, violations) {
  const tables = tenantIdTablesFromMigrations(rootDir);
  if (tables.size === 0) return; // vacuous until a tenant_id raw table ships
  const QUERY_KEYWORD_RE = /\b(?:select|from|join|update|delete|insert)\b/i;
  const tokenRes = [...tables].map((table) => ({
    table,
    re: new RegExp(`(?:^|[\\s,("\`.])"?${table}"?(?![\\w"])`, "i"),
  }));
  for (const dirName of RAW_SQL_SCAN_DIRS) {
    const dir = path.join(rootDir, dirName);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const rel = path.relative(rootDir, file).split(path.sep).join("/");
      const source = readFileSync(file, "utf8");
      const literals = [...stringLiterals(source)];
      const fileHasQueryKeyword = literals.some((str) =>
        QUERY_KEYWORD_RE.test(str.text),
      );
      for (const str of literals) {
        for (const { table, re } of tokenRes) {
          const read = str.text.match(re);
          if (
            read &&
            !TENANT_BIND_RE.test(str.text) &&
            (QUERY_KEYWORD_RE.test(str.text) || fileHasQueryKeyword)
          ) {
            violations.push({
              file: rel,
              line: lineAt(source, str.index + read.index),
              message:
                `raw SQL references "${table}" (carries tenant_id per prisma/migrations) without a ` +
                `\`tenant_id = $n\` bind in the same query string: the query fails open ` +
                `across tenants; add the parameterized tenant predicate`,
            });
          }
        }
      }
    }
  }
}

/* ===================== BEGIN H4, nested-scope rule ======================
 * Self-contained block. Owns everything between the BEGIN/END markers plus a
 * single `checkNestedScope(...)` call inside checkTenancy(). Keep it whole so
 * concurrent edits to this file merge cleanly.
 *
 * H4, AsyncLocalStorage nested-scope ban. PE enforces tenancy with an ALS
 * store entered by runPageInTenantScope / withTenantRoute / withAppTenant /
 * withPortalRoute / runWithTenant / withTenant. A NESTED async Server
 * Component renders in a LATER React pass, after the parent page's scope has
 * already unwound, so a scoped Prisma read in its body throws
 * TenantContextError and 500s the page. A parent layout's scope does not wrap
 * a page's render either. Every async component that reads scoped data must
 * re-enter scope ITSELF.
 *
 * The rule flags a tenant-scoped DATA ACCESS SITE inside app/ or components/
 * that is not lexically inside a scope-entry call's argument span, and not
 * inside a local function that such a span reaches. Access sites are:
 *   (a) a direct `prisma.<scopedModel>.<method>(` call, and
 *   (b) a call to an imported lib/ symbol that transitively reads a scoped
 *       model without entering scope itself (taint fixpoint over lib/), which
 *       is what catches the indirect shape (a component calling a loader).
 *
 * Comments and string bodies are blanked before analysis so prose and doc
 * comments cannot fire, and `typeof prisma.x.y` type positions are excluded.
 * Reference implementation of the fix:
 * components/admin/traffic/TrafficCockpitSummary.tsx.
 */
// apiV1Route (lib/api-v1/route.ts) runs its handler argument inside the
// token's tenant scope, the same way withTenantRoute does for a session.
const H4_SCOPE_ENTRY =
  "runPageInTenantScope|withTenantRoute|withPortalRoute|runWithTenant|withTenant|withAppTenant|enterTenantScope|apiV1Route";
const H4_SCAN_DIRS = ["app", "components"];
/** The scoping machinery itself, never a taint source. */
const H4_SEAM = new Set([
  "lib/page-tenant.ts",
  "lib/route-tenant.ts",
  "lib/portal-route.ts",
  "lib/tenant-context.ts",
  "lib/prisma.ts",
  "lib/app-auth.ts",
  "lib/api-v1/route.ts",
]);

/** Blank comments and string/template bodies to spaces, preserving offsets. */
function h4BlankNonCode(src) {
  const out = src.split("");
  const blank = (a, b) => {
    for (let i = a; i < b && i < out.length; i++)
      if (out[i] !== "\n") out[i] = " ";
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "/" && n === "/") {
      let j = src.indexOf("\n", i);
      if (j < 0) j = src.length;
      blank(i, j);
      i = j;
    } else if (c === "/" && n === "*") {
      let j = src.indexOf("*/", i + 2);
      j = j < 0 ? src.length : j + 2;
      blank(i, j);
      i = j;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === "\\") j += 2;
        else if (src[j] === c) {
          j++;
          break;
        } else j++;
      }
      blank(i, j);
      i = j;
    } else i++;
  }
  return out.join("");
}

/** Resolve an `@/…` or relative import specifier to a repo-relative file. */
function h4Resolve(rootDir, fromRel, spec) {
  let p;
  if (spec.startsWith("@/")) p = spec.slice(2);
  else if (spec.startsWith("."))
    p = path.posix.normalize(
      path.posix.join(path.posix.dirname(fromRel), spec),
    );
  else return null;
  for (const c of [`${p}.ts`, `${p}.tsx`, `${p}/index.ts`])
    if (existsSync(path.join(rootDir, c))) return c;
  return null;
}

/** Named imports: local name -> { target: relPath, orig: exported name }. */
function h4Imports(rootDir, fromRel, rawSource) {
  const out = new Map();
  const re = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g;
  for (let m = re.exec(rawSource); m; m = re.exec(rawSource)) {
    const target = h4Resolve(rootDir, fromRel, m[2]);
    if (!target) continue;
    for (const piece of m[1].split(",")) {
      const t = piece.trim().replace(/^type\s+/, "");
      if (!t) continue;
      const [orig, local] = t.split(/\s+as\s+/).map((x) => x.trim());
      out.set(local || orig, { target, orig });
    }
  }
  return out;
}

/** Top-level `export (async) function|const NAME` slices, name -> body text. */
function h4TopLevelExports(source) {
  const syms = new Map();
  const re = /^export\s+(?:async\s+)?(?:function|const)\s+(\w+)/gm;
  const starts = [];
  for (let m = re.exec(source); m; m = re.exec(source))
    starts.push({ name: m[1], idx: m.index });
  starts.forEach((s, i) =>
    syms.set(
      s.name,
      source.slice(s.idx, i + 1 < starts.length ? starts[i + 1].idx : source.length),
    ),
  );
  return syms;
}

/**
 * Named declarations with the span running to the next declaration. NOT
 * anchored to the start of a line: several API routes ship minified onto one
 * line, and an anchored match would miss their handlers and fire falsely.
 * Nested declarations simply produce tighter spans, which is conservative.
 */
function h4Declarations(source) {
  /** Index just past the balanced closer for the opener at `open`. */
  const matchPair = (open, o, c) => {
    let depth = 1;
    let i = open + 1;
    while (i < source.length && depth > 0) {
      if (source[i] === o) depth += 1;
      else if (source[i] === c) depth -= 1;
      i += 1;
    }
    return i;
  };
  const out = [];
  const re = /\bfunction\s+(\w+)/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const paren = source.indexOf("(", m.index);
    if (paren < 0) continue;
    let cursor = matchPair(paren, "(", ")"); // past the parameter list
    /**
     * First `{` at generic-depth 0 from `at`. A return type may embed braces
     * inside type arguments (`): Promise<{ a: 1 }> {`); those must not be
     * mistaken for the body.
     */
    const bodyBrace = (at) => {
      let angle = 0;
      for (let i = at; i < source.length; i += 1) {
        const c = source[i];
        if (c === "<") angle += 1;
        else if (c === ">") angle = Math.max(0, angle - 1);
        else if (c === "{" && angle === 0) return i;
        else if (c === ";" || c === "\n") {
          if (angle === 0 && c === ";") return -1; // overload signature, no body
        }
      }
      return -1;
    };
    // A return-type annotation may also itself be a bare object type
    // (`): { a: 1 } {`), so keep taking braced groups until the actual body.
    let end = -1;
    for (let guard = 0; guard < 4; guard += 1) {
      const brace = bodyBrace(cursor);
      if (brace < 0) break;
      const close = matchPair(brace, "{", "}");
      const next = source.slice(close).match(/^\s*\{/);
      if (next) {
        cursor = close;
        continue;
      }
      end = close;
      break;
    }
    if (end < 0) continue;
    out.push({ name: m[1], start: m.index, end });
  }
  return out;
}

/**
 * Fixpoint over lib/: the set of "<relPath>#<exportName>" symbols that read a
 * scoped model (directly or through another tainted lib symbol) WITHOUT
 * entering scope themselves. A symbol whose body enters scope is a safe
 * self-scoping helper and never taints its callers.
 */
function h4TaintedLibSymbols(rootDir, scopedCallRe) {
  const scopeRe = new RegExp(`\\b(?:${H4_SCOPE_ENTRY})\\s*\\(`);
  const mods = new Map();
  const libDir = path.join(rootDir, "lib");
  if (!existsSync(libDir)) return { tainted: new Set() };
  for (const file of walk(libDir, /\.(ts|tsx)$/)) {
    const rel = path.relative(rootDir, file).split(path.sep).join("/");
    if (H4_SEAM.has(rel)) continue;
    const raw = readFileSync(file, "utf8");
    mods.set(rel, {
      rel,
      syms: h4TopLevelExports(h4BlankNonCode(raw)),
      imports: h4Imports(rootDir, rel, raw),
    });
  }
  const tainted = new Set();
  for (let changed = true; changed; ) {
    changed = false;
    for (const mod of mods.values()) {
      for (const [name, body] of mod.syms) {
        const key = `${mod.rel}#${name}`;
        if (tainted.has(key) || scopeRe.test(body)) continue;
        scopedCallRe.lastIndex = 0;
        let hit = scopedCallRe.test(body);
        if (!hit) {
          for (const call of body.matchAll(/\b(\w+)\s*\(/g)) {
            const callee = call[1];
            if (callee === name) continue;
            if (mod.syms.has(callee) && tainted.has(`${mod.rel}#${callee}`)) {
              hit = true;
              break;
            }
            const imp = mod.imports.get(callee);
            if (imp && tainted.has(`${imp.target}#${imp.orig}`)) {
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          tainted.add(key);
          changed = true;
        }
      }
    }
  }
  return { tainted };
}

function checkNestedScope(rootDir, scopedDelegates, violations) {
  if (scopedDelegates.size === 0) return;
  const models = [...scopedDelegates].join("|");
  // `(?<!typeof\s)` keeps `Awaited<ReturnType<typeof prisma.x.findMany>>` type
  // positions out; requiring `(` keeps bare property references out.
  const scopedCallRe = new RegExp(
    `(?<!typeof\\s)\\bprisma\\.(${models})\\.\\w+\\s*\\(`,
    "g",
  );
  const scopeCallRe = new RegExp(`\\b(?:${H4_SCOPE_ENTRY})\\s*\\(`, "g");
  const { tainted } = h4TaintedLibSymbols(rootDir, scopedCallRe);

  for (const dirName of H4_SCAN_DIRS) {
    const dir = path.join(rootDir, dirName);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir, /\.(ts|tsx)$/)) {
      const rel = path.relative(rootDir, file).split(path.sep).join("/");
      const raw = readFileSync(file, "utf8");
      if (/^\s*["']use client["']/.test(raw)) continue; // client components never touch Prisma
      const src = h4BlankNonCode(raw);

      // Argument spans of every scope-entry call in the file.
      const spans = [];
      scopeCallRe.lastIndex = 0;
      for (let m = scopeCallRe.exec(src); m; m = scopeCallRe.exec(src)) {
        let depth = 1;
        let i = scopeCallRe.lastIndex;
        while (i < src.length && depth > 0) {
          const c = src[i];
          if (c === "(") depth += 1;
          else if (c === ")") depth -= 1;
          i += 1;
        }
        spans.push([scopeCallRe.lastIndex, i]);
      }

      // Local functions named inside a scope span run INSIDE that scope, and
      // so does anything they call. This is the `Scoped(() => Page(...))`
      // wrapper shape used across app/**/page.tsx.
      const decls = h4Declarations(src);
      const names = new Set(decls.map((d) => d.name));
      const scopedFns = new Set();
      const seed = (text) => {
        let added = false;
        for (const w of text.matchAll(/\b(\w+)\b/g))
          if (names.has(w[1]) && !scopedFns.has(w[1])) {
            scopedFns.add(w[1]);
            added = true;
          }
        return added;
      };
      for (const [a, b] of spans) seed(src.slice(a, b));
      for (let changed = true; changed; ) {
        changed = false;
        for (const d of decls)
          if (scopedFns.has(d.name) && seed(src.slice(d.start, d.end)))
            changed = true;
      }
      const covered = (i) =>
        spans.some(([a, b]) => i >= a && i < b) ||
        decls.some(
          (d) => scopedFns.has(d.name) && i >= d.start && i < d.end,
        );

      const sites = [];
      scopedCallRe.lastIndex = 0;
      for (let m = scopedCallRe.exec(src); m; m = scopedCallRe.exec(src))
        sites.push({ index: m.index, what: `prisma.${m[1]}.*` });
      for (const [local, imp] of h4Imports(rootDir, rel, raw)) {
        if (!tainted.has(`${imp.target}#${imp.orig}`)) continue;
        for (const call of src.matchAll(new RegExp(`\\b${local}\\s*\\(`, "g")))
          sites.push({ index: call.index, what: `${local}() (${imp.target})` });
      }

      for (const site of sites) {
        if (covered(site.index)) continue;
        violations.push({
          file: rel,
          line: lineAt(src, site.index),
          message:
            `tenant-scoped read \`${site.what}\` runs OUTSIDE any tenant scope: a nested ` +
            `async Server Component renders in a later React pass, after the parent ` +
            `page's runPageInTenantScope has already unwound, so this throws ` +
            `TenantContextError and 500s the page. Wrap this component's own body: ` +
            `\`export default async function X(props) { const { runPageInTenantScope } = ` +
            `await import("@/lib/page-tenant"); return runPageInTenantScope(() => XBody(props)); }\`. ` +
            `Reference: components/admin/traffic/TrafficCockpitSummary.tsx`,
        });
      }
    }
  }
}
/* ====================== END H4, nested-scope rule ======================= */

/* ================= BEGIN H5, foreign-tenant FK injection =================
 * Self-contained block. Owns everything between the BEGIN/END markers plus a
 * single `checkForeignKeyInjection(...)` call inside checkTenancy(). Keep it
 * whole so concurrent edits to this file merge cleanly.
 *
 * H5: the Prisma scoping extension (lib/tenant-scope.ts) rewrites only the
 * TOP-LEVEL `where` and stamps only a TOP-LEVEL `data.tenantId`. It never
 * inspects relation foreign keys inside a write payload, and every schema
 * relation is a plain `references: [id]`, so Postgres accepts a foreign-tenant
 * FK. The row lands stamped with the ATTACKER's tenantId while pointing at the
 * VICTIM's row, and any route that `include`s the relation reads the victim's
 * columns straight back out.
 *
 * The rule flags a RELATION FK, declared in prisma/schema.prisma as a
 * relation onto a tenant-scoped model, whose written value is CLIENT-SUPPLIED
 * (derived from `body`, `parsed.data`, `input`, `payload`, `json`, `raw`,
 * `form`, `args`, or a name destructured from one of those), unless a
 * MATCHING tenant-scoped pre-flight appears above the write.
 *
 * Three shapes are recognized, because all three occur in the tree:
 *   (a) `contactId: body.contactId ?? null`        FK column in a payload
 *   (b) `contact: { connect: { id: body.x } }`     nested relation connect,
 *       whose key is the LOWERCASE `id`, invisible to any `\w+Id` match
 *   (c) `data.contactId = body.contactId`          payload built field by field
 *
 * Matches are collected anywhere in the file EXCEPT inside a `where:` span (a
 * read filter, which the extension does scope). Scanning the whole file rather
 * than only `data:` literals is deliberate: it covers values assembled into a
 * variable and later spread into the payload, `.map()` bodies feeding
 * createMany, and helper-built connect objects, every one of which is a real
 * shape here and all of which a `data:`-span-only rule cannot see.
 *
 * A pre-flight only counts when its DELEGATE MODEL matches the FK's target
 * model AND it names the same id. `prisma.project.findFirst({ where: { id:
 * body.projectId, contactId: "x" } })` therefore does NOT launder an unrelated
 * `contactId` write. See lib/admin-auth.ts assertRelationTenant.
 *
 * Schema resolution for the spread shape (d) reads, in order: the schema a
 * `safeParse`/`parse` binding names, including one imported from a local
 * module, resolved on disk through `@/` and relative specifiers, then the
 * nearest inline schema above the spread. A named parse schema that resolves
 * to NOTHING is reported as its own violation rather than harvesting zero keys
 * and passing, because a silent pass on an unreadable schema is exactly what
 * hid four earlier cross-tenant writes. Imports are followed one hop (two for
 * a re-export); a schema built by a factory or assembled at runtime will trip
 * that diagnostic, and the fix is to declare it inline or guard the FK.
 *
 * KNOWN LIMITS, audited, judged not worth the matcher complexity, and listed
 * so the next reader does not spend a round rediscovering them. Every one is
 * theoretical: no instance exists in the tree.
 *   - a pre-flight is matched by model + id name, not by dataflow, so an
 *     exotic rename between guard and write can still slip past;
 *   - a non-string id (`{"contactId":{"not":"z"}}`) makes the scoped findFirst
 *     match an arbitrary own-tenant row and pass the guard. Prisma then
 *     rejects the write, so that is a 500, not a leak;
 *   - `colRe` requires a bare key, so a QUOTED one (`"contactId": body.x`)
 *     is invisible;
 *   - `propRe`'s accumulator names do not include `row.` / `patch.` / `set.`
 *     prefixes;
 *   - object-literal METHOD shorthand (`async execute(input) { … }`) gets no
 *     function range, and two sibling helpers both named `execute` would
 *     re-merge by name. No such handler table exists;
 *   - `declRe` is `^`-anchored, so an INDENTED `function` declaration creates
 *     no scope. No instances in server files;
 *   - `z.discriminatedUnion` contributes only its first member's keys to a
 *     NAMED schema; each member is still its own anonymous span for the
 *     positional fallback.
 *
 * DELIBERATELY NOT CLIENT ROOTS: do not "fix" this. Route params,
 * `searchParams` and `formData` are not modelled by H5. They are defended by a
 * different convention: a scoped parent/child read filtered on the param,
 * 404ing before the write. That convention held across all 102 audited
 * candidates, and treating params as taint floods the gate with false
 * positives, which is how a gate gets switched off.
 */
const H5_SCAN_DIRS = ["app", "lib"];

/**
 * Roots of attacker-controlled data. Split by directory on purpose:
 *
 *  - REQUEST roots are unambiguous: a variable named `body` / `parsed.data` /
 *    `json` / `raw` / `form` holding a relation FK is a request payload
 *    wherever it appears, including in a lib/ write helper.
 *  - HANDLER roots (`input`, `payload`, `args`, …) mean "the request" in a
 *    route handler or server action, but "a typed internal argument" in lib/,
 *    where the caller has usually already validated it. Treating them as
 *    attacker-controlled inside lib/ produced ~20 findings that were all
 *    server-derived rows threaded through a typed parameter, the kind of
 *    noise that gets a gate switched off, so they are scoped to app/**.
 */
const H5_CLIENT_ROOTS = [
  "body",
  "parsed\\.data",
  "input",
  "payload",
  "args",
  "json",
  "raw",
  "form",
];

/**
 * Files where a handler-shaped parameter name provably holds SERVER data:
 * each one traced by hand to its callers before being listed.
 *
 * This is a PATH allowlist on purpose. An earlier revision excluded `input` /
 * `payload` / `args` as client roots across all of lib/, which is what hid two
 * live bugs (lib/shoot-day.ts, reached from a route with `body` unvalidated,
 * and lib/project-assistant-tools.ts, whose `input` is LLM tool arguments from
 * user chat text). A name-based exclusion silently absorbs every new file that
 * happens to use the name; a path list cannot, and shows up in review.
 */
/**
 * Files whose write payloads carry ids the SERVER derived, not ids a request
 * supplied.
 *
 * What makes an entry safe is NOT that its parameter happens to be called
 * `input` or `args`: parameter-name exclusion is exactly what hid two live
 * cross-tenant writes in an earlier revision, and it is why this is a path
 * list. Safety here rests on two things that have to be checked per file, by
 * reading the callers:
 *
 *   1. the Prisma tenant extension, which scopes every read these helpers do,
 *      so a row they LOADED is already proven to be in the caller's tenant; and
 *   2. a caller-side pre-flight that launders any raw id before it arrives.
 *
 * (2) is the fragile half. `lib/intake/persistence.ts` takes `args.stagingId`
 * and `args.briefId`, which ARE raw client ids; they are safe only because its
 * sole caller resolves both through a scoped `findFirst` first
 * (`lib/intake/pipeline.ts:177,416`). A SECOND caller that skipped that step
 * would silently reopen the hole with no diagnostic. Adding a file here means
 * asserting you traced every caller, so re-trace before adding one, and
 * prefer just guarding the write. There is deliberately NO inline suppression
 * comment: a marker that is cheap to add and can be spelled inside a string
 * literal gets abused, and every site that looked like it needed one turned
 * out to be one redundant scoped `findFirst` away from passing honestly.
 */
const H5_SERVER_DERIVED_FILES = new Set([
  // `input.option` / `input.brief` are already-loaded rows handed down by the
  // estimate pipeline; the ids never originate from a request.
  "lib/estimate-response.ts",
  "lib/estimate-budget.ts",
  // Intake persistence threads staging/brief/estimate rows it just created.
  "lib/intake/persistence.ts",
  // Ledger writers receive a loaded project/commitment row from their callers.
  "lib/commitment-ledger.ts",
  "lib/revenue-ledger.ts",
  "lib/assistant-script.ts",
  // Capture helpers operate on a ScheduleDay row they loaded themselves.
  "lib/shoot-day-capture.ts",
  // A localStorage draft parser with no database write of any kind.
  "lib/estimate-draft.ts",
  // Webhook event builders. The flagged ids land inside the JSON `payload`
  // column, never a relation column, and every caller passes a row it just
  // loaded through the extension or created in the same transaction
  // (lib/quickbooks-sync.ts crew bill, app/api/crew-invoices/[id], and the six
  // project.create sites). Traced 2026-09-23.
  "lib/webhooks.ts",
]);

/**
 * Pre-flight helpers, mapped to the delegate model they validate when the
 * model is implied by the helper rather than spelled in the call.
 */
const H5_MODEL_ARG_GUARDS = [
  "assertRelationTenant",
  // lib/project-assistant-tools.ts, same contract, throws instead of
  // returning a 404 because an LLM tool call is not an HTTP response.
  "ownRelationId",
  "assertRelationTenantOrThrow",
];

const H5_IMPLIED_MODEL_GUARDS = {
  assertProjectTenant: "project",
  // lib/dpr-lock.ts, scoped findFirst on { id, tenantId } plus the wrapped
  // lock, then 404. Strictly stronger than a bare relation check.
  assertDprWritable: "dailyProductionReport",
  hasProjectAccess: "project",
  assertClientInScope: "client",
};

/** Object keys whose spans are READ filters: the extension scopes these. */
const H5_READ_KEY_RE = /(?:^|[^\w$.])where\s*:\s*\{/g;

/** Relation metadata for scoped models: FK columns and relation field names. */
function relationForeignKeys(models, scopedNames) {
  const columns = new Map(); // fk column  -> Set(target model)
  const fields = new Map(); //  relation field -> Set(target model)
  for (const model of models) {
    if (!scopedNames.has(model.name)) continue;
    for (const raw of model.body.split("\n")) {
      const line = stripSchemaLine(raw);
      const decl = line.match(/^\s*(\w+)\s+(\w+)(?:\[\])?\??\s+@relation\((.*)\)/);
      if (!decl) continue;
      const spec = decl[3].match(/fields:\s*\[([^\]]+)\]/);
      if (!spec) continue;
      const target = decl[2];
      if (!scopedNames.has(target)) continue; // only tenant-owned targets leak
      if (!fields.has(decl[1])) fields.set(decl[1], new Set());
      fields.get(decl[1]).add(target);
      for (const column of spec[1].split(",").map((c) => c.trim())) {
        if (!column || column === "tenantId") continue;
        if (!columns.has(column)) columns.set(column, new Set());
        columns.get(column).add(target);
      }
    }
  }
  return { columns, fields };
}

/** End offset of the balanced span opened at `openIndex`. */
function balancedEnd(source, openIndex, open, close) {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return source.length;
}

/**
 * The expression assigned at `start`, read to the end of the entry rather than
 * the end of the line, so a value wrapped across lines is classified whole.
 */
function h5ValueAt(source, start) {
  let depth = 0;
  for (let i = start; i < source.length && i - start < 400; i++) {
    const ch = source[i];
    if ("({[".includes(ch)) depth += 1;
    else if (")}]".includes(ch)) {
      if (depth === 0) return source.slice(start, i);
      depth -= 1;
    } else if ((ch === "," || ch === ";") && depth === 0) {
      return source.slice(start, i);
    }
  }
  return source.slice(start, Math.min(source.length, start + 400));
}

/**
 * The VALUE positions of an expression, with any top-level ternary CONDITION
 * removed. `cond ? a : b` evaluates to `a` or `b`; whatever `cond` reads is a
 * decision, not a value that flows onward. Nesting depth is tracked so a `?`
 * inside a call argument or an object literal is left alone, and `?.` / `??`
 * are not ternaries at all.
 */
function h5ValueBranches(expr) {
  let depth = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    else if (ch === "?" && depth === 0) {
      if (expr[i + 1] === "?" || expr[i + 1] === ".") {
        i += 1;
        continue;
      }
      return expr.slice(i + 1);
    }
  }
  return expr;
}

/**
 * True unless `at` sits inside an object that is the value of some OTHER key,
 * i.e. a nested sub-object which is not itself a write payload.
 *
 * A shorthand is just a name, so unlike the explicit-value matchers it also
 * matches a name folded into a JSON-typed column one level down:
 * `data: { payload: { ...payload, taskId } }` writes a Json blob, not the
 * model's `taskId` FK. Rejecting a brace introduced by a non-write key removes
 * that shape while keeping every object the rule already saw, a top-level
 * `data: { … }`, a nested `create: { … }`, and a bare `const payload = { … }`
 * built for a later `data: payload`, none of which are keyed sub-objects.
 */
function h5IsPayloadShapedKey(source, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i -= 1) {
    const ch = source[i];
    if (ch === "}") depth += 1;
    else if (ch === "{") {
      if (depth === 0) {
        const before = source.slice(Math.max(0, i - 60), i);
        const key = before.match(/(\w+)\s*:\s*$/);
        return !key || /^(?:data|create|update|upsert|createMany|set)$/.test(key[1]);
      }
      depth -= 1;
    }
  }
  return true;
}

/**
 * Recognizer for client-supplied values in ONE file. Includes names
 * destructured from a client root (`const { contactId } = body;`), so the
 * destructured shape is not a one-character bypass. `\\??\\.` accepts optional
 * chaining, `body?.contactId` is exactly as attacker-controlled as
 * `body.contactId`, and treating it otherwise was a real hole.
 */
function h5ClientSourceMatcher(source, roots) {
  const alt = roots.join("|");
  /** Local names that hold client data, tracked so the obvious laundering
   *  shapes are not one-line bypasses. */
  const tainted = new Set();
  // Names that can legitimately appear as a SHORTHAND write key and carry
  // client data, `const { contactId } = body` and `const contactId =
  // body.contactId ?? null` both produce `data: { contactId }`. This is a
  // subset of `tainted`: loop variables, rest names and callback parameters
  // are tainted but are never themselves a `\w+Id` shorthand FK write.
  const shorthand = new Set();
  /** Offsets of `const {...} = body` bindings, the binding itself looks
   *  exactly like a shorthand write payload and must not be flagged. */
  const bindingSpans = [];
  const destructureRe = new RegExp(
    `(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*(?:${alt})\\b`,
    "g",
  );
  for (let m = destructureRe.exec(source); m; m = destructureRe.exec(source)) {
    bindingSpans.push([m.index, m.index + m[0].length]);
    for (const part of m[1].split(",")) {
      const raw = part.split(":").pop().split("=")[0].trim();
      // `const { a, ...rest } = body`, the REST carries every key that was not
      // named, so it is client data under a new name. Missing this is how a
      // rest binding became invisible to the spread matcher.
      const name = raw.replace(/^\.\.\./, "");
      if (!/^\w+$/.test(name)) continue;
      tainted.add(name);
      // A rest name is not a shorthand FK write, so it is not `shorthand`.
      if (!raw.startsWith("...")) shorthand.add(name);
    }
  }
  // A rest binding in a destructured FUNCTION PARAMETER:
  //     execute: async ({ scheduleDayId, ...data }) => …
  // There is no `= body` to anchor on: the parameter itself IS the caller's
  // object, and for an LLM tool executor or a request handler that caller is
  // ultimately the client. Taint alone flags nothing; it only matters if the
  // name then reaches a `data:` spread carrying a schema-declared relation FK.
  const paramRestRe = /\(\s*\{[^{}]*\.\.\.\s*(\w+)\s*\}\s*(?::[^)]*)?\)\s*(?:=>|\{)/g;
  for (let m = paramRestRe.exec(source); m; m = paramRestRe.exec(source)) {
    tainted.add(m[1]);
  }
  // `const contactId = body.contactId?.trim() ?? null;`
  //
  // Only a PURE projection of client data taints. An awaited call or a Prisma
  // read returns SERVER data even when the request body is one of its
  // arguments, `const updated = await updateShootDay(id, body)` holds a
  // database row, not attacker input, and tainting it flagged server-derived
  // values across the tree.
  const assignRe = new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*(?::[^=\\n]+)?=\\s*`, "g");
  for (let m = assignRe.exec(source); m; m = assignRe.exec(source)) {
    const rhs = h5ValueAt(source, m.index + m[0].length);
    if (!new RegExp(`\\b(?:${alt})\\b`).test(rhs)) continue;
    if (/\bawait\b|\b(?:prisma|tx)\./.test(rhs)) continue;
    tainted.add(m[1]);
    // The ASSIGNMENT taint path feeds the shorthand matcher too. Before this,
    // `tainted` and the shorthand consumer read two different sets: a name
    // that arrived as `const contactId = body.contactId ?? null` was tainted
    // but invisible to `data: { contactId }`, which is the same write the
    // destructured spelling gets flagged for.
    //
    // Only a client root in a VALUE position taints the name for that use. A
    // root read solely to make a DECISION hands nothing over:
    //     const renterId = parsed.data.attachToRenter ? quote.renterId : null;
    // both branches are rows the scoping extension already proved own-tenant,
    // and flagging that shorthand is a false positive.
    if (new RegExp(`\\b(?:${alt})\\b`).test(h5ValueBranches(rhs))) shorthand.add(m[1]);
  }
  // `body.rows.map((row) => ({ contactId: row.contactId }))`, the callback
  // parameter carries the client data one level down.
  const callbackRe = new RegExp(
    `\\b(?:${alt})\\b[.?\\[\\]\\w]*\\.(?:map|flatMap|forEach)\\s*\\(\\s*(?:async\\s*)?\\(?\\s*(\\w+)`,
    "g",
  );
  for (let m = callbackRe.exec(source); m; m = callbackRe.exec(source)) tainted.add(m[1]);
  // `for (const row of body.rows)`, same laundering, different syntax.
  const forOfRe = new RegExp(
    `\\bfor\\s*\\(\\s*(?:const|let|var)\\s+(\\w+)\\s+of\\s+[^)]*\\b(?:${alt})\\b`,
    "g",
  );
  for (let m = forOfRe.exec(source); m; m = forOfRe.exec(source)) tainted.add(m[1]);

  const alternatives = [
    // `body.x`, `body?.x`, and a bare `body` handed to a helper.
    `\\b(?:${alt})\\b`,
    // A tainted local counts only as a STANDALONE identifier. Without the
    // lookbehind, `option.contactId` (a database row) would match the name
    // `contactId` destructured from the body elsewhere in the file, a false
    // positive that would flag server-derived values.
    ...[...tainted].map((n) => `(?<![.?]\\s*)\\b${n}\\b`),
  ];
  const clientRe = new RegExp(alternatives.join("|"));
  return {
    isClient: (value) => clientRe.test(value),
    tainted: shorthand,
    isBinding: (at) => bindingSpans.some(([a, b]) => at >= a && at < b),
  };
}

/** Every `\w+Id` token in an expression, the ids a guard or write names. */
function h5IdKeys(expr) {
  // A bare `id` is a real key: it is the route param, and it is what
  // `assertProjectTenant(id, …)` and `findFirst({ where: { id } })` validate.
  // Both sides of the comparison use this function, so it stays symmetric.
  return new Set(expr.match(/\b(?:\w+Id|id)\b/g) ?? []);
}

/**
 * Top-level function ranges, so a pre-flight can be scoped to the handler it
 * actually runs in. A guard in handler A proves nothing about a write in
 * handler B of the same file, and file-scoped matching let exactly that pass.
 */
function h5FunctionRanges(source) {
  const ranges = [];
  const declRe =
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)|^(?:export\s+)?(?:const|let)\s+(\w+)\s*(?::[^=\n]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/gm;
  for (let m = declRe.exec(source); m; m = declRe.exec(source)) {
    const brace = source.indexOf("{", m.index);
    if (brace === -1) continue;
    ranges.push({
      name: m[1] || m[2],
      start: m.index,
      end: balancedEnd(source, brace, "{", "}"),
    });
  }
  // NESTED function expressions given as an object property:
  //     execute: async ({ scheduleDayId, ...data }) => { … }
  //     execute: async (input) => prisma.x.create({ … })
  // Without these, every `tool({ inputSchema, execute })` entry in a builder
  // shares the enclosing exported function's range, so a guard in one tool's
  // executor cleared the FK in a DIFFERENT tool's executor. That is the same
  // over-broad-scope defect as file-scoping, one level down, and it is what
  // hid the update_schedule_day / update_call_sheet writes.
  const nestedRe = /\b(\w+)\s*:\s*(?:async\s*)?(?:\([^()]*\)|\w+)\s*=>/g;
  for (let m = nestedRe.exec(source); m; m = nestedRe.exec(source)) {
    const bodyAt = m.index + m[0].length;
    // A block body ends at its closing brace; a concise body ends at the
    // balanced close of whatever expression follows.
    const nextBrace = source.indexOf("{", bodyAt);
    const onlyWs = nextBrace !== -1 && !/\S/.test(source.slice(bodyAt, nextBrace));
    const end = onlyWs
      ? balancedEnd(source, nextBrace, "{", "}")
      : h5ConciseBodyEnd(source, bodyAt);
    if (end > m.index) ranges.push({ name: m[1], start: m.index, end });
  }
  return ranges;
}

/**
 * End of a concise arrow body, the first `,` or `}` at nesting depth zero.
 */
function h5ConciseBodyEnd(source, at) {
  let depth = 0;
  for (let i = at; i < source.length; i++) {
    const c = source[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) return i;
      depth--;
    } else if (c === "," && depth === 0) return i;
  }
  return source.length;
}

/**
 * True when the call at `at` has its result CONSUMED, awaited, assigned,
 * returned, negated, or passed into something like Promise.all([...]).
 *
 * A call sitting alone as an expression statement with no `await` is a floating
 * promise: it decides nothing, the handler races past it, and the write happens
 * regardless. Checking the preceding token rather than demanding an adjacent
 * `await` keeps the legitimate `Promise.all([ prisma.x.findFirst(...) ])` shape
 * working, which a stricter rule flagged as false positives.
 */
function h5IsConsumed(text, at) {
  let i = at - 1;
  while (i >= 0 && /\s/.test(text[i])) i--;
  if (i < 0) return false; // start of file: nothing consumes it
  const before = text.slice(Math.max(0, i - 5), i + 1);
  if (/\bawait$/.test(before) || /\breturn$/.test(before)) return true;
  // `;` or a block brace means a fresh statement: nothing takes the value.
  return !";{}".includes(text[i]);
}

/**
 * Blank the body of any `try` whose `catch` neither rethrows nor returns.
 * A guard in there can be skipped at runtime without the handler noticing, so
 * it must not count. Length is preserved so offsets stay valid. The common real
 * shape (`catch (error) { logError(...); return NextResponse.json(..., 500) }`)
 * returns, so it is NOT treated as swallowing and those guards still count.
 */
function h5BlankSwallowedTries(text) {
  const out = text.split("");
  const tryRe = /\btry\s*\{/g;
  for (let m = tryRe.exec(text); m; m = tryRe.exec(text)) {
    const open = text.indexOf("{", m.index);
    const end = balancedEnd(text, open, "{", "}");
    const after = text.slice(end, end + 200);
    const cat = after.match(/^\s*catch\s*(?:\([^)]*\))?\s*\{/);
    if (!cat) continue;
    const catchOpen = end + cat[0].length - 1;
    const catchBody = text.slice(catchOpen, balancedEnd(text, catchOpen, "{", "}"));
    if (/\b(?:throw|return)\b/.test(catchBody)) continue; // handled, not swallowed
    for (let i = open; i < end; i++) if (out[i] !== "\n") out[i] = " ";
  }
  return out.join("");
}

/**
 * Pre-flights above `cutoff`, as {model, keys} records. A guard counts for a
 * write only when its MODEL matches the FK's target and it names the same id,
 * which is what stops an unrelated findFirst from laundering a column.
 */
function h5Preflights(rawPrefix, source = null, ranges = []) {
  const prefix = h5BlankSwallowedTries(rawPrefix);
  const guards = [];
  // A local helper that performs the scoped checks itself, e.g.
  // validateIdentityScope() in production/projects/[id]/travel/route.ts:
  // counts for its CALLER. Resolved one level deep, which covers the shape in
  // the tree without turning this into a call-graph analysis.
  if (source) {
    for (const fn of ranges) {
      if (!new RegExp(`\\b${fn.name}\\s*\\(`).test(prefix)) continue;
      guards.push(...h5Preflights(source.slice(fn.start, fn.end)));
    }
  }
  // assertRelationTenants([[prisma.contact, x], [prisma.opportunity, y]])
  const pairRe = /\[\s*(?:prisma|tx|client)\.(\w+)\s*,\s*([^\]]+)\]/g;
  for (let m = pairRe.exec(prefix); m; m = pairRe.exec(prefix)) {
    guards.push({ model: m[1], keys: h5IdKeys(m[2]) });
  }
  // assertRelationTenant(prisma.contact, x)
  const singleRe = new RegExp(
    `(?:${H5_MODEL_ARG_GUARDS.join("|")})\\s*\\(\\s*(?:prisma|tx|client)\\.(\\w+)\\s*,\\s*([\\s\\S]{0,200}?)[,)]`,
    "g",
  );
  for (let m = singleRe.exec(prefix); m; m = singleRe.exec(prefix)) {
    if (!h5IsConsumed(prefix, m.index)) continue;
    guards.push({ model: m[1], keys: h5IdKeys(m[2]) });
  }
  // prisma.contact.findFirst({ where: { id: x } }), the hand-rolled form.
  const findRe = /(?:prisma|tx|client)\.(\w+)\.findFirst(?:OrThrow)?\s*\(/g;
  for (let m = findRe.exec(prefix); m; m = findRe.exec(prefix)) {
    if (!h5IsConsumed(prefix, m.index)) continue;
    const open = prefix.indexOf("(", m.index);
    if (open === -1) continue;
    const span = prefix.slice(open, balancedEnd(prefix, open, "(", ")"));
    // Only the `id:` argument proves identity; other where columns do not.
    const idArg = span.match(/\bid\s*:\s*([^,}\n]+)/);
    const keys = idArg ? h5IdKeys(idArg[1]) : new Set();
    // A bare `id` (route param) carries no \w+Id token; record the model so a
    // same-model write can still match on model alone.
    // NO `bare` here. A findFirst without an `id:` argument does not identify
    // the row the write points at, `prisma.board.findFirst({ where: {
    // projectId, parentId: null } })` sits on a branch that cannot even run
    // when the attack value is present, yet an earlier revision let it clear
    // every Board FK in the file. Only the explicit helpers below imply a
    // model without naming an id.
    if (idArg && keys.size > 0) guards.push({ model: m[1], keys });
    // A scoped existence check on a JOIN model, e.g.
    // prisma.projectLocation.findFirst({ where: { projectId, locationId } }),
    // validates the named FK just as well, PROVIDED the filter carries the same
    // value the write does. A literal (`contactId: "never"`) shares no token, so
    // it still cannot launder an unrelated column.
    for (const entry of span.matchAll(/(\w+Id)\s*(?::\s*([^,}\n]+)|(?=\s*[,}]))/g)) {
      const column = entry[1];
      if (column === "tenantId") continue;
      guards.push({ column, keys: entry[2] ? h5IdKeys(entry[2]) : new Set([column]) });
    }
  }
  // assertProjectTenant(id, …) / hasProjectAccess(id) / assertClientInScope(id)
  //
  // These imply their model, but they do NOT clear every FK onto it. The keys
  // come from the FIRST argument, the id actually validated. A bare route
  // param (`assertProjectTenant(id, session.tenantId)`) yields the key `id`,
  // which matches a write of `projectId: id` and nothing else; a write of
  // `projectId: body.projectId` in the same function still fires. There is no
  // unconditional pass left in this rule.
  for (const [helper, model] of Object.entries(H5_IMPLIED_MODEL_GUARDS)) {
    const re = new RegExp(`\\b${helper}\\s*\\(`, "g");
    for (let m = re.exec(prefix); m; m = re.exec(prefix)) {
      if (!h5IsConsumed(prefix, m.index)) continue;
      const open = prefix.indexOf("(", m.index);
      if (open === -1) continue;
      const args = prefix.slice(open + 1, balancedEnd(prefix, open, "(", ")") - 1);
      const first = args.split(",")[0] ?? "";
      guards.push({ model, keys: h5IdKeys(first) });
    }
  }
  return guards;
}

/** True when some pre-flight validated `column` against `target`. */
function h5IsGuarded(guards, column, targets, value) {
  const wanted = new Set([...targets].map(lowerFirst));
  const keys = new Set([column, ...h5IdKeys(value)]);
  const overlaps = (g) => [...g.keys].some((k) => keys.has(k));
  // A model match alone is NEVER enough: the guard must also name the same id.
  // There is no unconditional pass: every branch below tests key overlap.
  return guards.some((g) =>
    g.column
      ? g.column === column && overlaps(g)
      : wanted.has(g.model) && overlaps(g),
  );
}

/**
 * The names bound alongside a rest element, for every `{ a, b, ...rest }`
 * pattern that introduces `rest`. Those keys are consumed by the pattern and
 * cannot travel inside the rest object.
 */
function h5RestBoundNames(source, restName) {
  const names = new Set();
  if (!/^\w+$/.test(restName)) return names;
  const re = new RegExp(`\\{([^{}]*)\\.\\.\\.\\s*${restName}\\s*\\}`, "g");
  for (let m = re.exec(source); m; m = re.exec(source)) {
    for (const part of m[1].split(",")) {
      const name = part.split(":").pop().split("=")[0].trim();
      if (/^\w+$/.test(name)) names.add(name);
    }
  }
  return names;
}

/**
 * Every object-literal span that declares Zod fields.
 *
 * Matching only `z.object({`, the original spelling, made four real schema
 * builders invisible, and a spread validated by one of them harvested ZERO
 * keys and passed silently. `z.strictObject` / `z.looseObject` are the same
 * constructor with a different unknown-key policy, and `Base.extend({ … })`
 * is how half the tree adds fields to a shared base. `z.discriminatedUnion`
 * needs nothing extra: its members are `z.object` calls, each of which is its
 * own span here.
 *
 * Each span records the `const NAME =` it belongs to, when it has one, plus
 * the identifiers between that `=` and the span, for `Base.extend({ … })`
 * that is `Base`, whose keys the extended schema also carries.
 */
const H5_SCHEMA_SPAN_RE =
  /\bz\s*\.\s*(?:object|strictObject|looseObject)\s*\(\s*\{|\.\s*extend\s*\(\s*\{/g;

function h5SchemaSpans(source) {
  const spans = [];
  for (const m of source.matchAll(H5_SCHEMA_SPAN_RE)) {
    const brace = source.indexOf("{", m.index);
    if (brace < 0) continue;
    const body = source.slice(brace, balancedEnd(source, brace, "{", "}"));
    // ANY `\w+Id` key inside the span, whatever its value expression.
    // Requiring `: z.` missed every field declared through a shared const.
    const keys = new Set([...body.matchAll(/\b(\w+Id)\s*:/g)].map((k) => k[1]));
    const before = source.slice(Math.max(0, m.index - 300), m.index);
    const decl = before.match(
      /(?:const|let|var)\s+(\w+)\s*(?::[^=\n]+)?=\s*([\w.$()"'[\],\s]*)$/,
    );
    spans.push({
      at: m.index,
      keys,
      name: decl ? decl[1] : null,
      bases: decl ? [...decl[2].matchAll(/\b([A-Za-z_$][\w$]*)\b/g)].map((b) => b[1]) : [],
    });
  }
  return spans;
}

/** Schema name → its `\w+Id` keys, with `.extend` / base references folded in. */
function h5NamedSchemas(spans, inherited = new Map()) {
  const named = new Map(inherited);
  for (const s of spans) {
    if (!s.name) continue;
    const set = new Set(named.get(s.name) ?? []);
    for (const k of s.keys) set.add(k);
    named.set(s.name, set);
  }
  // Two passes settle a base declared after the schema that extends it.
  for (let pass = 0; pass < 2; pass += 1) {
    for (const s of spans) {
      if (!s.name) continue;
      const set = named.get(s.name);
      for (const b of s.bases) {
        if (b === s.name) continue;
        for (const k of named.get(b) ?? []) set.add(k);
      }
    }
  }
  return named;
}

/** A local module specifier resolved to a file on disk, or null. */
function h5ResolveModule(rootDir, fromFile, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(rootDir, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // a package import is never a local schema
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Schemas a file imports, resolved one hop (plus one more for a re-export).
 * `unresolved` holds every imported name the harvest could NOT tie to a schema
 * span, most are ordinary imports, and it is consulted only for a name that
 * is actually used as a parse schema.
 */
function h5ImportedSchemas(rootDir, file, source, depth = 1) {
  const named = new Map();
  const unresolved = new Set();
  const importRe = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  for (const m of source.matchAll(importRe)) {
    const names = m[1]
      .split(",")
      .map((n) => n.split(/\s+as\s+/).pop().trim())
      .filter((n) => /^\w+$/.test(n));
    if (names.length === 0) continue;
    const target = h5ResolveModule(rootDir, file, m[2]);
    let modSource = null;
    if (target) {
      try {
        modSource = readFileSync(target, "utf8");
      } catch {
        modSource = null;
      }
    }
    if (modSource === null) {
      for (const n of names) unresolved.add(n);
      continue;
    }
    const modNamed = h5NamedSchemas(h5SchemaSpans(modSource));
    if (depth > 0) {
      const deeper = h5ImportedSchemas(rootDir, target, modSource, depth - 1).named;
      for (const [k, v] of deeper) if (!modNamed.has(k)) modNamed.set(k, v);
    }
    for (const n of names) {
      if (modNamed.has(n)) named.set(n, modNamed.get(n));
      else unresolved.add(n);
    }
  }
  return { named, unresolved };
}

/**
 * `const parsed = someSchema.safeParse(body)`, the local name bound to a parse
 * RESULT, mapped to the schema expression that produced it. A spread of that
 * name carries exactly that schema's fields, so this replaces the positional
 * "nearest schema above" guess whenever the binding is visible, and is what
 * lets an IMPORTED schema be resolved at all.
 */
function h5ParseBindings(source) {
  const bound = new Map();
  const re =
    /(?:const|let|var)\s+(\w+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?([\w.$]+)\s*\.\s*(?:safeParse|parse)(?:Async)?\s*\(/g;
  for (const m of source.matchAll(re)) bound.set(m[1], m[2]);
  return bound;
}

/**
 * True when `at` sits inside a `data: { … }` object, i.e. a write payload
 * rather than a filter or a plain local object.
 */
function h5InWriteData(source, at) {
  const dataRe = /\bdata\s*:\s*\{/g;
  for (let m = dataRe.exec(source); m; m = dataRe.exec(source)) {
    const brace = source.indexOf("{", m.index);
    if (at > brace && at < balancedEnd(source, brace, "{", "}")) return true;
  }
  return false;
}

/**
 * H5, a client-supplied relation FK reaching a write with no matching scoped
 * pre-flight. Gated on columns and relation fields the schema actually
 * declares onto tenant-owned models, so a scalar or a non-relation id can
 * never fire.
 */
function checkForeignKeyInjection(rootDir, models, scopedNames, violations) {
  const { columns, fields } = relationForeignKeys(models, scopedNames);
  if (columns.size === 0) return;
  for (const dirName of H5_SCAN_DIRS) {
    const dir = path.join(rootDir, dirName);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const rel = path.relative(rootDir, file).split(path.sep).join("/");
      const source = readFileSync(file, "utf8");
      // Client components run in the BROWSER; their `body` is a fetch RESPONSE
      // being folded into local state, not a write payload. They cannot reach
      // the database at all, so scanning them only produces noise.
      if (/^\s*["']use client["']/m.test(source)) continue;
      // Same reason, one step further out: a SERVER module that never reaches
      // for a Prisma client cannot write a row either, so a `clientId` in one
      // of its object literals is not a Client foreign key. The upload-token
      // handlers in lib/intake-document-route-handlers.ts are the case that
      // found this: their `clientId` is the browser's per-file upload slot id,
      // they mint and verify a blob token, and they touch no table at all.
      //
      // Deliberately a USE test, not an import test: `import type` is erased,
      // and a file that only names the type still cannot write.
      if (!/\bprisma(?:Unsafe)?\s*\.\s*\w/.test(source)) continue;
      if (H5_SERVER_DERIVED_FILES.has(rel)) continue;
      const { isClient, tainted, isBinding } = h5ClientSourceMatcher(
        source,
        H5_CLIENT_ROOTS,
      );

      // `where:` spans are read filters: the extension scopes them.
      const readSpans = [];
      H5_READ_KEY_RE.lastIndex = 0;
      for (let m = H5_READ_KEY_RE.exec(source); m; m = H5_READ_KEY_RE.exec(source)) {
        const brace = source.indexOf("{", m.index);
        readSpans.push([brace, balancedEnd(source, brace, "{", "}")]);
      }
      const inRead = (at) => readSpans.some(([a, b]) => at >= a && at < b);

      const ranges = h5FunctionRanges(source);
      const found = [];
      const add = (column, targets, value, at, shape) =>
        found.push({ column, targets, value: value.trim(), at, shape });

      // (a) FK column in a payload: `contactId: <value>`
      const colRe = /(?:^|[{,\s(])(\w+Id)\s*:\s*/g;
      for (let m = colRe.exec(source); m; m = colRe.exec(source)) {
        const column = m[1];
        if (column === "tenantId" || !columns.has(column)) continue;
        const at = m.index + m[0].length;
        const value = h5ValueAt(source, at);
        if (!isClient(value)) continue;
        add(column, columns.get(column), value, at, "a write payload");
      }

      // (a2) shorthand property: `data: { contactId }` where the local name
      // itself holds client data. Only tainted names qualify, so a shorthand
      // carrying a server-derived value never fires.
      const shorthandRe = /(?:^|[{,\s])(\w+Id)\s*(?=[,}])/g;
      for (let m = shorthandRe.exec(source); m; m = shorthandRe.exec(source)) {
        const column = m[1];
        if (column === "tenantId" || !columns.has(column)) continue;
        if (!tainted.has(column)) continue;
        if (isBinding(m.index)) continue; // the `const { contactId } = body` itself
        if (!h5IsPayloadShapedKey(source, m.index + m[0].length - column.length)) continue;
        add(column, columns.get(column), column, m.index + m[0].length - column.length,
          "a write payload (shorthand)");
      }

      // (b) nested connect: `contact: { connect: { id: <value> } }`
      const relRe = /(?:^|[{,\s(])(\w+)\s*:\s*\{\s*connect(?:OrCreate)?\s*:/g;
      for (let m = relRe.exec(source); m; m = relRe.exec(source)) {
        const field = m[1];
        if (!fields.has(field)) continue;
        const brace = source.indexOf("{", m.index + m[0].length - 1);
        const span = source.slice(brace, balancedEnd(source, brace, "{", "}"));
        const idArg = span.match(/\bid\s*:\s*/);
        if (!idArg) continue;
        const at = brace + idArg.index + idArg[0].length;
        const value = h5ValueAt(source, at);
        if (!isClient(value)) continue;
        add(field, fields.get(field), value, at, `a "${field}: { connect: … }" relation`);
      }

      // (c) field-by-field payload: `data.contactId = <value>`
      const propRe =
        /\b(?:\w*[Dd]ata|payload|values|fields|update|create)(?:\.(\w+Id)|\[\s*["'`](\w+Id)["'`]\s*\])\s*=(?![=>])\s*/g;
      for (let m = propRe.exec(source); m; m = propRe.exec(source)) {
        const column = m[1] || m[2];
        if (column === "tenantId" || !columns.has(column)) continue;
        const at = m.index + m[0].length;
        const value = h5ValueAt(source, at);
        if (!isClient(value)) continue;
        add(column, columns.get(column), value, at, "a write payload");
      }

      // (d) SPREAD of a client object into `data:`. The FK name appears ONLY
      // in the validation schema and NEVER at the write site, so matchers
      // (a)–(c) are structurally blind to it:
      //     data: { ...parsed.data, fileName }
      // Resolution is deliberately an OVER-approximation: every `\w+Id` key
      // declared by ANY `z.object` in the file is treated as reachable through
      // the spread. Picking "the" schema would mean guessing which of several
      // a given `parsed` came from, and a wrong guess silently drops a real
      // FK. Over-approximating can only cost a guard or an explicit
      // acknowledgement; under-approximating costs a cross-tenant write.
      const schemas = h5SchemaSpans(source);
      const imported = h5ImportedSchemas(rootDir, file, source);
      const named = h5NamedSchemas(schemas, imported.named);
      const parseBindings = h5ParseBindings(source);
      const allSchemaKeys = new Set([
        ...schemas.flatMap((s) => [...s.keys]),
        ...[...imported.named.values()].flatMap((k) => [...k]),
      ]);
      const spreadRe = /\.\.\.\s*([\w.?]+)/g;
      for (let m = spreadRe.exec(source); m; m = spreadRe.exec(source)) {
        if (!isClient(m[1])) continue;
        // Only a spread that lands inside a `data:` object is a write.
        if (!h5InWriteData(source, m.index)) continue;
        // The nearest schema DECLARED ABOVE the spread is the one that
        // validated it, in a route that is the schema above the handler, and
        // in a `tool({ inputSchema, execute })` entry it is the sibling
        // inputSchema. Falls back to every schema key in the file when the
        // spread precedes all of them, so a spread is never left keyless.
        //
        // When the spread source is a PARSE RESULT whose schema is named, that
        // schema is used instead of the position guess: it is exact, and it
        // is the only way an imported schema can be seen at all. If that name
        // resolves to no schema anywhere, the rule reports THAT rather than
        // harvesting zero keys and passing: a silent pass on an unreadable
        // schema is what hid four earlier cross-tenant writes.
        const root = m[1].split(/[.?[]/)[0];
        const schemaExpr = parseBindings.get(root);
        let schemaKeys;
        if (schemaExpr) {
          schemaKeys = named.get(schemaExpr) ?? named.get(schemaExpr.split(".")[0]);
          if (!schemaKeys) {
            violations.push({
              file: rel,
              line: lineAt(source, m.index),
              message:
                `"${m[0]}" is spread into a write payload, but the schema that ` +
                `validated it ("${schemaExpr}") could not be resolved to field ` +
                `names in this file or in a locally imported module, so H5 cannot ` +
                `tell whether it carries a relation foreign key. Fix: declare the ` +
                `schema inline (z.object / z.strictObject / Base.extend), import it ` +
                `from a local module that declares it that way, or guard the FK ` +
                `explicitly with assertRelationTenant before the write`,
            });
            continue;
          }
        } else {
          const nearest = schemas.filter((s) => s.at < m.index).pop();
          schemaKeys = nearest ? nearest.keys : allSchemaKeys;
        }
        // A key named explicitly in the destructuring pattern does NOT ride the
        // rest: `({ callSheetId, locationId, ...data })` leaves `data` carrying
        // neither. Those keys are either written explicitly, where matchers
        // (a)–(c) already cover them, or dropped.
        const excluded = h5RestBoundNames(source, m[1]);
        for (const column of schemaKeys) {
          if (excluded.has(column)) continue;
          if (column === "tenantId" || !columns.has(column)) continue;
          add(column, columns.get(column), m[0], m.index,
            `a "${m[0]}" spread into a write payload`);
        }
      }

      for (const hit of found) {
        if (inRead(hit.at)) continue;
        // The guard only has to precede the database call the value feeds.
        const writeCall = /\.\s*(?:update|create|upsert|updateMany|createMany|createManyAndReturn)\s*\(/g;
        writeCall.lastIndex = hit.at;
        const nextWrite = writeCall.exec(source);
        const cutoff = nextWrite ? nextWrite.index : hit.at;
        const upto = Math.max(cutoff, hit.at);
        // Only the ENCLOSING function's body counts, plus any local helper it
        // calls. Falls back to the file when the write sits at module level.
        const fn = ranges
          .filter((r) => hit.at >= r.start && hit.at < r.end)
          .sort((a, b) => b.start - a.start)[0];
        const from = fn ? fn.start : 0;
        // Only helpers declared OUTSIDE the region being scanned can be
        // resolved. Without this the enclosing function matches its own name
        // (`export async function POST(` contains `POST(`) and drags its whole
        // body in, including guards that run AFTER the write.
        const helpers = ranges.filter((r) => r.end <= from || r.start >= upto);
        const guards = h5Preflights(source.slice(from, upto), source, helpers);
        if (h5IsGuarded(guards, hit.column, hit.targets, hit.value)) continue;
        const targets = [...hit.targets].sort();
        violations.push({
          file: rel,
          line: lineAt(source, hit.at),
          message:
            `client-supplied relation FK "${hit.column}" (→ ${targets.join("/")}, a ` +
            `tenant-scoped model) reaches ${hit.shape} with no matching tenant-scoped ` +
            `pre-flight above it: the Prisma extension stamps tenantId but never ` +
            `validates FKs inside a write payload, so a caller can attach this row to ` +
            `ANOTHER tenant's ${targets.join("/")} and read it back through any include. ` +
            `Fix: await assertRelationTenant(prisma.${lowerFirst(targets[0])}, ` +
            `${hit.value.split("\n")[0].trim()}) before the write and return its 404 ` +
            `response (assertRelationTenants([...]) validates several in parallel)`,
        });
      }
    }
  }
}
/* ================== END H5, foreign-tenant FK injection ================== */

/**
 * Scans a repo root and returns { violations: [{ file, line, message }] }.
 * Exported for tests (tests/platform/tenancy-guard.test.ts).
 */
export function checkTenancy(rootDir) {
  const schemaPath = path.join(rootDir, "prisma", "schema.prisma");
  const models = parseModels(readFileSync(schemaPath, "utf8"));
  const scopedModelNames = new Set(models.filter(isScopedModel).map((m) => m.name));
  const scopedDelegates = new Set([...scopedModelNames].map(lowerFirst));

  const violations = [];
  checkSchemaRules(models, violations); // H1 + H2
  checkRawSqlTenantBind(rootDir, violations); // H3
  checkNestedScope(rootDir, scopedDelegates, violations); // H4
  checkForeignKeyInjection(rootDir, models, scopedModelNames, violations); // H5

  for (const dirName of SCAN_DIRS) {
    const dir = path.join(rootDir, dirName);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const rel = path.relative(rootDir, file).split(path.sep).join("/");
      const unsafeAllowed = UNSAFE_ALLOWLIST.some((re) => re.test(rel));
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, idx) => {
        const unique = line.match(/prisma\.(\w+)\.findUnique(?:OrThrow)?\s*\(/);
        if (unique && scopedDelegates.has(unique[1])) {
          violations.push({
            file: rel,
            line: idx + 1,
            message:
              `findUnique on scoped model "${unique[1]}" bypasses tenant scoping: ` +
              `use findByIdScoped (lib/tenant-db) or a tenant-carrying composite unique`,
          });
        }
        if (/\bprismaUnsafe\b/.test(line) && !unsafeAllowed) {
          violations.push({
            file: rel,
            line: idx + 1,
            message:
              "prismaUnsafe outside the platform-admin allowlist: cross-tenant access " +
              "is quarantined to app/(platform-admin)/, prisma/, scripts/, and tests/",
          });
        }
      });
    }
  }
  return { violations };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { violations } = checkTenancy(process.cwd());
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line}  ${v.message}`);
    }
    console.error(`\ncheck:tenancy ✗ ${violations.length} violation(s)`);
    process.exit(1);
  }
  console.log("check:tenancy ✓ no violations");
}
