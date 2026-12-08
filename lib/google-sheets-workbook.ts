/**
 * The live workspace workbook: one "Production Engine: <workspace>" Google
 * Sheet per workspace, kept current by app/api/cron/google-sheets-sync and the
 * card's Sync now button.
 *
 * Production Engine is the source of truth. The sync only ever writes: every
 * tab is rebuilt from the database, rows ordered by their PE id so the same
 * data always produces the same sheet, and a tab whose content hash has not
 * changed since the last sync is left alone. Edits made in the sheet are
 * overwritten on the next change to that tab, which the card says plainly.
 *
 * Money is written in dollars (the database's integer cents divided by 100,
 * once, here) with a currency format on the column. Dates are written as
 * yyyy-mm-dd text, which USER_ENTERED turns into real dates.
 */
import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { lineGrandTotalCents } from "@/lib/budget-utils";
import { lineActualCents } from "@/lib/budget-aicp-workbook";
import { crewInvoiceAmountCents } from "@/lib/crew-invoice-amount";
import { requireIntegrationAccessToken } from "@/lib/integrations/connection";
import {
  getOAuthIntegrationProvider,
  hasOAuthClientCredentials,
} from "@/lib/integrations/catalog";
import { logError } from "@/lib/logger";
import { GoogleSheetsError } from "@/lib/google-sheets";
import {
  addTabs,
  batchUpdate,
  columnLetter,
  createSpreadsheet,
  formatRequests,
  getSpreadsheet,
  quoteTitle,
  writeTab,
  type SheetCell,
  type SheetColumn,
  type SheetTab,
} from "@/lib/google-sheets-api";

/** Rows past this are left out of a tab rather than risk Google's cell cap. */
export const MAX_ROWS_PER_TAB = 20_000;

export const GOOGLE_SHEETS_NOT_CONFIGURED =
  "Google Sheets isn't set up on this server yet. Ask your Production Engine administrator to add the Google sign-in settings.";

export class GoogleSheetsNotConfiguredError extends Error {}

/** Whether this deployment can sign in to Google at all (the operator's settings). */
export function googleSheetsConfigured(): boolean {
  const provider = getOAuthIntegrationProvider("google_sheets");
  return Boolean(provider && hasOAuthClientCredentials(provider));
}

export function assertGoogleSheetsConfigured(): void {
  if (!googleSheetsConfigured()) throw new GoogleSheetsNotConfiguredError(GOOGLE_SHEETS_NOT_CONFIGURED);
}

/**
 * One answer shape for every Google Sheets route: 503 when the server has no
 * Google sign-in, the authored status and message for a Sheets failure (409
 * when Google is not connected), and a logged 500 otherwise.
 */
export function googleSheetsErrorResponse(error: unknown, route: string, fallback: string): Response {
  if (error instanceof GoogleSheetsNotConfiguredError) {
    return Response.json({ error: error.message, code: "google_not_configured" }, { status: 503 });
  }
  if (error instanceof GoogleSheetsError) {
    return Response.json(
      { error: error.message, ...(error.status === 409 ? { code: "google_not_connected" } : {}) },
      { status: error.status },
    );
  }
  if (error instanceof Error && error.name === "TenantScopeWriteError") {
    return Response.json({ error: "This workspace is read-only. Reactivate the plan to continue." }, { status: 402 });
  }
  logError({ route }, error);
  return Response.json({ error: fallback }, { status: 500 });
}

export const GOOGLE_SHEETS_NOT_CONNECTED =
  "Connect Google and allow access to files you use with Production Engine. It's one sign in, on this page under Google.";

const c = (header: string): SheetColumn => ({ header, kind: "text" });
const money = (header: string): SheetColumn => ({ header, kind: "currency" });
const date = (header: string): SheetColumn => ({ header, kind: "date" });

