/**
 * Google Sheets: the live workspace workbook (lib/google-sheets-workbook.ts),
 * the Sheets v4 client (lib/google-sheets-api.ts) and sheet imports
 * (lib/google-sheets-import.ts).
 *
 * Every Google call is answered by a stubbed fetch, so these pin the requests
 * sent (tabs, frozen bold headers, currency and date formats, write then clear
 * the remainder), deterministic rows, the dry run's per-row answers and
 * dedupe, the not-configured and not-connected answers, the Sheets token
 * refresh, and that one workspace never sees another's workbook or rows.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import {
  columnLetter,
  createSpreadsheet,
  formatRequests,
  remainderRanges,
  spreadsheetIdFromInput,
  writeTab,
} from "../../lib/google-sheets-api";
import {
  GoogleSheetsNotConfiguredError,
  SUMMARY_TAB,
  WORKBOOK_TABS,
  WORKBOOK_TAB_TITLES,
  buildTabValues,
  buildWorkbookValues,
  googleSheetsConfigured,
  googleSheetsErrorResponse,
  hashValues,
  sheetsAccessToken,
  text,
  workbookTitle,
  type WorkbookTabTitle,
} from "../../lib/google-sheets-workbook";
import {
  budgetCandidates,
  planImport,
  suggestMapping,
} from "../../lib/google-sheets-import";
import { GoogleSheetsError } from "../../lib/google-sheets";
import { googleGrantOutcome } from "../../lib/integrations/google-signin";
import { startDatabase } from "./helpers/ephemeral-db";

type Call = { url: string; method: string; body: unknown };
const realFetch = globalThis.fetch;
let calls: Call[] = [];

function stubFetch(answer: (call: Call) => { status?: number; json: unknown }) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = init?.body;
    let body: unknown = null;
    if (typeof raw === "string") {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const call = { url: String(input), method: init?.method ?? "GET", body };
    calls.push(call);
    const { status = 200, json } = answer(call);
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

beforeEach(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-secret";
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const emptyRows = () =>
  Object.fromEntries(Object.keys(WORKBOOK_TABS).map((t) => [t, []])) as unknown as Record<WorkbookTabTitle, (string | number | null)[][]>;

test("the workbook has every tab the spec names, plus Summary, and a workspace title", () => {
  assert.deepEqual(WORKBOOK_TAB_TITLES, [
    "Projects",
    "Estimates",
    "Budget lines",
    "Client invoices",
    "Crew bills",
    "Crew",
    "Clients",
    "Contacts",
    "Vendors",
    "Call sheets",
    "Bank transactions",
    "Summary",
  ]);
  assert.equal(workbookTitle("Geared Like A Machine"), "Production Engine: Geared Like A Machine");
  for (const title of Object.keys(WORKBOOK_TABS) as WorkbookTabTitle[]) {
    assert.equal(WORKBOOK_TABS[title][0].header, "PE id", `${title} leads with the stable PE id`);
  }
  const values = buildWorkbookValues(emptyRows());
  assert.deepEqual(values["Budget lines"][0], ["PE id", "Project PE id", "Project", "Category", "Description", "Planned", "Actual", "Variance"]);
  assert.ok(String(values[SUMMARY_TAB][2][1]).startsWith("=SUM('Estimates'!F2:F"));
  assert.match(String(values[SUMMARY_TAB][7][1]), /^=SUMIF\('Client invoices'!D2:D,"paid",'Client invoices'!G2:G\)$/);
});

test("create sends every tab with a frozen header row", async () => {
  stubFetch(() => ({ json: { spreadsheetId: "sheet_1234567890", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet_1234567890/edit", sheets: [{ properties: { sheetId: 7, title: "Projects" } }] } }));
  const created = await createSpreadsheet("tok", "Production Engine: Test", WORKBOOK_TAB_TITLES);
  assert.equal(calls[0].url, "https://sheets.googleapis.com/v4/spreadsheets");
  assert.equal(calls[0].method, "POST");
  const body = calls[0].body as { properties: { title: string }; sheets: Array<{ properties: { title: string; gridProperties: { frozenRowCount: number } } }> };
  assert.equal(body.properties.title, "Production Engine: Test");
  assert.deepEqual(body.sheets.map((s) => s.properties.title), [...WORKBOOK_TAB_TITLES]);
  assert.ok(body.sheets.every((s) => s.properties.gridProperties.frozenRowCount === 1));
  assert.deepEqual(created.tabs, [{ title: "Projects", sheetId: 7, rowCount: 0, columnCount: 0 }]);
});

test("formats: bold frozen header, currency and date number formats on the right columns", () => {
  type Req = {
    updateSheetProperties: { properties: { gridProperties: { frozenRowCount: number } } };
    repeatCell: {
      range: { sheetId: number; startRowIndex: number; endRowIndex?: number; startColumnIndex?: number };
      cell: { userEnteredFormat: { textFormat: { bold: boolean }; numberFormat: { type: string } } };
    };
  };
  const requests = formatRequests(42, WORKBOOK_TABS["Client invoices"]) as Req[];
  assert.equal(requests[0].updateSheetProperties.properties.gridProperties.frozenRowCount, 1);
  assert.equal(requests[1].repeatCell.cell.userEnteredFormat.textFormat.bold, true);
  assert.deepEqual(requests[1].repeatCell.range, { sheetId: 42, startRowIndex: 0, endRowIndex: 1 });
  const formats = requests.slice(2).map((r) => [r.repeatCell.range.startColumnIndex, r.repeatCell.cell.userEnteredFormat.numberFormat.type]);
  // Subtotal, Tax, Total are currency; Issued, Due, Paid are dates.
  assert.deepEqual(formats, [[4, "CURRENCY"], [5, "CURRENCY"], [6, "CURRENCY"], [7, "DATE"], [8, "DATE"], [9, "DATE"]]);
  assert.ok(requests.slice(2).every((r) => r.repeatCell.range.startRowIndex === 1));
});

test("rows are ordered by PE id, so the same data always hashes the same", () => {
  const columns = WORKBOOK_TABS.Clients;
  const a = buildTabValues(columns, [["c3", "Gamma", 0, null], ["c1", "Alpha", 12.5, null], ["c2", "Beta", 0, null]]);
  const b = buildTabValues(columns, [["c2", "Beta", 0, null], ["c3", "Gamma", 0, null], ["c1", "Alpha", 12.5, null]]);
  assert.deepEqual(a.map((r) => r[0]), ["PE id", "c1", "c2", "c3"]);
  assert.equal(hashValues(a), hashValues(b));
  assert.notEqual(hashValues(a), hashValues(buildTabValues(columns, [["c1", "Alpha", 13, null]])));
  // Text that would read as a formula stays text.
  assert.equal(text("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(text("+1 555 0100"), "'+1 555 0100");
});

test("a tab rewrite writes the new block first, then clears everything outside it", async () => {
  stubFetch(() => ({ json: {} }));
  await writeTab("tok", "sheet_1234567890", "Budget lines", [["PE id", "Project"], ["b1", "Spot"], ["b2", "Spot"]]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, "PUT");
  assert.match(calls[0].url, /values\/'Budget%20lines'!A1%3AB3\?valueInputOption=USER_ENTERED$/);
  assert.deepEqual((calls[0].body as { values: unknown[][] }).values, [["PE id", "Project"], ["b1", "Spot"], ["b2", "Spot"]]);
  assert.equal(calls[1].method, "POST");
  assert.match(calls[1].url, /values:batchClear$/);
  assert.deepEqual((calls[1].body as { ranges: string[] }).ranges, ["'Budget lines'!A4:ZZ", "'Budget lines'!C1:ZZ"]);
  assert.deepEqual(remainderRanges("O'Brien", 3, 1), ["'O''Brien'!A2:ZZ", "'O''Brien'!D1:ZZ"]);
  assert.equal(columnLetter(0), "A");
  assert.equal(columnLetter(26), "AA");
});

test("a pasted link or a bare id resolves to the spreadsheet id; anything else does not", () => {
  assert.equal(spreadsheetIdFromInput("https://docs.google.com/spreadsheets/d/1AbC_def-GHIjkl/edit#gid=0"), "1AbC_def-GHIjkl");
  assert.equal(spreadsheetIdFromInput("1AbC_def-GHIjkl"), "1AbC_def-GHIjkl");
  assert.equal(spreadsheetIdFromInput("https://example.com/../etc"), null);
});

test("the Sheets row uses drive.file and recognizes existing broad grants", () => {
  const drive = "https://www.googleapis.com/auth/drive.file";
  const sheets = "https://www.googleapis.com/auth/spreadsheets";
  const byId = (scopes: string[]) => Object.fromEntries(googleGrantOutcome(scopes).map((g) => [g.providerId, g.granted]));
  assert.equal(byId([drive]).google_sheets, true);
  assert.equal(byId([drive]).google_drive, true);
  assert.equal(byId([drive, sheets]).google_sheets, true);
  assert.equal(byId([sheets]).google_sheets, true);
  assert.equal(byId([]).google_sheets, false);
});

test("import: suggested mapping, per-row dry-run errors and in-sheet dedupe", async () => {
  const headers = ["Company", "Category", "Email", "Phone"];
  const mapping = suggestMapping("vendors", headers);
  assert.equal(mapping.name, 0);
  assert.equal(mapping.category, 1);
  assert.equal(mapping.email, 2);

  const vendors = await planImport("vendors", mapping, [
    ["Keslow Camera", "Camera", "rent@keslow.test", "310"],
    ["", "Grip", "", ""],
    ["keslow  camera", "Camera", "", ""],
    ["Hollywood Rentals", "Lighting", "", ""],
  ]);
  assert.equal(vendors.ready, 2);
  assert.equal(vendors.invalid, 1);
  assert.equal(vendors.duplicate, 1);
  assert.deepEqual(vendors.rows.map((r) => [r.line, r.status]), [[2, "ready"], [3, "invalid"], [4, "duplicate"], [5, "ready"]]);

  const contacts = await planImport("contacts", { name: 0, email: 1 }, [
    ["Ana Ruiz", "ana@example.test"],
    ["Ana R.", "ANA@example.test"],
    ["Bo", "not-an-email"],
    ["", ""],
  ]);
  assert.deepEqual(contacts.rows.map((r) => r.status), ["ready", "duplicate", "invalid"]);

  const budget = budgetCandidates({ category: 0, description: 1, rate: 2, days: 3 }, [
    ["B", "Director of photography", "$2,500", "3"],
    ["Camera Rental", "Alexa package", "1800", ""],
    ["Z", "Mystery", "100", "1"],
    ["C", "Grip truck", "lots", "1"],
    ["C", "Generator", "900", "400"],
  ]);
  assert.deepEqual(budget.plan.rows.map((r) => r.status), ["ready", "ready", "invalid", "invalid", "invalid"]);
  assert.deepEqual(budget.candidates[0], { category: "B", description: "Director of photography", rate: 2500, rateType: "DAY", quantity: 1, days: 3 });
  assert.equal(budget.candidates[1].days, 1);
  assert.match((budget.plan.rows[2] as { reason: string }).reason, /not an AICP category/);

  await assert.rejects(planImport("crew", { name: 0 }, [["Sam", "Gaffer"]]), (error: unknown) =>
    error instanceof GoogleSheetsError && error.status === 400 && /Role/.test(error.message),
  );
});

test("not configured is a 503, not connected is a 409, and neither crashes", async () => {
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  assert.equal(googleSheetsConfigured(), false);
  await assert.rejects(sheetsAccessToken(), GoogleSheetsNotConfiguredError);
  const notConfigured = googleSheetsErrorResponse(new GoogleSheetsNotConfiguredError("x"), "test", "fallback");
  assert.equal(notConfigured.status, 503);
  assert.equal(((await notConfigured.json()) as { code: string }).code, "google_not_configured");
  const notConnected = googleSheetsErrorResponse(new GoogleSheetsError("Connect Google first.", 409), "test", "fallback");
  assert.equal(notConnected.status, 409);
  assert.equal(((await notConnected.json()) as { code: string }).code, "google_not_connected");
});

test("Sheets token refresh, a full sync, an unchanged re-sync, crew dedupe and tenant isolation", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.MCP_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { _resetKeyCacheForTests, encryptCredentials, decryptCredentials } = await import("../../lib/mcp-credentials");
    const { requireIntegrationAccessToken } = await import("../../lib/integrations/connection");
    const workbook = await import("../../lib/google-sheets-workbook");
    const sheetsImport = await import("../../lib/google-sheets-import");
    _resetKeyCacheForTests();

    const tenantA = await prismaUnsafe.tenant.create({ data: { slug: "sheets-a", name: "Sheets A", status: "ACTIVE" } });
    const tenantB = await prismaUnsafe.tenant.create({ data: { slug: "sheets-b", name: "Sheets B", status: "ACTIVE" } });
    await prismaUnsafe.client.create({ data: { tenantId: tenantA.id, name: "Client of A" } });
    await prismaUnsafe.client.create({ data: { tenantId: tenantB.id, name: "Client of B" } });
    await prismaUnsafe.crewMember.create({ data: { tenantId: tenantA.id, name: "Existing Gaffer", role: "Gaffer", email: "gaffer@a.test" } });
    const integration = await prismaUnsafe.tenantIntegration.create({
      data: {
        tenantId: tenantA.id,
        name: "Google Sheets",
        slug: "google_sheets",
        provider: "google_sheets",
        authType: "oauth",
        status: "connected",
        enabled: true,
        encryptedCredentials: encryptCredentials({ accessToken: "old-access", refreshToken: "refresh-a" }),
        metadata: { oauthProvider: "google_sheets", tokenExpiresAt: new Date(Date.now() - 60_000).toISOString() },
      },
    });

    const asA = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantA.id, writable: true } as never, fn);
    const asB = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenantB.id, writable: true } as never, fn);

    // Token refresh: an expired Sheets token is refreshed against Google's
    // token endpoint and stored encrypted.
    stubFetch((call) =>
      call.url === "https://oauth2.googleapis.com/token"
        ? { json: { access_token: "new-access", expires_in: 3600 } }
        : { status: 500, json: {} },
    );
    assert.equal(await asA(() => requireIntegrationAccessToken("google_sheets")), "new-access");
    assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
    assert.match(String(calls[0].body), /refresh_token=refresh-a/);
    const stored = await prismaUnsafe.tenantIntegration.findUniqueOrThrow({ where: { id: integration.id } });
    assert.equal(decryptCredentials(stored.encryptedCredentials!).accessToken, "new-access");

    // B has no Google connection: a 409, not a crash, and no workbook.
    await assert.rejects(asB(() => workbook.sheetsAccessToken()), (e: unknown) => e instanceof GoogleSheetsError && e.status === 409);
    assert.equal(await asB(() => workbook.workbookStatus()), null);

    // A creates its workbook: one spreadsheet, every tab written once.
    let nextSheetId = 100;
    const google = (call: Call) => {
      if (call.url === "https://sheets.googleapis.com/v4/spreadsheets" && call.method === "POST") {
        return { json: { spreadsheetId: "wb_1234567890", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/wb_1234567890/edit", sheets: WORKBOOK_TAB_TITLES.map((title) => ({ properties: { sheetId: nextSheetId++, title } })) } };
      }
      if (call.method === "GET" && call.url.startsWith("https://sheets.googleapis.com/v4/spreadsheets/wb_1234567890?")) {
        return { json: { properties: { title: "Production Engine: Sheets A" }, sheets: WORKBOOK_TAB_TITLES.map((title, i) => ({ properties: { sheetId: 100 + i, title } })) } };
      }
      return { json: {} };
    };
    stubFetch(google);
    const created = await asA(() => workbook.createWorkbook({ userId: "user-a" }));
    assert.equal(created.spreadsheetId, "wb_1234567890");
    assert.equal(created.lastError, null);
    assert.equal(created.tabRowCounts.Clients, 1);
    assert.equal(created.tabRowCounts.Crew, 1);
    assert.equal((calls[0].body as { properties: { title: string } }).properties.title, "Production Engine: Sheets A");
    const puts = calls.filter((c) => c.method === "PUT");
    assert.equal(puts.length, WORKBOOK_TAB_TITLES.length);
    const clientsPut = puts.find((c) => c.url.includes("Clients"))!;
    const written = JSON.stringify((clientsPut.body as { values: unknown }).values);
    assert.match(written, /Client of A/);
    assert.doesNotMatch(written, /Client of B/, "tenant B's rows never reach tenant A's workbook");

    // Nothing changed: a re-sync reads the tab list and rewrites nothing.
    stubFetch(google);
    const again = await asA(() => workbook.syncWorkbook());
    assert.equal(again.written.length, 0);
    assert.equal(calls.filter((c) => c.method === "PUT").length, 0);

    // A new client changes one tab: only that tab (and nothing else) is rewritten.
    await prismaUnsafe.client.create({ data: { tenantId: tenantA.id, name: "Second client of A" } });
    stubFetch(google);
    const changed = await asA(() => workbook.syncWorkbook());
    assert.deepEqual(changed.written, ["Clients"]);

    // B still cannot see A's workbook row.
    assert.equal(await asB(() => workbook.workbookStatus()), null);

    // Crew import: an existing crew member (by email) is a duplicate, the rest land.
    const rows = [["Existing G.", "Gaffer", "GAFFER@a.test", ""], ["New Key Grip", "Key Grip", "", "650"], ["New Key Grip", "Key Grip", "", ""]];
    const map = { name: 0, role: 1, email: 2, dayRate: 3 };
    const dry = await asA(() => sheetsImport.planImport("crew", map, rows));
    assert.deepEqual(dry.rows.map((r) => r.status), ["duplicate", "ready", "duplicate"]);
    assert.equal(await prismaUnsafe.crewMember.count({ where: { tenantId: tenantA.id } }), 1, "the dry run writes nothing");
    const done = await asA(() => sheetsImport.commitImport("crew", map, rows));
    assert.equal(done.created, 1);
    const added = await prismaUnsafe.crewMember.findFirstOrThrow({ where: { tenantId: tenantA.id, name: "New Key Grip" } });
    assert.equal(added.dayRateCents, 65000);
    assert.equal(await prismaUnsafe.crewMember.count({ where: { tenantId: tenantB.id } }), 0);

    // Disconnect forgets the spreadsheet and never calls Google.
    stubFetch(() => ({ status: 500, json: {} }));
    assert.equal(await asA(() => workbook.disconnectWorkbook()), 1);
    assert.equal(calls.length, 0);
    assert.equal(await asA(() => workbook.workbookStatus()), null);
  } finally {
    await db.stop();
  }
});

test("Safari is never sent into Google's file chooser, and a Google connect points at the Sheets card", async () => {
  const { readFileSync } = await import("node:fs");
  const card = readFileSync("components/system/GoogleSheetsCard.tsx", "utf8");
  const manager = readFileSync("components/system/IntegrationsManager.tsx", "utf8");
  // The chooser renders "Can't access your Google Account" in Safari, with no
  // way out. Selected-file import directs them to a supported browser.
  assert.match(card, /drivePickerConfig\(\) && !safari && \(/);
  assert.match(card, /<section id="google-sheets"/);
  assert.doesNotMatch(card, /Paste the sheet|sheetInput|Google Sheets link/);
  assert.match(card, /Chrome or Firefox/);
  assert.match(manager, /\{!safari && \(\s*<button[^]*?chooseDriveFiles\(integration\)/);
  assert.match(manager, /pickerConfigured && !safari && \(/);
  assert.match(manager, /href="#google-sheets"/);
  assert.match(manager, /Create your live Google Sheets workbook/);
});

test("a switched-off Sheets API is named as such, never as a reconnect problem", async () => {
  const { failure } = await import("../../lib/google-sheets-api");
  const disabled = failure(403, "create", "SERVICE_DISABLED");
  assert.match(disabled.message, /isn't switched on/);
  assert.doesNotMatch(disabled.message, /Reconnect/);
  assert.match(failure(403, "create", "insufficientPermissions").message, /reconnect Google/);
  assert.match(failure(403, "create").message, /Google Drive file chooser/);
  assert.doesNotMatch(failure(403, "create").message, /Sheets ticked/);
});
