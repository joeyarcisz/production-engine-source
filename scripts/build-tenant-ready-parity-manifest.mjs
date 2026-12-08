#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DONOR_SHA = "23415cc0d9b3dbb4bea68cc2c084106ff2d56f21";
export const TARGET_SHA = "2a04a3f7ad24bfd5f8ff8078d7623bb5e9be8322";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const TARGET_REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");
const DONOR_REPO_ROOT =
  process.env.PRODUCTION_ENGINE_DONOR_REPO ||
  "/Users/joeyarcisz/Documents/GitHub/gearedlikeamachine";
const CANONICAL_TARGET_REPO =
  "/Users/joeyarcisz/Documents/GitHub/production-engine";
const MANIFEST_RELATIVE_PATH =
  "docs/parity/tenant-ready-saas-manifest.json";

const ALLOWED_DISPOSITIONS = new Set([
  "cloned",
  "renamed",
  "replaced",
  "excluded",
  "blocked",
]);

const REQUIRED_OPERATING_DOMAINS = [
  "crm",
  "intake",
  "scope",
  "estimates",
  "approvals",
  "projects",
  "budgets",
  "crew",
  "call-sheets",
  "portals",
  "money",
  "rentals",
  "traffic",
  "wrap",
  "learning",
];

const SALES_FORCE_COMPONENT_DEPENDENCIES = [
  "components/admin/SalesForceWorkSurface.tsx",
  "components/admin/SalesActionsQueue.tsx",
  "components/admin/SalesForceLeadDesk.tsx",
  "components/admin/SalesForceEmailComposer.tsx",
  "components/admin/SalesLeadFeedbackActions.tsx",
  "components/admin/SalesLearningReviewQueue.tsx",
];

const SALES_FORCE_SCORING_SEAMS = [
  "lib/platform-owner-guard.ts#GLM_TENANT_ID",
  "lib/sales-force/customer-fit.ts#evaluateGlmCustomerFit",
  "donor /admin route assumptions",
];

const ADMIN_RENAMES = new Map([
  [
    "production/projects/[id]/glm-pre-pro/page.tsx",
    "production/projects/[id]/pre-pro-studio/page.tsx",
  ],
]);

const API_EQUIVALENTS = new Map(
  [
    [
      "admin/estimates/[id]/acknowledge-response/route.ts",
      "app/api/app/estimates/[id]/acknowledge-response/route.ts",
      "renamed",
      "The authenticated API namespace changed from donor admin to tenant app without changing the acknowledgement workflow.",
    ],
    [
      "admin/forgot-password/route.ts",
      "app/api/auth/forgot-password/route.ts",
      "renamed",
      "Production Engine exposes the same recovery entry through its tenant-native auth namespace.",
    ],
    [
      "admin/login/route.ts",
      "app/api/auth/login/route.ts",
      "renamed",
      "Production Engine exposes the same sign-in entry through its tenant-native auth namespace.",
    ],
    [
      "admin/logout/route.ts",
      "app/api/auth/logout/route.ts",
      "renamed",
      "Production Engine exposes the same sign-out entry through its tenant-native auth namespace.",
    ],
    [
      "admin/set-password/route.ts",
      "app/api/auth/set-password/route.ts",
      "renamed",
      "Production Engine exposes password setup through its tenant-native auth namespace.",
    ],
    [
      "admin/sessions/route.ts",
      "lib/session-auth.ts",
      "replaced",
      "Tenant session handling is centralized in the Production Engine auth boundary instead of a donor session route.",
    ],
    [
      "admin/users/[id]/route.ts",
      "app/api/system/users/[id]/route.ts",
      "renamed",
      "Workspace user administration moved to the tenant System namespace.",
    ],
    [
      "admin/users/route.ts",
      "app/api/system/users/route.ts",
      "renamed",
      "Workspace user administration moved to the tenant System namespace.",
    ],
    [
      "admin/qb-reconcile/[alertId]/resolve/route.ts",
      "app/api/admin/quickbooks/reconcile-alerts/[id]/route.ts",
      "renamed",
      "The QuickBooks reconciliation action uses the explicit integration namespace and a normalized parameter label.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/actions/[actionId]/route.ts",
      "app/api/production/projects/[id]/cinematography/actions/[actionId]/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/gear-suggestions/[suggestionId]/route.ts",
      "app/api/production/projects/[id]/cinematography/gear-suggestions/[suggestionId]/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/gear-suggestions/matches/route.ts",
      "app/api/production/projects/[id]/cinematography/gear-suggestions/matches/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/plans/[planId]/notes/route.ts",
      "app/api/production/projects/[id]/cinematography/plans/[planId]/notes/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/plans/[planId]/route.ts",
      "app/api/production/projects/[id]/cinematography/plans/[planId]/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/plans/[planId]/share/route.ts",
      "app/api/production/projects/[id]/cinematography/plans/[planId]/share/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/plans/extract/route.ts",
      "app/api/production/projects/[id]/cinematography/extract/route.ts",
      "renamed",
      "The cinematography extraction workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/plans/route.ts",
      "app/api/production/projects/[id]/cinematography/plans/route.ts",
      "renamed",
      "The cinematography workflow is retained under a product-neutral route name.",
    ],
    [
      "admin/production/projects/[id]/cinematography-ai/route.ts",
      "app/api/production/projects/[id]/cinematography/chat/route.ts",
      "replaced",
      "The donor cinematography assistant entry is served by the tenant-scoped cinematography chat endpoint.",
    ],
    [
      "blog/social/instagram/route.ts",
      "app/api/blog/social/[platform]/route.ts",
      "replaced",
      "One platform-parameterized social route replaces the donor platform-specific endpoint.",
    ],
    [
      "blog/social/linkedin/route.ts",
      "app/api/blog/social/[platform]/route.ts",
      "replaced",
      "One platform-parameterized social route replaces the donor platform-specific endpoint.",
    ],
    [
      "blog/social/twitter/route.ts",
      "app/api/blog/social/[platform]/route.ts",
      "replaced",
      "One platform-parameterized social route replaces the donor platform-specific endpoint.",
    ],
    [
      "d/[token]/route.ts",
      "app/d/[token]/page.tsx",
      "replaced",
      "The public document token resolves through the target page boundary instead of a donor API redirect.",
    ],
    [
      "production/projects/[id]/assistant/route.ts",
      "app/api/production/projects/[id]/chat/route.ts",
      "replaced",
      "The tenant-scoped project chat surface replaces the donor project-assistant route.",
    ],
    [
      "production/projects/[id]/assistant/draft-action/route.ts",
      "app/api/production/projects/[id]/chat/route.ts",
      "replaced",
      "Project chat owns draft tool proposals in the target architecture.",
    ],
    [
      "production/projects/[id]/assistant/send-action/route.ts",
      "app/api/production/projects/[id]/chat/proposals/[toolCallId]/approve/route.ts",
      "replaced",
      "Explicit proposal approval replaces the donor assistant send-action seam.",
    ],
    [
      "production/projects/[id]/scope-response/route.ts",
      "app/api/estimates/public/[token]/respond/route.ts",
      "replaced",
      "The canonical estimate-token decision transaction replaces the donor project scope-response endpoint.",
    ],
    [
      "production/tasks/internal/route.ts",
      "app/api/production/tasks/internal/tasks/route.ts",
      "renamed",
      "Internal production tasks use an explicit collection segment in Production Engine.",
    ],
    [
      "preferred-rates/route.ts",
      "lib/preferred-rate.ts",
      "replaced",
      "Preferred-rate behavior is an internal tenant-scoped helper instead of a public donor endpoint.",
    ],
    [
      "workflows/qb-sync/route.ts",
      "app/api/cron/quickbooks-read-sync/route.ts",
      "replaced",
      "The target retains the bounded QuickBooks read-sync job rather than the donor workflow trigger.",
    ],
    [
      "workflows/qb-sync-reconcile/route.ts",
      "app/api/cron/quickbooks-refresh/route.ts",
      "replaced",
      "The target retains the bounded QuickBooks refresh job rather than the donor reconciliation workflow trigger.",
    ],
  ].map(([source, target, disposition, customerImpact]) => [
    source,
    { target, disposition, customerImpact },
  ]),
);

