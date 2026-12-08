import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  WORKSPACE_EDITABLE_FIELDS,
  diffWorkspaceSettings,
  toWorkspaceSettingsDTO,
  validateWorkspaceSettings,
  workspaceLastChangeFromActivity,
  workspaceSettingsPatchSchema,
  type WorkspaceSettingsValues,
} from "../../lib/workspace-settings";

const read = (path: string) => readFileSync(path, "utf8");

const savedSettings: WorkspaceSettingsValues = {
  companyName: "Northline Films",
  legalName: "Northline Films LLC",
  logoUrl: "https://assets.example.com/northline.png",
  primaryColor: "#334455",
  homeMarket: "DFW",
  ianaTimezone: "America/Chicago",
  currency: "USD",
  documentNumberPrefix: "NORTHLINE",
  replyToEmail: "production@example.com",
  bccEmail: null,
  mailingAddress: null,
  showPoweredByOnPublicPages: true,
};

test("workspace patch schema normalizes supported fields and rejects hidden or unsafe input", () => {
  const result = workspaceSettingsPatchSchema.safeParse({
    ...savedSettings,
    companyName: "  Northline Films  ",
    legalName: "  ",
    primaryColor: "#AABBCC",
    currency: "usd",
    replyToEmail: "  OPS@EXAMPLE.COM ",
    version: "2026-07-17T15:00:00.000Z",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.companyName, "Northline Films");
    assert.equal(result.data.legalName, null);
    assert.equal(result.data.primaryColor, "#aabbcc");
    assert.equal(result.data.currency, "USD");
    assert.equal(result.data.replyToEmail, "ops@example.com");
  }

  assert.equal(
    workspaceSettingsPatchSchema.safeParse({
      ...savedSettings,
      version: "2026-07-17T15:00:00.000Z",
      baselineRatesEnabled: false,
    }).success,
    false,
  );
  assert.equal(
    workspaceSettingsPatchSchema.safeParse({
      ...savedSettings,
      logoUrl: "http://assets.example.com/logo.png",
      version: "2026-07-17T15:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    workspaceSettingsPatchSchema.safeParse({
      ...savedSettings,
      logoUrl: "https://user:secret@assets.example.com/logo.png",
      version: "2026-07-17T15:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    workspaceSettingsPatchSchema.safeParse({
      ...savedSettings,
      ianaTimezone: "Central Time",
      version: "2026-07-17T15:00:00.000Z",
    }).success,
    false,
  );
});

test("workspace dirty state is an exact canonical diff and clears after a revert", () => {
  assert.deepEqual(WORKSPACE_EDITABLE_FIELDS, [
    "companyName",
    "legalName",
    "logoUrl",
    "primaryColor",
    "homeMarket",
    "ianaTimezone",
    "currency",
    "documentNumberPrefix",
    "replyToEmail",
    "bccEmail",
    "mailingAddress",
    "showPoweredByOnPublicPages",
  ]);
  assert.deepEqual(diffWorkspaceSettings(savedSettings, savedSettings), []);
  // Printed verbatim, so the canonical form trims and stops there. Lowercasing
  // it the way the email fields are lowercased would report a dirty form for a
  // change nobody made.
  assert.deepEqual(
    diffWorkspaceSettings(savedSettings, {
      ...savedSettings,
      mailingAddress: "  1 Trinity St, Dallas TX  ",
    }),
    ["mailingAddress"],
  );
  assert.deepEqual(
    diffWorkspaceSettings(savedSettings, {
      ...savedSettings,
      legalName: "Northline Productions LLC",
    }),
    ["legalName"],
  );
  assert.deepEqual(
    diffWorkspaceSettings(savedSettings, {
      ...savedSettings,
      companyName: " Northline Films ",
      currency: "usd",
      replyToEmail: "PRODUCTION@EXAMPLE.COM",
    }),
    [],
  );
});

