import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * The treatment send email must open with the workspace's brand header
 * (logo <img> when the workspace has one configured), not a hand-written
 * grey company-name eyebrow. Mirrors the loader in
 * treatment-send-history.test.ts: the real route source runs, with only the
 * database/mail boundaries stubbed.
 */
type Handler = (request: Request, context: { params: Promise<{ id: string; treatmentId: string }> }) => Promise<Response>;
const runtimeRequire = createRequire(import.meta.url);

function loadSend() {
  const row = {
    id: "brand-treatment", status: "DRAFT", version: 1,
    viewToken: null, viewTokenExpiresAt: null,
    project: { id: "brand-project", name: "Brand film", contact: { id: "brand-contact", name: "Brand Client", email: "client@example.invalid" } },
  };
  let sentHtml = "";
  const treatment = {
    findFirst: async () => row,
    update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(row, data); return row; },
    updateMany: async () => ({ count: 0 }),
  };
  const prisma = {
    treatment,
    tenantConfig: { findFirst: async () => ({ companyName: "Brand Films", resendSenderEmail: null, bccEmail: null }) },
    $transaction: async (fn: (tx: { treatment: typeof treatment }) => unknown) => fn({ treatment }),
  };
  const file = path.resolve("app/api/production/projects/[id]/treatment/[treatmentId]/send/route.ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  const exports: { POST?: Handler } = {};
  new Function("require", "exports", outputText)((id: string): unknown => {
    if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: Handler) => handler };
    if (id === "@/lib/admin-auth") return { authorizeRequest: async () => null };
    if (id === "@/lib/prisma") return { prisma };
    if (id === "@/lib/logger") return { logError: () => {} };
    // The real module reaches the tenant-scoped Prisma client this harness
    // does not set up; the project stays open for this test either way.
    if (id === "@/lib/wrap-access") return { refuseIfProjectClosed: async () => null };
    if (id === "@/lib/activity") return { logActivity: async () => {} };
    if (id === "@/lib/treatment-portal") return {
      generateTreatmentViewToken: () => "brand-token",
      treatmentViewTokenDefaultExpiry: () => new Date(Date.now() + 90 * 86_400_000),
    };
    if (id === "@/lib/share-tokens") return { buildShareUrl: () => "https://example.invalid/treatment/brand-token" };
    if (id === "@/lib/tenant-branding") return {
      getWorkspaceBrand: async () => ({
        companyName: "Brand Films",
        logoUrl: "https://example.invalid/logo.png",
        accentColor: "#123456",
      }),
    };
    if (id === "@/lib/email-brand-header") return runtimeRequire(path.resolve("lib/email-brand-header.ts"));
    if (id === "@/lib/resend-client") return {
      sendEmail: async (message: { html: string }) => { sentHtml = message.html; return { ok: true, id: "brand-acceptance" }; },
      isEmailAccepted: () => true, emailDeliveryFailureStatus: () => 502,
    };
    return runtimeRequire(id);
  }, exports);
  return {
    getSentHtml: () => sentHtml,
    call: () => exports.POST!(new Request("https://example.invalid/api/production/projects/brand-project/treatment/brand-treatment/send", { method: "POST" }), { params: Promise.resolve({ id: row.project.id, treatmentId: row.id }) }),
  };
}

test("treatment send email opens with the workspace logo, not a grey name eyebrow", async () => {
  const route = loadSend();
  const response = await route.call();
  assert.equal(response.status, 200);
  const html = route.getSentHtml();
  assert.match(html, /<img[^>]*src="https:\/\/example\.invalid\/logo\.png"/);
  assert.doesNotMatch(html, /letter-spacing: 3px/);
});