// Implementations added by this packet after the frozen target fingerprint.
// Keeping these explicit preserves the reproducible baseline counts while the
// disposition records the reviewed, tenant-safe implementation now in-tree.
const POST_FREEZE_API_IMPLEMENTATIONS = new Map([
  [
    "people/contacts/[id]/restore/route.ts",
    {
      target: "app/api/people/contacts/[id]/restore/route.ts",
      customerImpact:
        "Workspace operators can restore an archived contact without exposing whether another tenant owns the supplied id.",
      proof: "tests/platform/contact-restore.integration.test.ts",
    },
  ],
]);

const MODEL_EQUIVALENTS = new Map(
  [
    ["AdminUser", "model AuthUser", "renamed"],
    ["AdminSession", "file lib/session-auth.ts", "replaced"],
    ["AccessRequest", "model MarketingLead", "replaced"],
    ["LoginAttempt", "file lib/auth-login.ts", "replaced"],
    ["IntakeDocumentStaging", "model IntakeStaging", "renamed"],
    ["ScopeUser", "model AuthUser", "replaced"],
    ["ScopeSession", "file lib/session-auth.ts", "replaced"],
    ["ScopeEstimateLog", "model EstimateSnapshot", "replaced"],
    ["GlmNetworkResource", "model NetworkResource", "renamed"],
  ].map(([source, target, disposition]) => [
    source,
    { target, disposition },
  ]),
);

const ENUM_EQUIVALENTS = new Map(
  [
    ["PurchaseOrderStatus", "model PurchaseOrder.status", "replaced"],
    ["ScenarioKind", "enum MoneyScenarioKind", "renamed"],
    ["ScopeUserStatus", "enum MembershipStatus", "replaced"],
    ["AgreementStatus", "model LocationAgreement.status", "replaced"],
    ["InsuranceTriggerKind", "model InsuranceRequest.triggerKind", "replaced"],
  ].map(([source, target, disposition]) => [
    source,
    { target, disposition },
  ]),
);

// One donor route is named after a real client. The public copy of this
// repository must never name a client, so the manifest records that route under
// a neutral label. Each key is the SHA-256 of the route's first path segment,
// which keeps the name itself out of this file too.
const REDACTED_DONOR_API_SEGMENTS = new Map([
  ["3076a2a8f8c688e0036218ed1354dc37af11b24e94d379b9ac30bb97ce63069a", "redacted-scope"],
]);

export function redactDonorApiPath(routePath) {
  const [, segment, ...rest] = routePath.split("/").slice(1);
  const label = REDACTED_DONOR_API_SEGMENTS.get(
    createHash("sha256").update(segment ?? "").digest("hex"),
  );
  return label ? ["app", "api", label, ...rest].join("/") : routePath;
}

const EXCLUDED_API_PATTERNS = [
  /^admin\/local-file\//,
  /^admin\/page-agent\//,
  /^apps\/dp-career-coach\//,
  /^blog\/(subscribe|social)\//,
  /^chat-access\//,
  /^cinematography-chat\//,
  /^cron\/(ap-eval-retrieval|discovery-drip|discovery-drip-enqueue|mcp-token-refresh|qb-reconcile|rentals-healthcheck)\//,
  /^discovery\//,
  /^estimator\/(chat|lead)\//,
  /^og\//,
  /^people\/imessage-sync\//,
  /^pre-pro\/payroll\//,
  /^unsubscribe\//,
  /^visual\/public\//,
  /^webhooks\/cal\//,
  /^redacted-scope\//,
  /^workflows\/(discovery-drip|proof-of-life)\//,
];

const EXCLUDED_MODEL_PATTERNS = [
  /(^|_)chunks($|_)/,
  /_graph_(nodes|edges)$/,
  /^moc_index$/,
  /^vault_changelog$/,
  /^visual_assets$/,
  /^rate_mentions$/,
  /^production_intel_/,
  /^estimator_private_/,
  /^TenantMcp(Connection|Tool)$/,
  /^WorkflowLock$/,
  /^BlogPost(Removal|Publish)$/,
  /^ChatSubscriber$/,
];

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function listFrozenTree(root, sha) {
  return git(root, ["ls-tree", "-r", "--name-only", sha])
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function readFrozenFile(root, sha, relativePath) {
  return git(root, ["show", `${sha}:${relativePath}`]);
}

function commitFingerprint(root, sha, canonicalRepo) {
  const [committedAt, subject] = git(root, [
    "show",
    "-s",
    "--format=%cI%n%s",
    sha,
  ])
    .trimEnd()
    .split("\n", 2);
  return { repo: canonicalRepo, sha, committedAt, subject };
}

function normalizeDynamicParameterLabels(routePath) {
  return routePath
    .replace(/\[\[\.\.\.[^\]]+\]\]/g, "__OPTIONAL_CATCH_ALL_PARAM__")
    .replace(/\[\.\.\.[^\]]+\]/g, "__CATCH_ALL_PARAM__")
    .replace(/\[[^\]]+\]/g, "[param]")
    .replaceAll("__OPTIONAL_CATCH_ALL_PARAM__", "[[...param]]")
    .replaceAll("__CATCH_ALL_PARAM__", "[...param]");
}

