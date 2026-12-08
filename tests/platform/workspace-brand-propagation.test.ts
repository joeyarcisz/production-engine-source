import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { sanitizeWorkspaceBrand } from "../../lib/tenant-branding";

const read = (path: string) => readFileSync(path, "utf8");

test("shared workspace brand sanitizes logo, accent, and contact values", () => {
  assert.deepEqual(
    sanitizeWorkspaceBrand({
      companyName: "  Northline Films  ",
      legalName: " Northline Films LLC ",
      logoUrl: "https://assets.example.com/logo.webp",
      primaryColor: "#AABBCC",
      replyToEmail: " OPS@EXAMPLE.COM ",
      showPoweredByOnPublicPages: false,
    }),
    {
      companyName: "Northline Films",
      legalName: "Northline Films LLC",
      logoUrl: "https://assets.example.com/logo.webp",
      accentColor: "#AABBCC",
      email: "ops@example.com",
      showPoweredByOnPublicPages: false,
    },
  );

  assert.equal(
    sanitizeWorkspaceBrand({
      companyName: "Northline Films",
      legalName: null,
      logoUrl: "javascript:alert(1)",
      primaryColor: "url(https://bad.example)",
      replyToEmail: null,
      showPoweredByOnPublicPages: true,
    }).logoUrl,
    null,
  );
  assert.equal(
    sanitizeWorkspaceBrand({
      companyName: "Northline Films",
      legalName: null,
      logoUrl: "https://user:secret@assets.example.com/logo.png",
      primaryColor: "#334455",
      replyToEmail: null,
      showPoweredByOnPublicPages: true,
    }).logoUrl,
    null,
  );
});

test("PrintDocShell renders the workspace logo, name, and sanitized accent contract", () => {
  const shell = read("components/shared/PrintDocShell.tsx");

  assert.match(shell, /brand\.logoUrl/);
  assert.match(shell, /brand\.accentColor/);
  assert.match(shell, /alt={`\$\{brand\.companyName\} logo`}/);
  assert.match(shell, /--print-brand-accent/);
  assert.match(shell, /brand\.companyName/);
});

test("core print paths resolve one shared workspace brand contract", () => {
  const tenantBranding = read("lib/tenant-branding.ts");
  const callSheet = read("lib/call-sheet-print.tsx");
  const talentCallSheet = read("lib/talent-call-sheet-print.tsx");
  const shotList = read("app/sl/[token]/page.tsx");
  const schedule = read("app/sds/[token]/page.tsx");

  assert.match(tenantBranding, /getWorkspaceBrand/);
  assert.match(callSheet, /getWorkspaceBrand/);
  assert.match(callSheet, /brand={brand}/);
  assert.match(talentCallSheet, /getWorkspaceBrand/);
  assert.match(talentCallSheet, /brand={brand}/);
  assert.match(shotList, /getWorkspaceBrand/);
  assert.doesNotMatch(shotList, /const brand: PrintBrand/);
  assert.match(schedule, /getWorkspaceBrand/);
  assert.doesNotMatch(schedule, /const brand: PrintBrand/);
});

test("legacy settings keeps branding reads but has no alternate write form or PATCH", () => {
  const settings = read("app/app/settings/page.tsx");
  const route = read("app/api/admin/tenant/branding/route.ts");

  assert.doesNotMatch(settings, /BrandingSettings/);
  assert.match(settings, /href="\/app\/system\/workspace"/);
  assert.match(settings, /Manage company profile/);
  assert.match(route, /export const GET/);
  assert.doesNotMatch(route, /export const PATCH/);
});