/** The data tabs, in workbook order. Summary is added after them. */
export const WORKBOOK_TABS = {
  Projects: [c("PE id"), c("Project"), c("Client"), c("Status"), c("Phase"), date("Start date"), date("End date"), money("Budget low"), money("Budget high"), c("PO number"), date("Updated")],
  Estimates: [c("PE id"), c("Estimate number"), c("Title"), c("Client"), c("Status"), money("Total"), c("Currency"), date("Valid until"), c("Project PE id"), date("Created")],
  "Budget lines": [c("PE id"), c("Project PE id"), c("Project"), c("Category"), c("Description"), money("Planned"), money("Actual"), money("Variance")],
  "Client invoices": [c("PE id"), c("Invoice number"), c("Project"), c("Status"), money("Subtotal"), money("Tax"), money("Total"), date("Issued"), date("Due"), date("Paid")],
  "Crew bills": [c("PE id"), c("Crew member"), c("Role"), c("Project"), c("Status"), money("Amount"), date("Paid"), date("Created")],
  Crew: [c("PE id"), c("Name"), c("Role"), c("Email"), c("Phone"), money("Day rate"), money("Kit fee"), c("City"), c("State")],
  Clients: [c("PE id"), c("Client"), money("Lifetime paid"), c("Notes")],
  Contacts: [c("PE id"), c("Name"), c("Company"), c("Client"), c("Role"), c("Email"), c("Phone"), c("Stage")],
  Vendors: [c("PE id"), c("Vendor"), c("Category"), c("Contact"), c("Email"), c("Phone"), c("City"), c("State"), c("Website")],
  "Call sheets": [c("PE id"), c("Project"), date("Shoot date"), c("Call time"), c("Wrap time"), c("Location"), c("Status"), date("Last sent")],
  "Bank transactions": [c("PE id"), date("Date"), c("Description"), c("Merchant"), money("Amount"), c("Pending"), c("Category"), c("Matched invoice PE id")],
} as const satisfies Record<string, readonly SheetColumn[]>;

export type WorkbookTabTitle = keyof typeof WORKBOOK_TABS;
export const SUMMARY_TAB = "Summary";
export const SUMMARY_COLUMNS: readonly SheetColumn[] = [c("Measure"), money("Value")];
export const WORKBOOK_TAB_TITLES = [
  ...(Object.keys(WORKBOOK_TABS) as WorkbookTabTitle[]),
  SUMMARY_TAB,
] as const;

export function columnsFor(title: string): readonly SheetColumn[] {
  return title === SUMMARY_TAB
    ? SUMMARY_COLUMNS
    : (WORKBOOK_TABS as Record<string, readonly SheetColumn[]>)[title] ?? [];
}

export function workbookTitle(workspaceName: string): string {
  return `Production Engine: ${workspaceName.trim() || "Workspace"}`;
}

// ─── Cell helpers ────────────────────────────────────────────────────────────

export function dollars(cents: number | null | undefined): number | null {
  return typeof cents === "number" && Number.isFinite(cents) ? Math.round(cents) / 100 : null;
}

export function day(value: Date | null | undefined): string | null {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString().slice(0, 10)
    : null;
}

/** Text a sheet must not read as a formula: a leading = + - @ gets an apostrophe. */
export function text(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value);
  return /^[=+\-@]/.test(trimmed) ? `'${trimmed}` : trimmed;
}