export function normalizeRouteSignature(routePath) {
  return normalizeDynamicParameterLabels(routePath)
    .replace(/\/route\.(?:ts|tsx|js)$/, "/route")
    .replace(/\/page\.(?:ts|tsx|js)$/, "/page");
}

function prismaEntities(schema) {
  return [...schema.matchAll(/^(model|enum)\s+(\w+)\s*\{/gm)].map(
    (match) => ({ kind: match[1], name: match[2] }),
  );
}

function uniqueRouteMap(paths, transform) {
  const result = new Map();
  for (const routePath of paths) {
    const key = transform(routePath);
    if (result.has(key)) {
      throw new Error(
        `route normalization collision: ${result.get(key)} and ${routePath}`,
      );
    }
    result.set(key, routePath);
  }
  return result;
}

function operatingDomainsFor(value) {
  const text = value.toLowerCase();
  const domains = [];
  const add = (domain, pattern) => {
    if (pattern.test(text)) domains.push(domain);
  };

  add("crm", /(contact|people|person|opportunit|client|sales)/);
  add("intake", /(intake|staging|extract)/);
  add("scope", /(scope|brief|deliverablematrix|bidscenario|bidcomparison)/);
  add("estimates", /(estimate|catalog|ratecard|rate-card)/);
  add("approvals", /(approval|decision|changeorder|change-order)/);
  add("projects", /project/);
  add("budgets", /(budget|scenario|hotcost|actualization)/);
  add("crew", /(crew|w9|talent|cast|personratecard)/);
  add("call-sheets", /(callsheet|call-sheet|talentcall|shootdayschedule)/);
  add("portals", /(portal|clientaccess|clientsession)/);
  add(
    "money",
    /(financial|invoice|purchase|vendor|ledger|revenue|quickbooks|qb-|payroll|payment|cost|funding)/,
  );
  add("rentals", /rental/);
  add("traffic", /(traffic|qcpass|rightswindow|expirationevent|versionvariant|localization|deliveryreceipt)/);
  add("wrap", /(wrap|closeout|archive|collection|releasehold)/);
  add("learning", /(learning|memory|knowledge|_kb|kb_|chunks)/);

  return domains.length ? [...new Set(domains)] : ["platform"];
}

function capabilityTagsFor(category, value) {
  const tags = [];
  if (category === "admin-route") tags.push("navigation-and-discoverability");
  if (/(^|\/)(cron|workflows|webhooks)(\/|$)/.test(value)) {
    tags.push("background-jobs");
  }
  if (
    /(public|token|share|send|email|notify|subscribe|unsubscribe|resend|confirm)/i.test(
      value,
    )
  ) {
    tags.push("email-and-public-links");
  }
  if (/(document|file|export|pdf|upload|download|packet)/i.test(value)) {
    tags.push("documents-and-exports");
  }
  return [...new Set(tags)];
}

function sourceKey(entry) {
  return [entry.category, entry.sourcePath, entry.sourceSymbol || ""].join("|");
}

function targetKey(entry) {
  return [entry.category, entry.targetPath, entry.targetSymbol || ""].join("|");
}

function targetReferenceForEntity(targetDescription) {
  if (targetDescription.startsWith("file ")) {
    return {
      targetPath: targetDescription.slice("file ".length),
      targetSymbol: null,
    };
  }
  return {
    targetPath: "prisma/schema.prisma",
    targetSymbol: targetDescription,
  };
}

function statusForDisposition(disposition, relation) {
  if (relation === "target-only") return "target-extension";
  if (disposition === "cloned" || disposition === "renamed") {
    return "represented";
  }
  if (disposition === "replaced") return "equivalent";
  if (disposition === "excluded") return "intentionally-excluded";
  return "blocked";
}

function makeEntry({
  category,
  relation,
  sourcePath = null,
  sourceSymbol = null,
  targetPath = null,
  targetSymbol = null,
  disposition,
  customerImpact,
  requirements,
  components = [],
  scoringSeams = [],
  proof,
  releaseLane,
  revisitCondition = null,
}) {
  const identity =
    relation === "target-only"
      ? `${targetPath}${targetSymbol ? `#${targetSymbol}` : ""}`
      : `${sourcePath}${sourceSymbol ? `#${sourceSymbol}` : ""}`;
  const value = [sourcePath, sourceSymbol, targetPath, targetSymbol]
    .filter(Boolean)
    .join(" ");

  return {
    id: `${relation === "target-only" ? "target" : "donor"}:${category}:${identity}`,
    category,
    relation,
    status: statusForDisposition(disposition, relation),
    disposition,
    sourcePath,
    sourceSymbol,
    targetPath,
    targetSymbol,
    operatingDomains: operatingDomainsFor(value),
    capabilityTags: capabilityTagsFor(category, value),
    customerImpact,
    dependencies: {
      requirements,
      components,
      scoringSeams,
    },
    proof,
    releaseLane,
    revisitCondition,
  };
}

function representedEntry({
  category,
  sourcePath,
  sourceSymbol = null,
  targetPath,
  targetSymbol = null,
  relation = "exact",
  disposition = relation === "exact" ? "cloned" : "renamed",
  customerImpact,
}) {
  const targetReference = `${targetPath}${targetSymbol ? `#${targetSymbol}` : ""}`;
  return makeEntry({
    category,
    relation,
    sourcePath,
    sourceSymbol,
    targetPath,
    targetSymbol,
    disposition,
    customerImpact:
      customerImpact ||
      `Production Engine preserves the donor ${category.replaceAll("-", " ")} through the tenant-safe target implementation.`,
    requirements: ["Target implementation exists at the frozen target SHA."],
    proof: [targetReference, "generated:frozen-git-object-match"],
    releaseLane: "current",
  });
}

function blockedSalesPageEntry(sourcePath, label) {
  return makeEntry({
    category: "admin-route",
    relation: "source-only",
    sourcePath,
    disposition: "blocked",
    customerImpact:
      label === "Sales Actions"
        ? "The legacy Sales Actions URL has no tenant-safe destination; existing opportunity-level sales actions remain available, and the P1 client-decision transaction is unaffected."
        : "Production Engine cannot claim complete Sales Force UI parity; the P1 client-decision transaction and existing sales APIs remain unaffected.",
    requirements: [
      "A tenant-neutral, non-sending work surface with explicit provider and kill-switch behavior.",
      "Two-tenant authorization and scoring-isolation proof.",
      "All donor /admin links rewritten to tenant /app routes.",
    ],
    components: SALES_FORCE_COMPONENT_DEPENDENCIES,
    scoringSeams: SALES_FORCE_SCORING_SEAMS,
    proof: [
      "specs/tenant-ready-saas-clone/spec.md#clarifications-and-assumptions",
      "specs/tenant-ready-saas-clone/analysis.md#findings",
      sourcePath,
    ],
    releaseLane: "post-p1",
    revisitCondition:
      "After the north-star P1 transaction is production-proven, the product owner explicitly approves a tenant-safe non-sending Sales Force surface, and the six UI components plus neutral scoring, route, provider, and kill-switch controls exist with two-tenant proof.",
  });
}

function apiGapEntry(sourcePath, targetTree) {
  const relative = sourcePath.slice("app/api/".length);
  const postFreezeImplementation = POST_FREEZE_API_IMPLEMENTATIONS.get(relative);
  if (postFreezeImplementation) {
    if (
      !existsSync(
        path.join(TARGET_REPO_ROOT, postFreezeImplementation.target),
      )
    ) {
      throw new Error(
        `configured post-freeze API implementation does not exist: ${postFreezeImplementation.target}`,
      );
    }
    return makeEntry({
      category: "api-route",
      relation: "exact",
      sourcePath,
      targetPath: postFreezeImplementation.target,
      disposition: "cloned",
      customerImpact: postFreezeImplementation.customerImpact,
      requirements: [
        "The current target implementation remains admin-authorized and tenant-scoped.",
        "Focused proof covers success, conflict, missing id, and foreign-tenant isolation.",
      ],
      proof: [
        postFreezeImplementation.target,
        postFreezeImplementation.proof,
        "generated:explicit-post-freeze-implementation",
      ],
      releaseLane: "current",
    });
  }
  const equivalent = API_EQUIVALENTS.get(relative);
  if (equivalent) {
    if (!targetTree.has(equivalent.target)) {
      throw new Error(
        `configured API equivalent does not exist at target SHA: ${equivalent.target}`,
      );
    }
    return makeEntry({
      category: "api-route",
      relation: equivalent.disposition === "renamed" ? "renamed" : "replaced",
      sourcePath,
      targetPath: equivalent.target,
      disposition: equivalent.disposition,
      customerImpact: equivalent.customerImpact,
      requirements: [
        "The target equivalent must retain tenant isolation and focused behavior proof.",
      ],
      proof: [equivalent.target, "generated:explicit-functional-equivalent"],
      releaseLane: "current",
    });
  }

  if (EXCLUDED_API_PATTERNS.some((pattern) => pattern.test(relative))) {
    return makeEntry({
      category: "api-route",
      relation: "source-only",
      sourcePath,
      disposition: "excluded",
      customerImpact:
        "This donor endpoint is founder-specific, marketing-only, integration-specific, or inside a frozen non-goal; excluding it does not block the sellable tenant decision transaction.",
      requirements: [
        "An explicit product decision is required before adding this non-goal to the tenant SaaS.",
      ],
      proof: [
        "specs/tenant-ready-saas-clone/spec.md#non-goals",
        sourcePath,
      ],
      releaseLane: "excluded",
      revisitCondition:
        "Revisit only after P1 production proof and an explicit product decision that identifies a tenant customer, economic path, and tenant-safe data/provider contract.",
    });
  }

  const isSalesJob = /^cron\/sales-/.test(relative);
  const isIntakeUpload = /^scope-engine\/intake-documents\/upload/.test(
    relative,
  );
  const isProviderWebhook = /^webhooks\/resend-/.test(relative);
  return makeEntry({
    category: "api-route",
    relation: "source-only",
    sourcePath,
    disposition: "blocked",
    customerImpact: isSalesJob
      ? "Automated Sales Force jobs cannot be exposed safely without the blocked tenant-neutral work surface, scoring seams, provider controls, and kill switch."
      : isIntakeUpload
        ? "The donor upload endpoint cannot be claimed until confidential intake storage is durable, private, tenant-prefixed, and fail-closed in production."
        : isProviderWebhook
          ? "Inbound delivery evidence is incomplete until provider receipts are tenant-addressed and proven without false send state."
          : "The donor behavior has no verified tenant-safe target route at the frozen target SHA, so complete parity remains blocked for this capability.",
    requirements: [
      `A tenant-safe target for ${sourcePath}.`,
      "Focused behavior, authorization, isolation, and non-happy-path proof.",
      ...(isSalesJob
        ? ["The Sales Force post-P1 dependency packet recorded in this manifest."]
        : []),
    ],
    components: isSalesJob ? SALES_FORCE_COMPONENT_DEPENDENCIES : [],
    scoringSeams: isSalesJob ? SALES_FORCE_SCORING_SEAMS : [],
    proof: [
      "specs/tenant-ready-saas-clone/spec.md#edge-and-failure-states",
      sourcePath,
    ],
    releaseLane: isIntakeUpload ? "p1-trust" : "post-p1",
    revisitCondition: isIntakeUpload
      ? "Revisit when the durable private intake-storage contract and focused production failure proof are green."
      : "Revisit after the P1 transaction is production-proven and the exact dependency is implemented with tenant-safe focused proof.",
  });
}

function prismaGapEntry(kind, name, targetTree) {
  const sourceSymbol = `${kind} ${name}`;
  const equivalent =
    kind === "model" ? MODEL_EQUIVALENTS.get(name) : ENUM_EQUIVALENTS.get(name);
  if (equivalent) {
    const target = targetReferenceForEntity(equivalent.target);
    if (!targetTree.has(target.targetPath)) {
      throw new Error(
        `configured Prisma equivalent does not exist at target SHA: ${target.targetPath}`,
      );
    }
    return makeEntry({
      category: `prisma-${kind}`,
      relation: equivalent.disposition === "renamed" ? "renamed" : "replaced",
      sourcePath: "prisma/schema.prisma",
      sourceSymbol,
      targetPath: target.targetPath,
      targetSymbol: target.targetSymbol,
      disposition: equivalent.disposition,
      customerImpact:
        "Production Engine preserves the useful data contract through a tenant-native name, field, or platform boundary rather than copying the donor identity seam.",
      requirements: [
        "The target equivalent remains tenant-scoped and migration-compatible.",
      ],
      proof: [
        `${target.targetPath}${target.targetSymbol ? `#${target.targetSymbol}` : ""}`,
        "generated:explicit-functional-equivalent",
      ],
      releaseLane: "current",
    });
  }

  if (
    kind === "model" &&
    EXCLUDED_MODEL_PATTERNS.some((pattern) => pattern.test(name))
  ) {
    const isCorpus = /(chunks|graph|assets|mentions|moc_|vault_)/.test(name);
    return makeEntry({
      category: "prisma-model",
      relation: "source-only",
      sourcePath: "prisma/schema.prisma",
      sourceSymbol,
      disposition: "excluded",
      customerImpact: isCorpus
        ? "The donor-private or unclassified knowledge corpus is preserved outside tenant runtime and is not copied into the SaaS data model."
        : "This donor persistence shape belongs to a frozen non-goal or founder-specific workflow and does not block the P1 transaction.",
      requirements: [
        isCorpus
          ? "A separately curated Production Engine corpus with complete provenance and two-tenant retrieval proof."
          : "A separate approved product requirement and tenant-safe data contract.",
      ],
      proof: [
        "specs/tenant-ready-saas-clone/spec.md#non-goals",
        "specs/tenant-ready-saas-clone/spec.md#clarifications-and-assumptions",
        `prisma/schema.prisma#${sourceSymbol}`,
      ],
      releaseLane: "excluded",
      revisitCondition: isCorpus
        ? "Revisit only through a separately frozen, provenance-complete Production Engine corpus plan; never by copying donor-private rows."
        : "Revisit only after P1 production proof and an explicit tenant product decision.",
    });
  }

  return makeEntry({
    category: `prisma-${kind}`,
    relation: "source-only",
    sourcePath: "prisma/schema.prisma",
    sourceSymbol,
    disposition: "blocked",
    customerImpact:
      "The donor data contract has no verified tenant-safe equivalent at the frozen target SHA, so complete parity remains blocked for the dependent workflow.",
    requirements: [
      `A tenant-keyed target equivalent for ${sourceSymbol}.`,
      "Additive migration, rollback, and two-tenant behavior proof before use.",
    ],
    proof: [
      "specs/tenant-ready-saas-clone/spec.md#data-and-migration",
      `prisma/schema.prisma#${sourceSymbol}`,
    ],
    releaseLane: "post-p1",
    revisitCondition:
      "Revisit after P1 production proof when a named customer workflow requires the model and an additive tenant-safe migration is frozen.",
  });
}

function targetOnlyEntry(category, targetPath, targetSymbol = null) {
  return makeEntry({
    category,
    relation: "target-only",
    targetPath,
    targetSymbol,
    disposition: "replaced",
    customerImpact:
      "Production Engine adds or productizes this tenant-native capability beyond the donor inventory; it is preserved as a target extension rather than discarded by parity accounting.",
    requirements: ["Target implementation exists at the frozen target SHA."],
    proof: [
      `${targetPath}${targetSymbol ? `#${targetSymbol}` : ""}`,
      "generated:frozen-target-only-inventory",
    ],
    releaseLane: "current",
  });
}

function makeSummary(donor, target, matchedTargets) {
  return {
    donor: donor.length,
    target: target.length,
    normalizedMatches: matchedTargets.size,
    donorDifferences: donor.length - matchedTargets.size,
    targetOnly: target.length - matchedTargets.size,
  };
}

function buildCoverage(entries, inventories) {
  const tagEntryIds = (tag) =>
    entries
      .filter((entry) => entry.capabilityTags.includes(tag))
      .map((entry) => entry.id);
  const taggedInventoryCount = (paths, pattern) =>
    paths.filter((routePath) => pattern.test(routePath)).length;

  const surfaces = {
    navigationAndDiscoverability: {
      filterTag: "navigation-and-discoverability",
      donorEvidencePaths: ["components/admin/AdminShell.tsx"],
      targetEvidencePaths: ["lib/app-nav.ts", "components/app/AppNav.tsx"],
      donorInventoryCount: inventories.admin.donor.length,
      targetInventoryCount: inventories.admin.target.length,
      entryIds: tagEntryIds("navigation-and-discoverability"),
    },
    backgroundJobs: {
      filterTag: "background-jobs",
      donorEvidencePaths: ["app/api/cron", "app/api/workflows"],
      targetEvidencePaths: ["app/api/cron", "lib/workflows"],
      donorInventoryCount: taggedInventoryCount(
        inventories.api.donor,
        /(^|\/)(cron|workflows|webhooks)(\/|$)/,
      ),
      targetInventoryCount: taggedInventoryCount(
        inventories.api.target,
        /(^|\/)(cron|workflows|webhooks)(\/|$)/,
      ),
      entryIds: tagEntryIds("background-jobs"),
    },
    emailAndPublicLinks: {
      filterTag: "email-and-public-links",
      donorEvidencePaths: [
        "app/api/estimates/public",
        "app/api/documents/[id]/share/route.ts",
      ],
      targetEvidencePaths: [
        "app/api/estimates/public",
        "lib/resend-client.ts",
        "lib/public-tokens.ts",
      ],
      donorInventoryCount: taggedInventoryCount(
        inventories.api.donor,
        /(public|token|share|send|email|notify|subscribe|unsubscribe|resend|confirm)/i,
      ),
      targetInventoryCount: taggedInventoryCount(
        inventories.api.target,
        /(public|token|share|send|email|notify|subscribe|unsubscribe|resend|confirm)/i,
      ),
      entryIds: tagEntryIds("email-and-public-links"),
    },
    documentsAndExports: {
      filterTag: "documents-and-exports",
      donorEvidencePaths: ["app/admin/documents", "app/api/documents"],
      targetEvidencePaths: [
        "app/app/documents",
        "app/api/documents",
        "lib/learning-library-export.ts",
      ],
      donorInventoryCount: [
        ...inventories.admin.donor,
        ...inventories.api.donor,
      ].filter((value) =>
        /(document|file|export|pdf|upload|download|packet)/i.test(value),
      ).length,
      targetInventoryCount: [
        ...inventories.admin.target,
        ...inventories.api.target,
      ].filter((value) =>
        /(document|file|export|pdf|upload|download|packet)/i.test(value),
      ).length,
      entryIds: tagEntryIds("documents-and-exports"),
    },
  };

  const operatingDomains = Object.fromEntries(
    REQUIRED_OPERATING_DOMAINS.map((domain) => {
      const domainEntries = entries.filter((entry) =>
        entry.operatingDomains.includes(domain),
      );
      return [
        domain,
        {
          entryCount: domainEntries.length,
          donorDispositionCount: domainEntries.filter(
            (entry) => entry.relation !== "target-only",
          ).length,
          targetOnlyCount: domainEntries.filter(
            (entry) => entry.relation === "target-only",
          ).length,
          blockedCount: domainEntries.filter(
            (entry) => entry.disposition === "blocked",
          ).length,
          entryIds: domainEntries.map((entry) => entry.id),
        },
      ];
    }),
  );

  return { surfaces, operatingDomains };
}

export function buildTenantReadyParityManifest({
  donorRepoRoot = DONOR_REPO_ROOT,
  targetRepoRoot = TARGET_REPO_ROOT,
} = {}) {
  const donorTree = listFrozenTree(donorRepoRoot, DONOR_SHA);
  const targetTree = listFrozenTree(targetRepoRoot, TARGET_SHA);
  const targetTreeSet = new Set(targetTree);

  const donorAdmin = donorTree.filter((routePath) =>
    /^app\/admin\/.+\/page\.tsx$/.test(routePath),
  );
  const targetAdmin = targetTree.filter((routePath) =>
    /^app\/app\/(?:.+\/)?page\.tsx$/.test(routePath),
  );
  const donorApi = donorTree
    .filter((routePath) => /^app\/api\/.+\/route\.(?:ts|tsx|js)$/.test(routePath))
    .map(redactDonorApiPath);
  const targetApi = targetTree.filter((routePath) =>
    /^app\/api\/.+\/route\.(?:ts|tsx|js)$/.test(routePath),
  );

  const donorPrisma = prismaEntities(
    readFrozenFile(donorRepoRoot, DONOR_SHA, "prisma/schema.prisma"),
  );
  const targetPrisma = prismaEntities(
    readFrozenFile(targetRepoRoot, TARGET_SHA, "prisma/schema.prisma"),
  );
  const donorModels = donorPrisma.filter((entity) => entity.kind === "model");
  const targetModels = targetPrisma.filter((entity) => entity.kind === "model");
  const donorEnums = donorPrisma.filter((entity) => entity.kind === "enum");
  const targetEnums = targetPrisma.filter((entity) => entity.kind === "enum");

  const entries = [];

  const targetAdminRelative = targetAdmin.map((routePath) =>
    routePath.slice("app/app/".length),
  );
  const targetAdminByNormalized = uniqueRouteMap(
    targetAdminRelative,
    normalizeDynamicParameterLabels,
  );
  const matchedAdminTargets = new Set();

  for (const sourcePath of donorAdmin) {
    const relative = sourcePath.slice("app/admin/".length);
    const normalizedTarget = targetAdminByNormalized.get(
      normalizeDynamicParameterLabels(relative),
    );
    const renamedTarget = ADMIN_RENAMES.get(relative);
    const targetRelative = normalizedTarget || renamedTarget;
    if (targetRelative) {
      matchedAdminTargets.add(targetRelative);
      entries.push(
        representedEntry({
          category: "admin-route",
          sourcePath,
          targetPath: `app/app/${targetRelative}`,
          relation:
            targetRelative === relative ? "exact" : "renamed",
          disposition:
            targetRelative === relative ? "cloned" : "renamed",
        }),
      );
      continue;
    }

    if (relative === "pipeline/sales-actions/page.tsx") {
      entries.push(blockedSalesPageEntry(sourcePath, "Sales Actions"));
      continue;
    }
    if (relative === "project-engine/sales-force/page.tsx") {
      entries.push(blockedSalesPageEntry(sourcePath, "Sales Force"));
      continue;
    }
    throw new Error(`unclassified donor admin route: ${sourcePath}`);
  }

  for (const targetRelative of targetAdminRelative) {
    if (!matchedAdminTargets.has(targetRelative)) {
      entries.push(
        targetOnlyEntry("admin-route", `app/app/${targetRelative}`),
      );
    }
  }

  const targetApiRelative = targetApi.map((routePath) =>
    routePath.slice("app/api/".length),
  );
  const targetApiByNormalized = uniqueRouteMap(
    targetApiRelative,
    normalizeDynamicParameterLabels,
  );
  const targetApiBySignature = uniqueRouteMap(
    targetApiRelative,
    normalizeRouteSignature,
  );
  const matchedApiTargets = new Set();

  for (const sourcePath of donorApi) {
    const relative = sourcePath.slice("app/api/".length);
    const normalizedTarget = targetApiByNormalized.get(
      normalizeDynamicParameterLabels(relative),
    );
    if (normalizedTarget) {
      matchedApiTargets.add(normalizedTarget);
      const isExact = normalizedTarget === relative;
      entries.push(
        representedEntry({
          category: "api-route",
          sourcePath,
          targetPath: `app/api/${normalizedTarget}`,
          relation: isExact ? "exact" : "renamed",
          disposition: isExact ? "cloned" : "renamed",
          customerImpact: isExact
            ? undefined
            : "Only the dynamic parameter label changed; the route shape and tenant-safe behavior remain represented.",
        }),
      );
      continue;
    }

    const signatureTarget = targetApiBySignature.get(
      normalizeRouteSignature(relative),
    );
    if (signatureTarget) {
      entries.push(
        representedEntry({
          category: "api-route",
          sourcePath,
          targetPath: `app/api/${signatureTarget}`,
          relation: "renamed",
          disposition: "renamed",
          customerImpact:
            "Only the route source-file extension or parameter label changed; the HTTP route identity remains represented.",
        }),
      );
      continue;
    }

    entries.push(apiGapEntry(sourcePath, targetTreeSet));
  }

  for (const targetPath of targetApi) {
    const relative = targetPath.slice("app/api/".length);
    if (!matchedApiTargets.has(relative)) {
      entries.push(targetOnlyEntry("api-route", targetPath));
    }
  }

  for (const [kind, donorEntities, targetEntities] of [
    ["model", donorModels, targetModels],
    ["enum", donorEnums, targetEnums],
  ]) {
    const targetNames = new Set(targetEntities.map((entity) => entity.name));
    for (const entity of donorEntities) {
      if (targetNames.has(entity.name)) {
        entries.push(
          representedEntry({
            category: `prisma-${kind}`,
            sourcePath: "prisma/schema.prisma",
            sourceSymbol: `${kind} ${entity.name}`,
            targetPath: "prisma/schema.prisma",
            targetSymbol: `${kind} ${entity.name}`,
          }),
        );
      } else {
        entries.push(prismaGapEntry(kind, entity.name, targetTreeSet));
      }
    }
    const donorNames = new Set(donorEntities.map((entity) => entity.name));
    for (const entity of targetEntities) {
      if (!donorNames.has(entity.name)) {
        entries.push(
          targetOnlyEntry(
            `prisma-${kind}`,
            "prisma/schema.prisma",
            `${kind} ${entity.name}`,
          ),
        );
      }
    }
  }

  const matchedModelTargets = new Set(
    targetModels
      .filter((entity) => donorModels.some((donor) => donor.name === entity.name))
      .map((entity) => entity.name),
  );
  const matchedEnumTargets = new Set(
    targetEnums
      .filter((entity) => donorEnums.some((donor) => donor.name === entity.name))
      .map((entity) => entity.name),
  );

  const inventories = {
    admin: { donor: donorAdmin, target: targetAdmin },
    api: { donor: donorApi, target: targetApi },
    models: { donor: donorModels, target: targetModels },
    enums: { donor: donorEnums, target: targetEnums },
  };
  const summary = {
    adminRoutes: makeSummary(
      donorAdmin,
      targetAdmin,
      matchedAdminTargets,
    ),
    apiRoutes: makeSummary(donorApi, targetApi, matchedApiTargets),
    prismaModels: makeSummary(
      donorModels,
      targetModels,
      matchedModelTargets,
    ),
    prismaEnums: makeSummary(
      donorEnums,
      targetEnums,
      matchedEnumTargets,
    ),
    dispositions: Object.fromEntries(
      [...ALLOWED_DISPOSITIONS].map((disposition) => [
        disposition,
        entries.filter((entry) => entry.disposition === disposition).length,
      ]),
    ),
  };

  const manifest = {
    schemaVersion: 1,
    title: "Tenant-ready GLM Admin parity manifest",
    purpose:
      "Disposition-aware functional parity evidence generated from the frozen donor and target git objects. Target-only entries are preserved as tenant-native extensions.",
    generatedBy: "scripts/build-tenant-ready-parity-manifest.mjs",
    manifestPath: MANIFEST_RELATIVE_PATH,
    fingerprints: {
      donor: commitFingerprint(
        donorRepoRoot,
        DONOR_SHA,
        "/Users/joeyarcisz/Documents/GitHub/gearedlikeamachine",
      ),
      target: commitFingerprint(
        targetRepoRoot,
        TARGET_SHA,
        CANONICAL_TARGET_REPO,
      ),
    },
    normalization: {
      adminNamespace: "app/admin/** -> app/app/**",
      dynamicParameters:
        "[id], [runId], and other single parameters compare as [param]; catch-all and optional catch-all shapes remain distinct.",
      adminAlias:
        "production/projects/[id]/glm-pre-pro -> production/projects/[id]/pre-pro-studio",
      summaryRule:
        "Frozen audit counts normalize dynamic parameter labels and the explicit admin alias. API file-extension changes remain visible as differences and receive a renamed disposition.",
    },
    auditLineage: {
      priorTargetAudit: {
        sha: "710d0b899d471d443c76e5dec96cd33f422952c1",
        apiRoutes: 519,
      },
      frozenTargetAmendment: {
        sha: TARGET_SHA,
        apiRoutes: 521,
        reason:
          "The implementation target is the newer frozen origin/main git tree, not the checkout commit used by the earlier audit.",
      },
      frozenTargetAdditionsSincePriorAudit: [
        "app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts",
        "app/api/system/integrations/[id]/sync/route.ts",
      ],
    },
    summary,
    coverage: buildCoverage(entries, inventories),
    entries,
  };

  validateTenantReadyParityManifest(manifest);
  return manifest;
}

export function validateTenantReadyParityManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") {
    throw new Error("parity manifest must be an object");
  }
  if (!Array.isArray(manifest.entries)) {
    throw new Error("parity manifest entries must be an array");
  }

  const ids = new Set();
  const donorSources = new Set();
  const targetOnly = new Set();
  for (const [index, entry] of manifest.entries.entries()) {
    const label = entry?.id || `entry[${index}]`;
    if (!entry?.disposition) {
      errors.push(`${label}: missing disposition`);
      continue;
    }
    if (!ALLOWED_DISPOSITIONS.has(entry.disposition)) {
      errors.push(`${label}: invalid disposition ${entry.disposition}`);
    }
    if (!entry.id) errors.push(`entry[${index}]: missing id`);
    if (ids.has(entry.id)) errors.push(`${label}: duplicate id`);
    ids.add(entry.id);

    if (entry.relation === "target-only") {
      const key = targetKey(entry);
      if (targetOnly.has(key)) {
        errors.push(`${label}: duplicate target-only disposition for ${key}`);
      }
      targetOnly.add(key);
      if (entry.sourcePath !== null) {
        errors.push(`${label}: target-only entry must have null sourcePath`);
      }
    } else {
      const key = sourceKey(entry);
      if (donorSources.has(key)) {
        errors.push(`${label}: duplicate donor disposition for ${key}`);
      }
      donorSources.add(key);
      if (!entry.sourcePath) errors.push(`${label}: missing sourcePath`);
    }

    if (
      ["cloned", "renamed", "replaced"].includes(entry.disposition) &&
      !entry.targetPath
    ) {
      errors.push(`${label}: ${entry.disposition} entry is missing targetPath`);
    }
    if (!entry.customerImpact) errors.push(`${label}: missing customer impact`);
    if (!Array.isArray(entry.proof) || entry.proof.length === 0) {
      errors.push(`${label}: missing proof`);
    }
    if (
      !entry.dependencies ||
      !Array.isArray(entry.dependencies.requirements) ||
      entry.dependencies.requirements.length === 0 ||
      !Array.isArray(entry.dependencies.components) ||
      !Array.isArray(entry.dependencies.scoringSeams)
    ) {
      errors.push(`${label}: invalid dependencies`);
    }
    if (
      ["blocked", "excluded"].includes(entry.disposition) &&
      !entry.revisitCondition
    ) {
      errors.push(`${label}: missing revisit condition`);
    }
    if (!Array.isArray(entry.operatingDomains)) {
      errors.push(`${label}: missing operating domains`);
    }
    if (!Array.isArray(entry.capabilityTags)) {
      errors.push(`${label}: missing capability tags`);
    }
  }

  const expectedSummary = {
    adminRoutes: {
      donor: 165,
      target: 181,
      normalizedMatches: 163,
      donorDifferences: 2,
      targetOnly: 18,
    },
    apiRoutes: {
      donor: 554,
      target: 521,
      normalizedMatches: 463,
      donorDifferences: 91,
      targetOnly: 58,
    },
    prismaModels: {
      donor: 274,
      target: 245,
      normalizedMatches: 226,
      donorDifferences: 48,
      targetOnly: 19,
    },
    prismaEnums: {
      donor: 112,
      target: 119,
      normalizedMatches: 99,
      donorDifferences: 13,
      targetOnly: 20,
    },
  };
  for (const [category, expected] of Object.entries(expectedSummary)) {
    if (JSON.stringify(manifest.summary?.[category]) !== JSON.stringify(expected)) {
      errors.push(
        `${category}: frozen summary mismatch; expected ${JSON.stringify(expected)}, received ${JSON.stringify(manifest.summary?.[category])}`,
      );
    }
  }

  const categorySummaryKey = {
    "admin-route": "adminRoutes",
    "api-route": "apiRoutes",
    "prisma-model": "prismaModels",
    "prisma-enum": "prismaEnums",
  };
  for (const [category, summaryKey] of Object.entries(categorySummaryKey)) {
    const donorCount = manifest.entries.filter(
      (entry) =>
        entry.category === category && entry.relation !== "target-only",
    ).length;
    const targetOnlyCount = manifest.entries.filter(
      (entry) => entry.category === category && entry.relation === "target-only",
    ).length;
    if (donorCount !== expectedSummary[summaryKey].donor) {
      errors.push(
        `${category}: ${donorCount} donor dispositions, expected ${expectedSummary[summaryKey].donor}`,
      );
    }
    if (targetOnlyCount !== expectedSummary[summaryKey].targetOnly) {
      errors.push(
        `${category}: ${targetOnlyCount} target-only dispositions, expected ${expectedSummary[summaryKey].targetOnly}`,
      );
    }
  }

  for (const surface of [
    "navigationAndDiscoverability",
    "backgroundJobs",
    "emailAndPublicLinks",
    "documentsAndExports",
  ]) {
    if (!manifest.coverage?.surfaces?.[surface]?.entryIds?.length) {
      errors.push(`coverage: missing ${surface} evidence`);
    }
  }
  for (const domain of REQUIRED_OPERATING_DOMAINS) {
    if (!manifest.coverage?.operatingDomains?.[domain]?.entryCount) {
      errors.push(`coverage: missing named operating domain ${domain}`);
    }
  }

  for (const sourcePath of [
    "app/admin/pipeline/sales-actions/page.tsx",
    "app/admin/project-engine/sales-force/page.tsx",
  ]) {
    const entry = manifest.entries.find(
      (candidate) => candidate.sourcePath === sourcePath,
    );
    if (
      !entry ||
      entry.disposition !== "blocked" ||
      entry.releaseLane !== "post-p1" ||
      entry.dependencies.components.length !== 6 ||
      entry.dependencies.scoringSeams.length !== 3 ||
      !entry.revisitCondition
    ) {
      errors.push(`${sourcePath}: incomplete frozen Sales Force disposition`);
    }
  }

  const acknowledgedResponse = manifest.entries.find(
    (entry) =>
      entry.sourcePath ===
      "app/api/admin/estimates/[id]/acknowledge-response/route.ts",
  );
  if (
    !acknowledgedResponse ||
    acknowledgedResponse.disposition !== "renamed" ||
    acknowledgedResponse.targetPath !==
      "app/api/app/estimates/[id]/acknowledge-response/route.ts"
  ) {
    errors.push("acknowledge-response: required rename disposition is missing");
  }

  if (errors.length) {
    throw new Error(`tenant-ready parity manifest validation failed:\n${errors.join("\n")}`);
  }
  return true;
}

function serializeManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function runCli() {
  const args = new Set(process.argv.slice(2));
  const allowedArgs = new Set(["--check"]);
  for (const arg of args) {
    if (!allowedArgs.has(arg)) {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  const manifest = buildTenantReadyParityManifest();
  const serialized = serializeManifest(manifest);
  const manifestPath = path.join(TARGET_REPO_ROOT, MANIFEST_RELATIVE_PATH);

  if (args.has("--check")) {
    let existing;
    try {
      existing = readFileSync(manifestPath, "utf8");
    } catch {
      throw new Error(
        `${MANIFEST_RELATIVE_PATH} is missing; run the generator without --check`,
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(existing);
    } catch (error) {
      throw new Error(
        `${MANIFEST_RELATIVE_PATH} is not valid JSON: ${error.message}`,
      );
    }
    validateTenantReadyParityManifest(parsed);
    if (existing !== serialized) {
      throw new Error(
        `${MANIFEST_RELATIVE_PATH} is stale; regenerate it with node scripts/build-tenant-ready-parity-manifest.mjs`,
      );
    }
    console.log(
      `check:tenant-ready-parity ✓ ${manifest.entries.length} dispositions; 0 missing; 0 duplicates`,
    );
    return;
  }

  mkdirSync(path.dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, serialized);
  console.log(
    `build:tenant-ready-parity ✓ wrote ${MANIFEST_RELATIVE_PATH} with ${manifest.entries.length} dispositions`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    runCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