test("every editable workspace field has a verified runtime consumer", () => {
  const consumers: Record<
    (typeof WORKSPACE_EDITABLE_FIELDS)[number],
    string
  > = {
    companyName: read("lib/tenant-branding.ts"),
    legalName: read("app/app/estimates/EstimateBuilder.tsx"),
    logoUrl: read("lib/tenant-branding.ts"),
    primaryColor: read("lib/tenant-branding.ts"),
    homeMarket: read("app/app/locations/page.tsx"),
    ianaTimezone: read("lib/route-tenant.ts"),
    currency: read("app/api/production/projects/[id]/invoices/route.ts"),
    // The prefix used to be read inline in app/api/estimates/route.ts. All
    // three estimate-creation paths now allocate through the one locked
    // allocator, and it is the single reader of the setting.
    documentNumberPrefix: read("lib/estimate-number.ts"),
    replyToEmail: read("app/api/people/contacts/[id]/email/route.ts"),
    bccEmail: read("app/api/production/callsheets/[id]/send/route.ts"),
    // The blog broadcast is the only bulk send PE has, and it refuses to run
    // without this. Every other outbound message is transactional.
    mailingAddress: read("app/api/blog/notify/route.ts"),
    showPoweredByOnPublicPages: read("app/cs/[token]/page.tsx"),
  };

  for (const field of WORKSPACE_EDITABLE_FIELDS) {
    assert.match(consumers[field], new RegExp(`\\b${field}\\b`), field);
  }
});

test("workspace validation returns field-addressable enterprise errors", () => {
  const result = validateWorkspaceSettings({
    ...savedSettings,
    primaryColor: "#12",
    ianaTimezone: "Central Time",
    currency: "US",
    replyToEmail: "not-an-email",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.fieldErrors.primaryColor ?? "", /six-digit/i);
    assert.match(result.fieldErrors.ianaTimezone ?? "", /IANA/i);
    assert.match(result.fieldErrors.currency ?? "", /three-letter/i);
    assert.match(result.fieldErrors.replyToEmail ?? "", /email/i);
  }
});

test("workspace DTO allowlists stored data and safely normalizes legacy brand values", () => {
  const stored = {
    ...savedSettings,
    primaryColor: "#abc",
    updatedAt: new Date("2026-07-17T15:00:00.000Z"),
    portalSubdomain: "must-not-leak",
    resendSenderDomain: "must-not-leak.example",
  };
  const dto = toWorkspaceSettingsDTO(stored, { writable: true });

  assert.equal(dto.primaryColor, "#aabbcc");
  assert.equal(dto.version, "2026-07-17T15:00:00.000Z");
  assert.equal("portalSubdomain" in dto, false);
  assert.equal("resendSenderDomain" in dto, false);

  const unsafeLogoDto = toWorkspaceSettingsDTO(
    {
      ...stored,
      logoUrl: "https://user:secret@assets.example.com/logo.png",
    },
    { writable: true },
  );
  assert.equal(unsafeLogoDto.logoUrl, null);
});

test("workspace last-change summary filters unknown fields and keeps actor evidence", () => {
  assert.deepEqual(
    workspaceLastChangeFromActivity({
      createdAt: new Date("2026-07-17T15:01:00.000Z"),
      metadata: {
        actorName: "Workspace Owner",
        actorEmail: "owner@example.com",
        changedFields: ["companyName", "portalSubdomain"],
      },
    }),
    {
      changedAt: "2026-07-17T15:01:00.000Z",
      actorName: "Workspace Owner",
      actorEmail: "owner@example.com",
      changedFields: ["companyName"],
    },
  );
});

test("workspace form exposes only operational controls and truthful recovery states", () => {
  const page = read("app/app/system/workspace/page.tsx");
  const form = read("components/system/WorkspaceSettingsForm.tsx");
  const css = read("app/globals.css");

  assert.match(page, /AdminPaperPage width="standard"/);
  assert.match(page, /writable=/);
  assert.match(page, /lastChange=/);
  assert.match(page, /Company settings could not load/);

  assert.doesNotMatch(form, /weekStartsOn/);
  assert.doesNotMatch(form, /payrollBurden/);
  assert.doesNotMatch(form, /salesTax/);
  assert.doesNotMatch(form, /baselineRatesEnabled/);
  assert.doesNotMatch(form, /Producer plan|Studio and Company/);
  assert.doesNotMatch(form, /FileUpload/);
  assert.match(form, /WorkspaceLogoUpload/);
  assert.match(form, /beforeunload/);
  assert.match(form, /Reset changes/);
  assert.match(form, /aria-invalid/);
  assert.match(form, /workspace-change-summary/);
  assert.match(form, /This workspace is read-only/);
  assert.match(css, /\.workspace-read-only-notice/);
  assert.match(css, /\.workspace-field-error/);
  assert.match(css, /\.workspace-change-summary/);
});