/** Header row, then data rows sorted by PE id (column A) for deterministic rewrites. */
export function buildTabValues(
  columns: readonly SheetColumn[],
  rows: SheetCell[][],
): SheetCell[][] {
  // Plain code-unit order, not localeCompare: the same ids must sort the same
  // way on every server.
  const key = (row: SheetCell[]) => String(row[0] ?? "");
  const sorted = [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return [columns.map((column) => column.header), ...sorted.slice(0, MAX_ROWS_PER_TAB)];
}

/** Budget lines carry a live variance formula per row, written after sorting. */
export function withVarianceFormulas(values: SheetCell[][]): SheetCell[][] {
  return values.map((row, index) => {
    if (index === 0) return row;
    const r = index + 1;
    const next = [...row];
    next[7] = `=IF(G${r}="","",F${r}-G${r})`;
    return next;
  });
}

export function hashValues(values: readonly (readonly SheetCell[])[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

/** Summary: formula totals over the data tabs, so they stay right if a row is edited. */
export function summaryValues(): SheetCell[][] {
  const col = (tab: WorkbookTabTitle, header: string) => {
    const index = (WORKBOOK_TABS[tab] as readonly SheetColumn[]).findIndex((x) => x.header === header);
    const letter = columnLetter(index);
    return `${quoteTitle(tab)}!${letter}2:${letter}`;
  };
  return [
    ["Measure", "Value"],
    ["Projects", `=COUNTA(${col("Projects", "PE id")})`],
    ["Estimates, total value", `=SUM(${col("Estimates", "Total")})`],
    ["Budget lines, planned", `=SUM(${col("Budget lines", "Planned")})`],
    ["Budget lines, actual", `=SUM(${col("Budget lines", "Actual")})`],
    ["Budget lines, variance", "=B4-B5"],
    ["Client invoices, total", `=SUM(${col("Client invoices", "Total")})`],
    ["Client invoices, paid", `=SUMIF(${col("Client invoices", "Status")},"paid",${col("Client invoices", "Total")})`],
    ["Client invoices, outstanding", `=SUMIF(${col("Client invoices", "Status")},"sent",${col("Client invoices", "Total")})+SUMIF(${col("Client invoices", "Status")},"overdue",${col("Client invoices", "Total")})`],
    ["Crew bills, total", `=SUM(${col("Crew bills", "Amount")})`],
    ["Bank transactions, net", `=SUM(${col("Bank transactions", "Amount")})`],
  ];
}

// ─── Reading the workspace ───────────────────────────────────────────────────

/** Every data tab's rows for the current tenant scope (the Prisma extension filters). */
export async function loadWorkbookRows(): Promise<Record<WorkbookTabTitle, SheetCell[][]>> {
  const take = MAX_ROWS_PER_TAB;
  const [projects, estimates, budgetLines, ledger, invoices, crewBills, crew, clients, contacts, vendors, callSheets, bank] =
    await Promise.all([
      prisma.project.findMany({
        where: { deletedAt: null },
        orderBy: { id: "asc" },
        take,
        select: { id: true, name: true, clientName: true, status: true, phase: true, startDate: true, endDate: true, budgetLowCents: true, budgetHighCents: true, poNumber: true, updatedAt: true, client: { select: { name: true } } },
      }),
      prisma.estimate.findMany({
        orderBy: { id: "asc" },
        take,
        select: { id: true, estimateNumber: true, title: true, status: true, totalCents: true, currency: true, validUntil: true, projectId: true, createdAt: true, client: { select: { name: true } } },
      }),
      prisma.budgetLineItem.findMany({
        where: { budget: { project: { deletedAt: null } } },
        orderBy: { id: "asc" },
        take,
        select: { id: true, category: true, description: true, unitRateCents: true, quantity: true, days: true, overtimeRateCents: true, overtimeHours: true, markupBps: true, actualCents: true, budget: { select: { project: { select: { id: true, name: true } } } } },
      }),
      prisma.actualizationEntry.findMany({
        where: { budgetLineItemId: { not: null } },
        select: { budgetLineItemId: true, actualCents: true },
      }),
      prisma.clientInvoice.findMany({
        orderBy: { id: "asc" },
        take,
        select: { id: true, number: true, status: true, subtotalCents: true, taxCents: true, totalCents: true, issuedAt: true, dueAt: true, paidAt: true, project: { select: { name: true } } },
      }),
      prisma.crewInvoice.findMany({
        orderBy: { id: "asc" },
        take,
        select: { id: true, status: true, paidAt: true, createdAt: true, crewMember: { select: { name: true, role: true } }, document: { select: { formData: true, project: { select: { name: true } } } } },
      }),
      prisma.crewMember.findMany({
        where: { deletedAt: null },
        orderBy: { id: "asc" },
        take,
        select: { id: true, name: true, role: true, email: true, phone: true, dayRateCents: true, kitFeeCents: true, city: true, state: true },
      }),
      prisma.client.findMany({
        orderBy: { id: "asc" },
        take,
        select: { id: true, name: true, lifetimePaidCents: true, notes: true },
      }),
      prisma.contact.findMany({
        where: { deletedAt: null },
        orderBy: { id: "asc" },
        take,
        select: { id: true, name: true, company: true, role: true, email: true, phone: true, stage: true, client: { select: { name: true } } },
      }),
      prisma.vendor.findMany({
        where: { origin: "TENANT" },
        orderBy: { id: "asc" },
        take,
        select: { id: true, name: true, category: true, contactName: true, email: true, phone: true, city: true, state: true, website: true },
      }),
      prisma.callSheet.findMany({
        orderBy: { id: "asc" },
        take,
        select: { id: true, shootDate: true, callTime: true, wrapTime: true, locationName: true, status: true, lastSentAt: true, project: { select: { name: true } } },
      }),
      prisma.plaidTransaction.findMany({
        where: { removedAt: null },
        orderBy: { id: "asc" },
        take,
        select: { id: true, date: true, name: true, merchantName: true, amount: true, pending: true, category: true, matchedClientInvoiceId: true },
      }),
    ]);

  const ledgerByLine = new Map<string, number[]>();
  for (const entry of ledger) {
    if (!entry.budgetLineItemId) continue;
    const list = ledgerByLine.get(entry.budgetLineItemId) ?? [];
    list.push(entry.actualCents);
    ledgerByLine.set(entry.budgetLineItemId, list);
  }

  return {
    Projects: projects.map((p) => [p.id, text(p.name), text(p.client?.name ?? p.clientName), p.status, p.phase ?? null, day(p.startDate), day(p.endDate), dollars(p.budgetLowCents), dollars(p.budgetHighCents), text(p.poNumber), day(p.updatedAt)]),
    Estimates: estimates.map((e) => [e.id, text(e.estimateNumber), text(e.title), text(e.client?.name), e.status, dollars(e.totalCents), e.currency, day(e.validUntil), e.projectId, day(e.createdAt)]),
    "Budget lines": budgetLines.map((line) => {
      const planned = lineGrandTotalCents(line);
      const actual = lineActualCents(line.actualCents, ledgerByLine.get(line.id) ?? []);
      return [line.id, line.budget.project.id, text(line.budget.project.name), line.category, text(line.description), dollars(planned), dollars(actual), null];
    }),
    "Client invoices": invoices.map((i) => [i.id, text(i.number), text(i.project?.name), i.status, dollars(i.subtotalCents), dollars(i.taxCents), dollars(i.totalCents), day(i.issuedAt), day(i.dueAt), day(i.paidAt)]),
    "Crew bills": crewBills.map((b) => [
      b.id,
      text(b.crewMember.name),
      text(b.crewMember.role),
      text(b.document.project?.name),
      b.status,
      dollars(crewInvoiceAmountCents((b.document.formData ?? {}) as Record<string, unknown>)),
      day(b.paidAt),
      day(b.createdAt),
    ]),
    Crew: crew.map((m) => [m.id, text(m.name), text(m.role), text(m.email), text(m.phone), dollars(m.dayRateCents), dollars(m.kitFeeCents), text(m.city), text(m.state)]),
    Clients: clients.map((cl) => [cl.id, text(cl.name), dollars(cl.lifetimePaidCents), text(cl.notes)]),
    Contacts: contacts.map((ct) => [ct.id, text(ct.name), text(ct.company), text(ct.client?.name), text(ct.role), text(ct.email), text(ct.phone), ct.stage]),
    Vendors: vendors.map((v) => [v.id, text(v.name), text(v.category), text(v.contactName), text(v.email), text(v.phone), text(v.city), text(v.state), text(v.website)]),
    "Call sheets": callSheets.map((s) => [s.id, text(s.project.name), day(s.shootDate), text(s.callTime), text(s.wrapTime), text(s.locationName), s.status, day(s.lastSentAt)]),
    "Bank transactions": bank.map((t) => [t.id, day(t.date), text(t.name), text(t.merchantName), Number(t.amount), t.pending ? "Yes" : "No", text(t.category), t.matchedClientInvoiceId]),
  };
}

/** Every tab's final values, Summary included. Pure over the loaded rows. */
export function buildWorkbookValues(
  rows: Record<WorkbookTabTitle, SheetCell[][]>,
): Record<string, SheetCell[][]> {
  const out: Record<string, SheetCell[][]> = {};
  for (const title of Object.keys(WORKBOOK_TABS) as WorkbookTabTitle[]) {
    const values = buildTabValues(WORKBOOK_TABS[title], rows[title] ?? []);
    out[title] = title === "Budget lines" ? withVarianceFormulas(values) : values;
  }
  out[SUMMARY_TAB] = summaryValues();
  return out;
}

// ─── Status, create, sync, disconnect ────────────────────────────────────────

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export interface WorkbookStatus {
  spreadsheetId: string;
  spreadsheetUrl: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  tabRowCounts: Record<string, number>;
}

export async function workbookStatus(): Promise<WorkbookStatus | null> {
  const row = await prisma.googleSheetsWorkbook.findFirst();
  if (!row) return null;
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(jsonRecord(row.tabRowCounts))) {
    if (typeof value === "number") counts[key] = value;
  }
  return {
    spreadsheetId: row.spreadsheetId,
    spreadsheetUrl: row.spreadsheetUrl,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    lastError: row.lastError,
    tabRowCounts: counts,
  };
}

/** The Sheets token, or a 409 the card can show as-is. */
export async function sheetsAccessToken(): Promise<string> {
  assertGoogleSheetsConfigured();
  try {
    return await requireIntegrationAccessToken("google_sheets");
  } catch {
    throw new GoogleSheetsError(GOOGLE_SHEETS_NOT_CONNECTED, 409);
  }
}

export interface SyncResult {
  written: string[];
  unchanged: string[];
  tabRowCounts: Record<string, number>;
}

/**
 * Bring the workbook up to date. `force` rewrites every tab (first sync, or a
 * tab a person deleted). Records the outcome on the row either way; a failure
 * keeps the old hashes, so the next run retries the same tabs.
 */
export async function syncWorkbook(options: { force?: boolean } = {}): Promise<SyncResult> {
  const row = await prisma.googleSheetsWorkbook.findFirst();
  if (!row) throw new GoogleSheetsError("Create the workbook first.", 404);
  await prisma.googleSheetsWorkbook.update({
    where: { id: row.id },
    data: { lastSyncStartedAt: new Date() },
  });
  try {
    const accessToken = await sheetsAccessToken();
    const values = buildWorkbookValues(await loadWorkbookRows());
    const sheet = await getSpreadsheet(accessToken, row.spreadsheetId);
    const byTitle = new Map<string, SheetTab>(sheet.tabs.map((tab) => [tab.title, tab]));
    const missing = WORKBOOK_TAB_TITLES.filter((title) => !byTitle.has(title));
    for (const tab of await addTabs(accessToken, row.spreadsheetId, missing)) {
      byTitle.set(tab.title, tab);
    }

    const previous = jsonRecord(row.tabHashes);
    const hashes: Record<string, string> = {};
    const counts: Record<string, number> = {};
    const written: string[] = [];
    const unchanged: string[] = [];
    const formats: unknown[] = [];
    for (const title of WORKBOOK_TAB_TITLES) {
      const tabValues = values[title];
      const hash = hashValues(tabValues);
      hashes[title] = hash;
      counts[title] = tabValues.length - 1;
      const fresh = missing.includes(title);
      if (!options.force && !fresh && previous[title] === hash) {
        unchanged.push(title);
        continue;
      }
      await writeTab(accessToken, row.spreadsheetId, title, tabValues);
      const tab = byTitle.get(title);
      if (tab) formats.push(...formatRequests(tab.sheetId, columnsFor(title)));
      written.push(title);
    }
    await batchUpdate(accessToken, row.spreadsheetId, formats);

    await prisma.googleSheetsWorkbook.update({
      where: { id: row.id },
      data: {
        tabHashes: hashes as Prisma.InputJsonValue,
        tabRowCounts: counts as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
        lastError: null,
      },
    });
    return { written, unchanged, tabRowCounts: counts };
  } catch (error) {
    const message =
      error instanceof GoogleSheetsError
        ? error.message
        : "The workbook could not be updated. Production Engine will try again.";
    await prisma.googleSheetsWorkbook.update({
      where: { id: row.id },
      data: { lastError: message.slice(0, 500) },
    });
    throw error;
  }
}

/**
 * One click: a new spreadsheet in the connected account's Drive, filled.
 * A workspace that already has one gets it back rather than a second copy.
 */
export async function createWorkbook(options: { userId?: string | null } = {}): Promise<WorkbookStatus> {
  const existing = await workbookStatus();
  if (existing) return existing;
  const { tenantId } = requireTenant();
  const accessToken = await sheetsAccessToken();
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId }, select: { name: true } });
  const created = await createSpreadsheet(
    accessToken,
    workbookTitle(tenant?.name ?? "Workspace"),
    WORKBOOK_TAB_TITLES,
  );
  await prisma.googleSheetsWorkbook.create({
    data: {
      tenantId,
      spreadsheetId: created.spreadsheetId,
      spreadsheetUrl: created.url,
      createdByUserId: options.userId ?? null,
    },
  });
  try {
    await syncWorkbook({ force: true });
  } catch {
    // The row records the error; the card shows it with the link, so the
    // admin still has the spreadsheet and Sync now will retry.
  }
  return (await workbookStatus()) as WorkbookStatus;
}

/**
 * Stop syncing. Removes the stored spreadsheet id and nothing else: the
 * spreadsheet stays in the admin's Drive, untouched, and no Google call is
 * made.
 */
export async function disconnectWorkbook(): Promise<number> {
  const result = await prisma.googleSheetsWorkbook.deleteMany({});
  return result.count;
}