test("workspace API is allowlisted, versioned, audited, and returns stable recovery contracts", () => {
  const route = read("app/api/system/workspace/route.ts");
  const persistence = read("lib/workspace-settings-persistence.ts");

  assert.match(route, /workspaceSettingsPatchSchema/);
  assert.match(route, /toWorkspaceSettingsDTO/);
  assert.match(route, /request\.json\(\)\.catch/);
  assert.match(route, /cache-control": "private, no-store/);
  assert.match(route, /status:\s*402/);
  assert.match(route, /status:\s*409/);
  assert.match(route, /persistWorkspaceSettings/);
  assert.match(persistence, /updateMany/);
  assert.match(persistence, /workspace\.settings\.updated/);
  assert.match(persistence, /activity\.create/);
  assert.match(persistence, /changedFields/);
  assert.doesNotMatch(`${route}\n${persistence}`, /baselineRatesEnabled/);
  assert.doesNotMatch(`${route}\n${persistence}`, /weekStartsOn/);
  assert.doesNotMatch(`${route}\n${persistence}`, /payrollBurdenBps/);
  assert.doesNotMatch(`${route}\n${persistence}`, /salesTaxBps/);
});

test("workspace logo upload is tenant-gated and stored server side, never through a Blob client token", () => {
  const upload = read("app/api/system/workspace/logo/route.ts");
  const control = read("components/system/WorkspaceLogoUpload.tsx");

  assert.match(upload, /requireSystemAdmin\(\)/);
  assert.match(upload, /requireTenant\(\)\.writable === false/);
  assert.match(upload, /status: 402/);
  assert.match(upload, /request\.formData\(\)/);
  assert.match(upload, /\["image\/png", "image\/jpeg", "image\/webp"\]/);
  assert.match(upload, /normalizeWorkspaceLogo\(/);
  assert.match(upload, /storeWorkspaceLogo\(/);
  // Production has no BLOB_READ_WRITE_TOKEN, which handleUpload requires.
  assert.doesNotMatch(upload, /from "@vercel\/blob|handleUpload\(/);
  assert.doesNotMatch(control, /@vercel\/blob/);
  assert.match(control, /type="file"/);
  assert.match(control, /image\/png,image\/jpeg,image\/webp/);
  assert.match(control, /body\.append\("file", file\)/);
  assert.match(control, /ApiMessageError/);
  assert.match(control, /Logo uploaded and staged/);
  assert.match(control, /aria-live="polite"/);
});

test("an uploaded logo is normalized to a trimmed PNG no larger than 512px", async () => {
  const { default: sharp } = await import("sharp");
  const { normalizeWorkspaceLogo } = await import("../../lib/workspace-logo-store");
  // 1200x600 white canvas with a 600x300 red block in the middle.
  const block = await sharp({
    create: { width: 600, height: 300, channels: 3, background: "#d00000" },
  }).png().toBuffer();
  const jpeg = await sharp({
    create: { width: 1200, height: 600, channels: 3, background: "#ffffff" },
  })
    .composite([{ input: block, left: 300, top: 150 }])
    .jpeg()
    .toBuffer();

  const png = await normalizeWorkspaceLogo(jpeg);
  assert.ok(png, "a valid JPEG should normalize");
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, "png");
  assert.ok(Math.max(meta.width ?? 0, meta.height ?? 0) <= 512);
  // The white border is trimmed, leaving the 2:1 block.
  assert.ok(Math.abs((meta.width ?? 0) / (meta.height ?? 1) - 2) < 0.05);

  assert.equal(await normalizeWorkspaceLogo(Buffer.from("not an image")), null);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>');
  assert.equal(await normalizeWorkspaceLogo(svg), null, "SVG is refused on manual upload");
});
