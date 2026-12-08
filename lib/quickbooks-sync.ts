import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { crewBillPaidEvent, enqueueWebhookEvent } from "@/lib/webhooks";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { crewInvoiceAmountCents } from "@/lib/crew-invoice-amount";
import { coerceLineItemRows, type LineItemEntry } from "@/lib/document-types";
import {
  ClientInvoicePaymentError,
  recordClientInvoicePayment,
  summarizeInvoicePayments,
} from "@/lib/client-invoice-payment";
import { getQuickBooksClient, qbRequest } from "@/lib/quickbooks";
import { getOrCreateClassForProject, getOrCreateGenericProductionServiceItem } from "@/lib/quickbooks-items";
import {
  isQuickBooksCrewPaymentMethod,
  quickBooksCrewPaymentMethodLabel,
} from "@/lib/quickbooks-payment-methods";
import { validateClientInvoicePayload, validateCrewBillPayload } from "@/lib/quickbooks-validation";
import { requireTenant } from "@/lib/tenant-context";
import { recordPaidRate, vendorRateCategory } from "@/lib/preferred-rate";
import {
  refreshVendorInvoiceActualizationSummary,
  syncVendorInvoiceActualization,
} from "@/lib/vendor-invoice-actualization";
import { EXAMPLE_NOT_SYNCED, isExampleRecordId } from "@/lib/example-project";

/**
 * Every workspace is given example jobs with crew, vendors and paid invoices.
 * They are fictional, so no push to a real QuickBooks company file may carry
 * one, whatever triggered it: an admin sync by id, a signed crew invoice, or a
 * vendor invoice page action. Checked on the id, the same rule the money
 * exclusion and removal use (lib/example-project.ts).
 */

// ── Constants ──

export const SYNCING_FLAG = "__syncing__";
const STALE_SYNC_MS = 5 * 60 * 1000; // 5 minutes, if __syncing__ is older than this, it's stuck

// ── Helpers ──

async function qbPost(path: string, body: object): Promise<Response> {
  return qbRequest(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function qbGet(path: string): Promise<Response> {
  return qbRequest(path);
}

function qbErrorMessage(data: unknown, fallback: string): string {
  if (
    data &&
    typeof data === "object" &&
    "Fault" in data &&
    typeof data.Fault === "object" &&
    data.Fault &&
    "Error" in data.Fault &&
    Array.isArray(data.Fault.Error)
  ) {
    const first = data.Fault.Error[0];
    if (first && typeof first === "object" && "Detail" in first && typeof first.Detail === "string") {
      return first.Detail;
    }
    if (first && typeof first === "object" && "Message" in first && typeof first.Message === "string") {
      return first.Message;
    }
  }
  return fallback;
}

async function logSync(data: {
  entityType: string;
  entityId: string;
  action: string;
  success: boolean;
  qbId?: string;
  error?: string;
  /** "write" (default, push to QuickBooks) or "read" (pull from QuickBooks). */
  syncType?: "write" | "read";
}) {
  await prisma.qBSyncLog.create({
    data: {
      tenantId: requireTenant().tenantId,
      ...data,
      error: data.error?.slice(0, 1000),
      syncType: data.syncType ?? "write",
    },
  });
}

// ── Expense Account Resolution ──

// The donor keeps one cached id per process. Production Engine serves many
// workspaces from one process, and each has its own chart of accounts, so
// the cache is keyed by tenant. Without that, the first workspace to sync a
// bill would decide the expense account for every workspace after it.
const cachedExpenseAccountIds = new Map<string, string>();

async function getExpenseAccountId(): Promise<string | null> {
  const tenantId = requireTenant().tenantId;
  const cached = cachedExpenseAccountIds.get(tenantId);
  if (cached) return cached;

  try {
    const queries = [
      "SELECT Id, Name, AccountType, AccountSubType FROM Account WHERE AccountType = 'Expense' MAXRESULTS 25",
      "SELECT Id, Name, AccountType, AccountSubType FROM Account WHERE AccountType = 'Cost of Goods Sold' MAXRESULTS 25",
    ];

    for (const rawQuery of queries) {
      const res = await qbGet(`/query?query=${encodeURIComponent(rawQuery)}`);
      if (!res.ok) continue;
      const data = await res.json();
      const accounts = data?.QueryResponse?.Account;
      if (!accounts || accounts.length === 0) continue;

      const preferred = accounts.find((account: { Name?: string; AccountSubType?: string }) => {
        const name = (account.Name || "").toLowerCase();
        const subtype = (account.AccountSubType || "").toLowerCase();
        return (
          name.includes("crew") ||
          name.includes("labor") ||
          name.includes("payroll") ||
          name.includes("contract") ||
          subtype.includes("payroll") ||
          subtype.includes("labor")
        );
      });

      const id = String((preferred || accounts[0]).Id);
      cachedExpenseAccountIds.set(tenantId, id);
      return id;
    }
  } catch {
    return null;
  }

  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function paymentDetailsSummary(method: string | null, details: unknown): string {
  const record = asRecord(details);
  const parts: string[] = [];
  const label = quickBooksCrewPaymentMethodLabel(method);
  if (label) parts.push(`Payment method: ${label}`);

  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const label = key
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (char) => char.toUpperCase());
    parts.push(`${label}: ${raw.trim()}`);
  }

  return parts.join("\n");
}

function quickBooksDate(date: Date | null | undefined): string {
  return (date || new Date()).toISOString().split("T")[0];
}

// ── Crew Vendor + Bill Sync ──

function normalizeQboPhone(raw: string | null | undefined): string | undefined {
  // QB FreeFormNumber tops out at 21 chars and rejects multi-line input.
  // CrewMember.phone can carry import garbage like "+12144979421\nMobile: +12144979421".
  if (!raw) return undefined;
  const firstLine = raw.split(/\r?\n/)[0]?.trim() ?? "";
  const stripped = firstLine.replace(/^(mobile|home|work|fax|tel|cell|main)\s*:\s*/i, "").trim();
  if (!stripped) return undefined;
  return stripped.slice(0, 21);
}

function buildCrewVendorPayload(crew: {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
}): Record<string, unknown> {
  const trimmed = crew.name.trim();
  const firstSpace = trimmed.indexOf(" ");
  const givenName = firstSpace > 0 ? trimmed.slice(0, firstSpace) : trimmed;
  const familyName = firstSpace > 0 ? trimmed.slice(firstSpace + 1).trim() : undefined;

  const payload: Record<string, unknown> = {
    DisplayName: trimmed,
    GivenName: givenName,
  };
  if (familyName) payload.FamilyName = familyName;
  if (crew.email) payload.PrimaryEmailAddr = { Address: crew.email };
  const phone = normalizeQboPhone(crew.phone);
  if (phone) payload.PrimaryPhone = { FreeFormNumber: phone };

  if (crew.city || crew.state) {
    const billAddr: Record<string, unknown> = {};
    if (crew.city) billAddr.City = crew.city;
    if (crew.state) billAddr.CountrySubDivisionCode = crew.state;
    payload.BillAddr = billAddr;
  }

  return payload;
}

function escapeQboString(s: string): string {
  return s.replace(/'/g, "''");
}

interface QboVendorRow {
  Id: string;
  DisplayName?: string;
  PrimaryEmailAddr?: { Address?: string };
}

async function queryQboVendors(whereClause: string): Promise<QboVendorRow[]> {
  const sql = `SELECT Id, DisplayName, PrimaryEmailAddr FROM Vendor WHERE ${whereClause}`;
  const res = await qbGet(`/query?query=${encodeURIComponent(sql)}&minorversion=75`);
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  const rows = data?.QueryResponse?.Vendor;
  return Array.isArray(rows)
    ? rows.filter((r: unknown): r is QboVendorRow => !!r && typeof (r as { Id?: unknown }).Id === "string")
    : [];
}

async function findVendorsByEmail(email: string): Promise<QboVendorRow[]> {
  // PrimaryEmailAddr is a complex type in QB's data model and not directly
  // queryable (returns 4001 "property is not queryable"). The supported
  // pattern is to walk the Vendor list in pages and filter client-side.
  // Capped at ~5000 rows to keep cost bounded; if a workspace ever crosses
  // that we'll need a smarter index.
  const target = email.toLowerCase();
  const PAGE = 1000;
  const MAX_PAGES = 5;
  const matches: QboVendorRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const start = page * PAGE + 1;
    const rows = await queryQboVendors(`Active = true STARTPOSITION ${start} MAXRESULTS ${PAGE}`);
    for (const row of rows) {
      if (row.PrimaryEmailAddr?.Address?.toLowerCase() === target) {
        matches.push(row);
      }
    }
    if (rows.length < PAGE) break;
  }
  return matches;
}

async function findVendorsByDisplayName(name: string): Promise<QboVendorRow[]> {
  return queryQboVendors(`DisplayName = '${escapeQboString(name)}'`);
}

async function findExistingQboVendorByName(name: string): Promise<{
  matchCount: number;
  qbVendorId: string | null;
}> {
  const rows = await findVendorsByDisplayName(name);
  if (rows.length === 1) {
    return { matchCount: 1, qbVendorId: rows[0].Id };
  }
  return { matchCount: rows.length, qbVendorId: null };
}

export async function syncCrewVendorToQB(crewMemberId: string): Promise<{
  success: boolean;
  qbVendorId?: string;
  error?: string;
}> {
  if (isExampleRecordId(crewMemberId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const crew = await prisma.crewMember.findFirst({ where: { id: crewMemberId } });
  if (!crew) return { success: false, error: "Crew member not found" };
  if (crew.qbVendorId && crew.qbVendorId !== SYNCING_FLAG) {
    return { success: true, qbVendorId: crew.qbVendorId };
  }

  if (crew.qbVendorId === SYNCING_FLAG) {
    const age = Date.now() - new Date(crew.updatedAt).getTime();
    if (age > STALE_SYNC_MS) {
      await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
      await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "stale_reset", success: true, error: `Cleared stale sync flag after ${Math.round(age / 1000)}s` });
    } else {
      return { success: false, error: "Crew vendor sync in progress" };
    }
  }

  const claimed = await prisma.crewMember.updateMany({
    where: { id: crewMemberId, qbVendorId: null },
    data: { qbVendorId: SYNCING_FLAG },
  });
  if (claimed.count === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    const updated = await prisma.crewMember.findFirst({ where: { id: crewMemberId }, select: { qbVendorId: true } });
    if (updated?.qbVendorId && updated.qbVendorId !== SYNCING_FLAG) {
      return { success: true, qbVendorId: updated.qbVendorId };
    }
    return { success: false, error: "Crew vendor sync already in progress" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
    return { success: false, error: "QuickBooks not connected" };
  }

  // Email-first reconciliation: a vendor may already exist in QB from a
  // prior Bill Pay onboarding or a manual entry. Linking is always safer
  // than creating a parallel record; ACH credentials and tax forms are
  // attached to that existing identity.
  if (crew.email) {
    const emailMatches = await findVendorsByEmail(crew.email).catch(() => [] as QboVendorRow[]);
    if (emailMatches.length === 1) {
      const linkedId = emailMatches[0].Id;
      await prisma.crewMember.update({
        where: { id: crewMemberId },
        data: { qbVendorId: linkedId },
      });
      await logSync({
        entityType: "crew_vendor",
        entityId: crewMemberId,
        action: "link_existing",
        success: true,
        qbId: linkedId,
        syncType: "read",
      });
      return { success: true, qbVendorId: linkedId };
    }
    if (emailMatches.length > 1) {
      const ids = emailMatches.map((m) => m.Id).join(", ");
      const msg = `Ambiguous vendor: ${emailMatches.length} QB vendors share email ${crew.email} (ids: ${ids}). Resolve in QuickBooks before retrying.`;
      await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
      await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "create", success: false, error: msg });
      return { success: false, error: msg };
    }
  }

  const vendorData = buildCrewVendorPayload(crew);

  try {
    let res = await qbPost("/vendor", vendorData);
    let firstErrData: unknown = {};

    if (!res.ok) {
      firstErrData = await res.json().catch(() => ({}));
      const errCode = (firstErrData as { Fault?: { Error?: Array<{ code?: string }> } })?.Fault?.Error?.[0]?.code;

      if (errCode === "6240") {
        // QB's "name already in use" is shared across Vendor, Customer,
        // and Employee. Search the Vendor list first: a hit means we
        // should link, not create a suffixed duplicate. Zero hits means
        // the collision is on a Customer or Employee record, where a
        // disambiguated Vendor entry is the only path forward.
        const nameMatches = await findVendorsByDisplayName(crew.name).catch(() => [] as QboVendorRow[]);
        if (nameMatches.length === 1) {
          const linkedId = nameMatches[0].Id;
          await prisma.crewMember.update({
            where: { id: crewMemberId },
            data: { qbVendorId: linkedId },
          });
          await logSync({
            entityType: "crew_vendor",
            entityId: crewMemberId,
            action: "link_existing",
            success: true,
            qbId: linkedId,
            syncType: "read",
          });
          return { success: true, qbVendorId: linkedId };
        }
        if (nameMatches.length > 1) {
          const ids = nameMatches.map((m) => m.Id).join(", ");
          const msg = `Ambiguous vendor: ${nameMatches.length} QB vendors share name "${crew.name}" (ids: ${ids}). Resolve in QuickBooks before retrying.`;
          await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
          await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "create", success: false, error: msg });
          return { success: false, error: msg };
        }
        vendorData.DisplayName = `${crew.name} (${crew.email || crew.id.slice(-6)})`;
        res = await qbPost("/vendor", vendorData);
      }

      if (!res.ok) {
        const retryErrData = await res.json().catch(() => firstErrData);
        const msg = qbErrorMessage(retryErrData, "Failed to create QB vendor");
        await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
        await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "create", success: false, error: msg });
        return { success: false, error: msg };
      }
    }

    const result = await res.json();
    const qbVendorId = String(result.Vendor.Id);

    await prisma.crewMember.update({
      where: { id: crewMemberId },
      data: { qbVendorId },
    });

    await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "create", success: true, qbId: qbVendorId });
    return { success: true, qbVendorId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await prisma.crewMember.update({ where: { id: crewMemberId }, data: { qbVendorId: null } });
    await logSync({ entityType: "crew_vendor", entityId: crewMemberId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }
}

export function centsToQuickBooks(cents: number): number { if (!Number.isSafeInteger(cents)) throw new Error("QuickBooks money boundary requires integer cents"); return cents / 100; }
export function quickBooksToCents(amount: number): number { if (!Number.isFinite(amount)) throw new Error("Invalid QuickBooks amount"); return Math.round(amount * 100); }

function splitCrewName(name: string): { givenName?: string; familyName?: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { givenName: parts[0] };
  return {
    givenName: parts.slice(0, -1).join(" "),
    familyName: parts.at(-1),
  };
}

/** Push current crew-profile fields onto an already-linked QuickBooks vendor. */
export async function pushCrewVendorProfile(crewMemberId: string): Promise<{
  success: boolean;
  qbVendorId?: string;
  fieldsPushed?: string[];
  error?: string;
}> {
  if (isExampleRecordId(crewMemberId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const tenantId = requireTenant().tenantId;
  const crew = await prisma.crewMember.findFirst({
    where: { id: crewMemberId, tenantId, deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      city: true,
      state: true,
      qbVendorId: true,
    },
  });
  if (!crew) return { success: false, error: "Crew member not found" };
  if (!crew.qbVendorId) {
    return { success: false, error: "No linked QuickBooks vendor for this crew member" };
  }

  const writeLog = async (success: boolean, error?: string) => {
    await prisma.qBSyncLog.create({
      data: {
        tenantId,
        entityType: "crew_vendor",
        entityId: crew.id,
        action: "profile_push",
        success,
        qbId: success ? crew.qbVendorId : undefined,
        error: error?.slice(0, 1000),
      },
    });
  };

  try {
    const read = await qbRequest(`/vendor/${encodeURIComponent(crew.qbVendorId)}?minorversion=75`);
    const current = await read.json().catch(() => ({}));
    if (!read.ok || typeof current?.Vendor?.SyncToken !== "string") {
      throw new Error("QuickBooks vendor profile could not be read");
    }

    const { givenName, familyName } = splitCrewName(crew.name);
    const profile: Record<string, unknown> = {};
    if (givenName) profile.GivenName = givenName;
    if (familyName) profile.FamilyName = familyName;
    if (crew.email) profile.PrimaryEmailAddr = { Address: crew.email };
    if (crew.phone) profile.PrimaryPhone = { FreeFormNumber: crew.phone };
    if (crew.city || crew.state) {
      profile.BillAddr = {
        ...(crew.city ? { City: crew.city } : {}),
        ...(crew.state ? { CountrySubDivisionCode: crew.state } : {}),
      };
    }

    const fieldsPushed = Object.keys(profile);
    const update = await qbRequest("/vendor?minorversion=75", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        Id: crew.qbVendorId,
        SyncToken: current.Vendor.SyncToken,
        sparse: true,
        ...profile,
      }),
    });
    if (!update.ok) throw new Error("QuickBooks vendor profile could not be updated");
    await writeLog(true);
    return { success: true, qbVendorId: crew.qbVendorId, fieldsPushed };
  } catch (error) {
    const message = error instanceof Error ? error.message : "QuickBooks vendor profile update failed";
    await writeLog(false, message);
    return { success: false, error: message };
  }
}

export async function syncCrewInvoiceToQB(crewInvoiceId: string): Promise<{
  success: boolean;
  qbBillId?: string;
  qbVendorId?: string;
  error?: string;
}> {
  if (isExampleRecordId(crewInvoiceId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const invoice = await prisma.crewInvoice.findFirst({
    where: { id: crewInvoiceId },
    include: {
      crewMember: true,
      document: {
        include: {
          project: { select: { name: true } },
          template: { select: { name: true } },
        },
      },
    },
  });

  if (!invoice) return { success: false, error: "Crew invoice not found" };
  if (invoice.qbBillId && invoice.qbBillId !== SYNCING_FLAG) {
    return { success: true, qbBillId: invoice.qbBillId, qbVendorId: invoice.crewMember.qbVendorId || undefined };
  }

  if (invoice.qbBillId === SYNCING_FLAG) {
    const age = Date.now() - new Date(invoice.updatedAt).getTime();
    if (age > STALE_SYNC_MS) {
      await prisma.crewInvoice.update({
        where: { id: crewInvoiceId },
        data: { qbBillId: null, qbBillSyncStatus: null, qbSyncError: null },
      });
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "stale_reset", success: true, error: `Cleared stale sync flag after ${Math.round(age / 1000)}s` });
    } else {
      return { success: false, error: "Crew bill sync in progress" };
    }
  }

  const claimed = await prisma.crewInvoice.updateMany({
    where: { id: crewInvoiceId, qbBillId: null },
    data: { qbBillId: SYNCING_FLAG, qbBillSyncStatus: "syncing", qbSyncError: null },
  });
  if (claimed.count === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    const updated = await prisma.crewInvoice.findFirst({ where: { id: crewInvoiceId }, select: { qbBillId: true } });
    if (updated?.qbBillId && updated.qbBillId !== SYNCING_FLAG) {
      return { success: true, qbBillId: updated.qbBillId };
    }
    return { success: false, error: "Crew bill sync already in progress" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    const msg = "QuickBooks not connected";
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "not_connected", qbSyncError: msg },
    });
    return { success: false, error: msg };
  }

  const vendorResult = await syncCrewVendorToQB(invoice.crewMemberId);
  if (!vendorResult.success || !vendorResult.qbVendorId) {
    const msg = `Crew vendor sync failed: ${vendorResult.error}`;
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  const expenseAccountId = await getExpenseAccountId();
  if (!expenseAccountId) {
    const msg = "No expense account found in QuickBooks. Check your chart of accounts.";
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  const formData = asRecord(invoice.document.formData);
  if (invoice.paymentMethod && !isQuickBooksCrewPaymentMethod(invoice.paymentMethod)) {
    const msg = `Payment method ${invoice.paymentMethod} is not enabled in the configured QuickBooks payment methods.`;
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  // Integer cents cross the QuickBooks decimal boundary exactly once here.
  const amountCents = crewInvoiceAmountCents(formData);
  if (amountCents <= 0) {
    const msg = "Crew invoice amount is missing.";
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  const projectTitle = invoice.document.project?.name || "Project";
  const role = typeof formData.role === "string" && formData.role.trim()
    ? formData.role.trim()
    : invoice.crewMember.role;
  const description = `${projectTitle} - ${role || invoice.document.template.name}`;
  const paymentNote = paymentDetailsSummary(invoice.paymentMethod, invoice.paymentDetails);
  const privateNote = [
    `Crew invoice ${invoice.id}`,
    `Document ${invoice.documentId}`,
    paymentNote,
  ].filter(Boolean).join("\n\n");

  const billPayload = {
    DocNumber: `CI-${invoice.id.slice(-8).toUpperCase()}`,
    VendorRef: { value: vendorResult.qbVendorId },
    TxnDate: quickBooksDate(invoice.document.completedAt || invoice.createdAt),
    DueDate: quickBooksDate(new Date()),
    PrivateNote: privateNote,
    Line: [
      {
        DetailType: "AccountBasedExpenseLineDetail",
        Amount: centsToQuickBooks(amountCents),
        Description: description,
        AccountBasedExpenseLineDetail: {
          AccountRef: { value: expenseAccountId },
        },
      },
    ],
  };

  const billValidation = validateCrewBillPayload(billPayload);
  if (!billValidation.ok) {
    const msg = `Bill payload failed pre-send validation: ${billValidation.errors.join("; ")}`;
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  try {
    const res = await qbPost("/bill", billPayload);

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to create QB bill");
      await prisma.crewInvoice.update({
        where: { id: crewInvoiceId },
        data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
      });
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
      return { success: false, error: msg };
    }

    const result = await res.json();
    const qbBillId = String(result.Bill.Id);

    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: {
        qbBillId,
        qbBillSyncStatus: "synced",
        qbLastSyncedAt: new Date(),
        qbSyncError: null,
      },
    });

    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: true, qbId: qbBillId });
    return { success: true, qbBillId, qbVendorId: vendorResult.qbVendorId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await prisma.crewInvoice.update({
      where: { id: crewInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }
}

/**
 * Delete a crew Bill in QuickBooks Online. QBO Bills support a hard delete via
 * POST /bill?operation=delete with { Id, SyncToken }; there is no "void" verb on
 * the Bill entity (void applies to Invoice and Payment). Used when a crew
 * invoice document is cancelled so the bill does not linger as a live payable.
 *
 * Idempotent: a bill that is already gone (404 on the read, or a not-found /
 * stale-object fault on the delete) counts as success. The syncing sentinel is
 * treated as "nothing to delete" since no real bill exists yet. The current
 * SyncToken is read first because QBO requires it for the delete.
 */
export async function voidCrewBillInQB(
  qbBillId: string,
  crewInvoiceId: string,
): Promise<{ success: boolean; error?: string }> {
  if (!qbBillId || qbBillId === SYNCING_FLAG) {
    return { success: true };
  }
  try {
    const getRes = await qbGet(`/bill/${qbBillId}?minorversion=75`);
    if (getRes.status === 404) {
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: true, qbId: qbBillId });
      return { success: true };
    }
    if (!getRes.ok) {
      const errData = await getRes.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to read QB bill for delete");
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    const getData = await getRes.json();
    const syncToken: string | undefined = getData?.Bill?.SyncToken;
    const id: string = getData?.Bill?.Id ?? qbBillId;
    if (syncToken == null) {
      const msg = "QB bill is missing a SyncToken";
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    const delRes = await qbPost("/bill?operation=delete&minorversion=75", { Id: id, SyncToken: syncToken });
    if (!delRes.ok) {
      const errData = await delRes.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to delete QB bill");
      // A stale-object or already-deleted fault means the bill is effectively gone.
      if (/not.?found|stale|deleted|does not exist/i.test(msg)) {
        await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: true, qbId: qbBillId });
        return { success: true };
      }
      await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: true, qbId: qbBillId });
    return { success: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error deleting QB bill";
    await logSync({ entityType: "crew_bill", entityId: crewInvoiceId, action: "delete", success: false, error: msg }).catch(() => {});
    return { success: false, error: msg };
  }
}

// ── Crew Bill Payment Status (read side) ──
//
// The write side (syncCrewInvoiceToQB) pushes a Bill to QBO when a crew
// invoice is submitted. The read side updates CrewInvoice.paidAt + status=PAID
// when the corresponding Bill in QBO reaches Balance=0 (paid manually in QBO
// or via a QBO check workflow).
//
// Without this, the workspace never learns that crew got paid in QBO, and the
// payroll tile keeps showing a stale "RETURNED" status for paid bills.

interface CrewBillRefreshResult {
  success: boolean;
  paid: boolean;
  changed: boolean;
  error?: string;
}

export async function refreshCrewBillPaymentStatus(
  crewInvoiceId: string,
): Promise<CrewBillRefreshResult> {
  const invoice = await prisma.crewInvoice.findFirst({
    where: { id: crewInvoiceId },
    select: {
      id: true,
      qbBillId: true,
      paidAt: true,
      status: true,
      crewMemberId: true,
      documentId: true,
      crewMember: { select: { name: true } },
      document: { select: { projectId: true, formData: true } },
    },
  });
  if (!invoice) {
    return { success: false, paid: false, changed: false, error: "Crew invoice not found" };
  }
  if (!invoice.qbBillId || invoice.qbBillId === SYNCING_FLAG) {
    return { success: false, paid: false, changed: false, error: "No QB bill linked" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    return { success: false, paid: false, changed: false, error: "QuickBooks not connected" };
  }

  try {
    const res = await qbGet(`/bill/${invoice.qbBillId}`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, `Failed to fetch bill ${invoice.qbBillId}`);

      // The bill was deleted (or made inactive) inside QBO. QBO returns fault
      // code 610 / "Object Not Found". Reconcile to QBO reality: flag the
      // linkage so refreshAll stops re-polling a bill that no longer exists
      // (otherwise this fails on every cron tick, forever). We KEEP qbBillId
      // for the audit trail and so the write side does not auto-recreate the
      // bill the user deliberately deleted. A human decides whether to re-push
      // or cancel the crew invoice.
      const faultCode = (errData as { Fault?: { Error?: Array<{ code?: string }> } })
        ?.Fault?.Error?.[0]?.code;
      const deletedInQbo = faultCode === "610" || /object not found/i.test(msg);
      if (deletedInQbo) {
        await prisma.crewInvoice.update({
          where: { id: crewInvoiceId },
          data: {
            qbBillSyncStatus: "deleted_in_qb",
            qbSyncError: msg,
            qbLastSyncedAt: new Date(),
          },
        });
        await logSync({
          entityType: "crew_bill",
          entityId: crewInvoiceId,
          action: "deleted_in_qb",
          success: true,
          qbId: invoice.qbBillId,
          error: msg,
          syncType: "read",
        });
        return { success: true, paid: false, changed: true };
      }

      await logSync({
        entityType: "crew_bill",
        entityId: crewInvoiceId,
        action: "payment_check",
        success: false,
        error: msg,
        syncType: "read",
      });
      return { success: false, paid: false, changed: false, error: msg };
    }

    const data = await res.json();
    const bill = data?.Bill ?? {};
    const balance = typeof bill.Balance === "number" ? bill.Balance : Number(bill.Balance ?? 0);
    const isPaid = balance === 0;

    if (!isPaid) {
      await prisma.crewInvoice.update({
        where: { id: crewInvoiceId },
        data: { qbLastSyncedAt: new Date() },
      });
      await logSync({
        entityType: "crew_bill",
        entityId: crewInvoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbBillId,
        syncType: "read",
      });
      return { success: true, paid: false, changed: false };
    }

    // Bill is paid in QBO. Resolve the payment date from the latest LinkedTxn
    // if available, else use the Bill's LastUpdatedTime as a best-effort proxy.
    const linkedTxns = Array.isArray(bill.LinkedTxn) ? bill.LinkedTxn : [];
    const lastTxn = linkedTxns[linkedTxns.length - 1];
    const lastUpdatedTime = bill?.MetaData?.LastUpdatedTime;
    const paidAt =
      (lastTxn && typeof lastTxn.TxnId === "string" && lastUpdatedTime
        ? new Date(lastUpdatedTime)
        : null) ??
      (lastUpdatedTime ? new Date(lastUpdatedTime) : new Date());

    const alreadyPaid = invoice.paidAt != null && invoice.status === "PAID";
    if (alreadyPaid) {
      // Idempotent: nothing to write.
      await logSync({
        entityType: "crew_bill",
        entityId: crewInvoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbBillId,
        syncType: "read",
      });
      return { success: true, paid: true, changed: false };
    }

    // Mark paid AND write the commitment-ledger `paid` row in ONE transaction,
    // mirroring the canonical crew-invoice PATCH path (app/api/crew-invoices/[id]).
    // Without the ledger row, the budget under-counts crew actuals for every
    // bill paid inside QBO (the documented check workflow). The updateMany
    // guard makes the transition atomic, so a concurrent PATCH + QBO-sync race
    // writes the ledger once.
    const qbBillId = invoice.qbBillId;
    await prisma.$transaction(async (tx) => {
      const transitioned = await tx.crewInvoice.updateMany({
        where: { id: crewInvoiceId, status: { not: "PAID" } },
        data: {
          status: "PAID",
          paidAt,
          paidNote: invoice.paidAt == null
            ? `Auto-marked paid by QuickBooks sync (Bill #${qbBillId})`
            : undefined,
          qbLastSyncedAt: new Date(),
        },
      });
      if (transitioned.count === 1 && invoice.document?.projectId) {
        const amountCents = crewInvoiceAmountCents(asRecord(invoice.document.formData));
        if (amountCents > 0) {
          await reconcileCommitmentLedgerEntry(
            {
              projectId: invoice.document.projectId,
              sourceType: "crew_invoice",
              sourceId: invoice.id,
              lifecycleStage: "paid",
              department: "crew",
              label: `Paid crew invoice: ${invoice.crewMember?.name ?? "crew member"}`,
              amountCents,
              paidAt,
              metadata: { crewMemberId: invoice.crewMemberId, documentId: invoice.documentId, qbBillId },
            },
            "Crew invoice paid in QuickBooks",
            tx,
          );
          await syncCrewPaySupersession(invoice.document.projectId, invoice.crewMemberId, tx);
        }
      }
      if (transitioned.count === 1) {
        await enqueueWebhookEvent(
          "crew_bill_paid",
          crewBillPaidEvent({
            crewInvoiceId: invoice.id,
            crewMemberName: invoice.crewMember?.name ?? null,
            amountCents: crewInvoiceAmountCents(asRecord(invoice.document?.formData)),
            projectId: invoice.document?.projectId ?? null,
            paidAt,
            source: "quickbooks",
          }),
          tx,
        );
      }
    });

    await logSync({
      entityType: "crew_bill",
      entityId: crewInvoiceId,
      action: "marked_paid",
      success: true,
      qbId: invoice.qbBillId,
      syncType: "read",
    });
    return { success: true, paid: true, changed: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await logSync({
      entityType: "crew_bill",
      entityId: crewInvoiceId,
      action: "payment_check",
      success: false,
      error: msg,
      syncType: "read",
    });
    return { success: false, paid: false, changed: false, error: msg };
  }
}

/**
 * Walk every CrewInvoice that is linked to a QBO Bill and not yet marked
 * PAID on this side. Process up to `limit` per call so the cron stays
 * inside QBO's per-minute quota.
 */
export async function refreshAllCrewBillPaymentStatuses({
  limit = 20,
}: { limit?: number } = {}): Promise<{
  checked: number;
  updated: number;
  errors: number;
  hasMore: boolean;
}> {
  const invoices = await prisma.crewInvoice.findMany({
    where: {
      qbBillId: { not: null },
      status: { not: "PAID" },
      // Skip bills already reconciled as deleted inside QBO. Re-polling them
      // just fails on every tick. The null arm keeps a linked bill with no
      // status yet in the set: on Postgres `not` alone drops NULL rows.
      OR: [{ qbBillSyncStatus: null }, { qbBillSyncStatus: { not: "deleted_in_qb" } }],
    },
    orderBy: { qbLastSyncedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true },
  });

  const total = await prisma.crewInvoice.count({
    where: {
      qbBillId: { not: null },
      status: { not: "PAID" },
      OR: [{ qbBillSyncStatus: null }, { qbBillSyncStatus: { not: "deleted_in_qb" } }],
    },
  });

  let checked = 0;
  let updated = 0;
  let errors = 0;

  for (const inv of invoices) {
    checked++;
    const r = await refreshCrewBillPaymentStatus(inv.id);
    if (r.error) errors++;
    else if (r.changed) updated++;
  }

  return { checked, updated, errors, hasMore: total > limit };
}

// ── Crew Vendor Backfill ──
//
// One-shot loop that pulls every active CrewMember with no qbVendorId and
// attaches them to a QBO Vendor. Search-first to avoid duplicating vendors
// that already exist in the workspace's QBO from before the sync existed
// (common case: pre-existing 1099 vendors).
//
// Conservative on collisions: if multiple QBO vendors match the crew
// member's name, skip and log so a human can resolve. Falls through to
// the existing syncCrewVendorToQB create path only when zero matches.

interface CrewVendorBackfillItem {
  crewMemberId: string;
  name: string;
  outcome: "linked_existing" | "created" | "ambiguous" | "skipped" | "error";
  qbVendorId?: string;
  matchCount?: number;
  error?: string;
}

export async function backfillCrewVendors({
  limit = 25,
}: { limit?: number } = {}): Promise<{
  checked: number;
  linkedExisting: number;
  created: number;
  ambiguous: number;
  errors: number;
  hasMore: boolean;
  items: CrewVendorBackfillItem[];
}> {
  const client = await getQuickBooksClient();
  if (!client) {
    return {
      checked: 0,
      linkedExisting: 0,
      created: 0,
      ambiguous: 0,
      errors: 0,
      hasMore: false,
      items: [],
    };
  }

  const crew = await prisma.crewMember.findMany({
    where: { deletedAt: null, qbVendorId: null },
    orderBy: { name: "asc" },
    take: limit,
    select: { id: true, name: true, email: true },
  });

  const total = await prisma.crewMember.count({
    where: { deletedAt: null, qbVendorId: null },
  });

  const items: CrewVendorBackfillItem[] = [];
  let linkedExisting = 0;
  let created = 0;
  let ambiguous = 0;
  let errors = 0;

  for (const member of crew) {
    try {
      // Email-first reconciliation. Catches the case where the existing QB
      // vendor has the same email but a different DisplayName (business name
      // vs personal name), so a name-only search would miss it and create a
      // duplicate.
      if (member.email) {
        const byEmail = await findVendorsByEmail(member.email);
        if (byEmail.length === 1) {
          await prisma.crewMember.update({
            where: { id: member.id },
            data: { qbVendorId: byEmail[0].Id },
          });
          await logSync({
            entityType: "crew_vendor",
            entityId: member.id,
            action: "link_existing",
            success: true,
            qbId: byEmail[0].Id,
            syncType: "read",
          });
          linkedExisting++;
          items.push({
            crewMemberId: member.id,
            name: member.name,
            outcome: "linked_existing",
            qbVendorId: byEmail[0].Id,
            matchCount: 1,
          });
          continue;
        }
        if (byEmail.length > 1) {
          const ids = byEmail.map((v) => v.Id).join(", ");
          await logSync({
            entityType: "crew_vendor",
            entityId: member.id,
            action: "ambiguous",
            success: false,
            error: `Multiple QB vendors share email ${member.email} (ids: ${ids})`,
            syncType: "read",
          });
          ambiguous++;
          items.push({
            crewMemberId: member.id,
            name: member.name,
            outcome: "ambiguous",
            matchCount: byEmail.length,
          });
          continue;
        }
      }

      const found = await findExistingQboVendorByName(member.name);
      if (found.matchCount === 1 && found.qbVendorId) {
        await prisma.crewMember.update({
          where: { id: member.id },
          data: { qbVendorId: found.qbVendorId },
        });
        await logSync({
          entityType: "crew_vendor",
          entityId: member.id,
          action: "link_existing",
          success: true,
          qbId: found.qbVendorId,
          syncType: "read",
        });
        linkedExisting++;
        items.push({
          crewMemberId: member.id,
          name: member.name,
          outcome: "linked_existing",
          qbVendorId: found.qbVendorId,
        });
        continue;
      }

      if (found.matchCount > 1) {
        await logSync({
          entityType: "crew_vendor",
          entityId: member.id,
          action: "ambiguous_match",
          success: false,
          error: `${found.matchCount} QBO vendors match name "${member.name}"`,
          syncType: "read",
        });
        ambiguous++;
        items.push({
          crewMemberId: member.id,
          name: member.name,
          outcome: "ambiguous",
          matchCount: found.matchCount,
        });
        continue;
      }

      // Zero existing matches: create via the canonical path.
      const result = await syncCrewVendorToQB(member.id);
      if (result.success && result.qbVendorId) {
        created++;
        items.push({
          crewMemberId: member.id,
          name: member.name,
          outcome: "created",
          qbVendorId: result.qbVendorId,
        });
      } else {
        errors++;
        items.push({
          crewMemberId: member.id,
          name: member.name,
          outcome: "error",
          error: result.error,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      errors++;
      items.push({
        crewMemberId: member.id,
        name: member.name,
        outcome: "error",
        error: msg,
      });
    }
  }

  return {
    checked: crew.length,
    linkedExisting,
    created,
    ambiguous,
    errors,
    hasMore: total > limit,
    items,
  };
}

async function log(entityId: string, action: string, success: boolean, qbId?: string, error?: string) {
  await prisma.qBSyncLog.create({ data: { tenantId: requireTenant().tenantId, entityType: "client_invoice", entityId, action, success, qbId, error: error?.slice(0, 1000) } });
}

async function ensureCustomer(contact: { id: string; name: string; company: string | null; email: string | null; qbCustomerId: string | null }) {
  if (contact.qbCustomerId) return contact.qbCustomerId;
  const response = await qbRequest("/customer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ DisplayName: contact.company || contact.name, PrimaryEmailAddr: contact.email ? { Address: contact.email } : undefined }) });
  if (!response.ok) throw new Error("QuickBooks customer export failed");
  const id = (await response.json())?.Customer?.Id;
  if (!id) throw new Error("QuickBooks returned no Customer id");
  await prisma.contact.update({ where: { id: contact.id }, data: { qbCustomerId: String(id), qbCustomerSyncStatus: "synced", qbCustomerLastSyncedAt: new Date(), qbCustomerSyncError: null } });
  return String(id);
}

/**
 * The QuickBooks-hosted "view and pay" URL for an exported invoice.
 *
 * QuickBooks returns Invoice.InvoiceLink only when asked (include=invoiceLink)
 * and only once the company has online payments on, so this is read after the
 * export and again on demand until it turns up. Stored on the row, because the
 * portal reads it on every load and QuickBooks rate-limits reads.
 */
export async function quickBooksInvoiceLink(invoiceId: string): Promise<{ qbInvoiceId: string | null; qbInvoiceLink: string | null }> {
  const tenantId = requireTenant().tenantId;
  const invoice = await prisma.clientInvoice.findFirst({ where: { id: invoiceId, tenantId }, select: { qbInvoiceId: true, qbInvoiceLink: true } });
  if (!invoice) return { qbInvoiceId: null, qbInvoiceLink: null };
  let qbInvoiceId = invoice.qbInvoiceId;
  if (!qbInvoiceId) {
    // Exports before the column existed recorded the id only in the sync log.
    const existing = await prisma.qBSyncLog.findFirst({ where: { tenantId, entityType: "client_invoice", entityId: invoiceId, success: true, qbId: { not: null } }, orderBy: { createdAt: "desc" } });
    qbInvoiceId = existing?.qbId ?? null;
    if (!qbInvoiceId) return { qbInvoiceId: null, qbInvoiceLink: null };
    await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbInvoiceId } });
  }
  if (invoice.qbInvoiceLink) return { qbInvoiceId, qbInvoiceLink: invoice.qbInvoiceLink };
  try {
    const res = await qbGet(`/invoice/${encodeURIComponent(qbInvoiceId)}?include=invoiceLink&minorversion=75`);
    if (!res.ok) return { qbInvoiceId, qbInvoiceLink: null };
    const link = (await res.json().catch(() => ({})))?.Invoice?.InvoiceLink;
    if (typeof link !== "string" || !/^https:\/\//.test(link)) return { qbInvoiceId, qbInvoiceLink: null };
    await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbInvoiceLink: link } });
    return { qbInvoiceId, qbInvoiceLink: link };
  } catch {
    return { qbInvoiceId, qbInvoiceLink: null };
  }
}

export async function syncClientInvoiceToQuickBooks(invoiceId: string) {
  if (isExampleRecordId(invoiceId)) return { success: false as const, error: EXAMPLE_NOT_SYNCED };
  const tenantId = requireTenant().tenantId;
  const invoice = await prisma.clientInvoice.findFirst({ where: { id: invoiceId, tenantId }, include: { lineItems: { orderBy: { sortOrder: "asc" } } } });
  if (!invoice) return { success: false as const, error: "Invoice not found" };
  const existing = await prisma.qBSyncLog.findFirst({ where: { tenantId, entityType: "client_invoice", entityId: invoiceId, success: true }, orderBy: { createdAt: "desc" } });
  if (existing?.qbId) { await quickBooksInvoiceLink(invoiceId); return { success: true as const, qbId: existing.qbId, alreadySynced: true }; }
  const contact = await prisma.contact.findFirst({ where: { id: invoice.contactId, tenantId }, select: { id: true, name: true, company: true, email: true, qbCustomerId: true } });
  if (!contact) return { success: false as const, error: "Invoice contact not found" };
  try {
    const customerId = await ensureCustomer(contact);
    const service = await getOrCreateGenericProductionServiceItem();
    if (!service.success) throw new Error(service.error);
    // A Class per project is how the customer reads P&L by job. A workspace
    // with Class Tracking off, or on Simple Start where the feature does not
    // exist, still gets its invoice: that is a fact about their books, not a
    // reason to fail a mirror. Any other Class failure is reported, because
    // silently dropping the split is how a P&L by job comes back empty.
    const projectClass = await getOrCreateClassForProject(invoice.projectId);
    if (!projectClass.success && !projectClass.disabled) {
      throw new Error(projectClass.error);
    }
    const withClass = (detail: Record<string, unknown>) =>
      projectClass.success
        ? { ...detail, ClassRef: { value: projectClass.qbClassId } }
        : detail;
    const payload = { DocNumber: invoice.number, CustomerRef: { value: customerId }, TxnDate: (invoice.issuedAt ?? invoice.createdAt).toISOString().slice(0, 10), DueDate: (invoice.dueAt ?? invoice.issuedAt ?? invoice.createdAt).toISOString().slice(0, 10), PrivateNote: invoice.memo ?? undefined, Line: invoice.lineItems.map(line => ({ DetailType: "SalesItemLineDetail", Description: line.description, Amount: centsToQuickBooks(line.amountCents), SalesItemLineDetail: withClass({ ItemRef: { value: service.qbItemId }, Qty: Number(line.quantity), UnitPrice: centsToQuickBooks(line.unitAmountCents) }) })), TxnTaxDetail: invoice.taxCents ? { TotalTax: centsToQuickBooks(invoice.taxCents) } : undefined };
    const validation = validateClientInvoicePayload(payload); if (!validation.ok) throw new Error(validation.errors.join("; "));
    const response = await qbRequest("/invoice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!response.ok) throw new Error("QuickBooks invoice export failed");
    const qbId = (await response.json())?.Invoice?.Id; if (!qbId) throw new Error("QuickBooks returned no Invoice id");
    await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbInvoiceId: String(qbId) } });
    await log(invoiceId, "export", true, String(qbId));
    // Best effort: the export is done; the link is what the portal shows.
    await quickBooksInvoiceLink(invoiceId);
    return { success: true as const, qbId: String(qbId) };
  } catch (error) { const message = error instanceof Error ? error.message : "QuickBooks export failed"; await log(invoiceId, "export", false, undefined, message); return { success: false as const, error: message }; }
}

async function setClientInvoiceDocumentSyncError(documentId: string, status: "not_connected" | "error", message: string) {
  await prisma.document.update({
    where: { id: documentId },
    data: { qbInvoiceId: null, qbInvoiceSyncStatus: status, qbInvoiceSyncError: message },
  });
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}/;
function quickBooksDateFromForm(value: unknown, fallback: Date): string {
  if (typeof value === "string" && DATE_ONLY.test(value.trim())) return value.trim().slice(0, 10);
  return quickBooksDate(fallback);
}
function stringFrom(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function numberFrom(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[$,\s]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
const cents2 = (dollars: number) => Math.round(dollars * 100) / 100;

/**
 * The QuickBooks invoice a client invoice DOCUMENT becomes.
 *
 * Pure, so the shape is testable without QuickBooks. The lines are the
 * document's own rows, each a posting line on the generic production
 * service item with the project's Class when the workspace tracks classes.
 * The tax is the document's own figure, sent even when zero so Automated
 * Sales Tax cannot add a number the client's copy does not carry (the donor
 * measured that on a live company).
 */
export function buildClientInvoiceDocumentPayload(input: {
  documentId: string;
  createdAt: Date;
  projectName: string | null;
  poNumber: string | null;
  formData: Record<string, unknown>;
  rows: LineItemEntry[];
  qbCustomerId: string;
  qbItemId: string;
  qbClassId: string | null;
}): Record<string, unknown> {
  const { formData } = input;
  const withClass = (detail: Record<string, unknown>) =>
    input.qbClassId ? { ...detail, ClassRef: { value: input.qbClassId } } : detail;
  const txnDate = quickBooksDateFromForm(formData.invoiceDate, input.createdAt);
  return {
    DocNumber: stringFrom(formData.invoiceNumber) ?? `PE-${input.documentId.slice(-8).toUpperCase()}`,
    CustomerRef: { value: input.qbCustomerId },
    EmailStatus: "NotSet",
    TxnDate: txnDate,
    DueDate: quickBooksDateFromForm(formData.dueDate, new Date(`${txnDate}T00:00:00Z`)),
    PrivateNote: [
      `Production Engine document ${input.documentId}`,
      input.projectName,
      stringFrom(formData.poNumber) ?? input.poNumber,
    ].filter(Boolean).join("\n"),
    Line: input.rows.map((row) => ({
      DetailType: "SalesItemLineDetail",
      Description: row.description || "Production services",
      Amount: cents2(row.amount),
      SalesItemLineDetail: withClass({
        ItemRef: { value: input.qbItemId },
        Qty: row.qty || 1,
        UnitPrice: cents2(row.qty ? row.amount / row.qty : row.amount),
      }),
    })),
    TxnTaxDetail: { TotalTax: cents2(numberFrom(formData.salesTax)) },
  };
}

/**
 * Mirror a client invoice DOCUMENT to QuickBooks as a customer invoice.
 *
 * The Invoicing tab's "Custom invoice" and the Money page's "New invoice"
 * both open the client invoice document, and it is the only invoice a
 * producer can write before the project has an accepted contract value. The
 * document page has carried a Mirror button since the donor, and until now
 * this name was an alias of the project-invoice sync, which looked the
 * document id up as a ClientInvoice and answered "Invoice not found". The
 * donor mirrors the document itself (syncClientInvoiceDocumentToQB); this is
 * that, on the tenant's connection, with the same claim, stale-reset, log
 * and error shape as the crew bill sync above.
 */
export async function syncClientInvoiceDocumentToQB(documentId: string): Promise<{
  success: boolean;
  qbInvoiceId?: string;
  qbCustomerId?: string;
  error?: string;
}> {
  if (isExampleRecordId(documentId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const tenantId = requireTenant().tenantId;
  const document = await prisma.document.findFirst({
    where: { id: documentId, tenantId },
    include: {
      template: { select: { slug: true } },
      project: {
        select: {
          id: true,
          name: true,
          clientName: true,
          poNumber: true,
          contact: { select: { id: true, name: true, company: true, email: true, qbCustomerId: true } },
        },
      },
    },
  });
  if (!document) return { success: false, error: "Document not found" };
  if (document.template.slug !== "client-invoice") {
    return { success: false, error: "Only client invoice documents mirror to QuickBooks invoices" };
  }
  if (document.qbInvoiceId && document.qbInvoiceId !== SYNCING_FLAG) {
    return { success: true, qbInvoiceId: document.qbInvoiceId };
  }
  if (document.qbInvoiceId === SYNCING_FLAG) {
    const age = Date.now() - new Date(document.updatedAt).getTime();
    if (age > STALE_SYNC_MS) {
      await prisma.document.update({
        where: { id: documentId },
        data: { qbInvoiceId: null, qbInvoiceSyncStatus: null, qbInvoiceSyncError: null },
      });
      await logSync({ entityType: "client_invoice_document", entityId: documentId, action: "stale_reset", success: true, error: `Cleared stale sync flag after ${Math.round(age / 1000)}s` });
    } else {
      return { success: false, error: "Client invoice sync in progress" };
    }
  }

  const claimed = await prisma.document.updateMany({
    where: { id: documentId, qbInvoiceId: null },
    data: { qbInvoiceId: SYNCING_FLAG, qbInvoiceSyncStatus: "syncing", qbInvoiceSyncError: null },
  });
  if (claimed.count === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    const updated = await prisma.document.findFirst({ where: { id: documentId }, select: { qbInvoiceId: true } });
    if (updated?.qbInvoiceId && updated.qbInvoiceId !== SYNCING_FLAG) {
      return { success: true, qbInvoiceId: updated.qbInvoiceId };
    }
    return { success: false, error: "Client invoice sync already in progress" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    const msg = "QuickBooks not connected";
    await setClientInvoiceDocumentSyncError(documentId, "not_connected", msg);
    return { success: false, error: msg };
  }

  const fail = async (msg: string) => {
    await setClientInvoiceDocumentSyncError(documentId, "error", msg);
    await logSync({ entityType: "client_invoice_document", entityId: documentId, action: "create", success: false, error: msg });
    return { success: false as const, error: msg };
  };

  const formData = asRecord(document.formData);
  const rows = coerceLineItemRows(formData.lineItems).filter((row) => row.amount > 0);
  if (rows.length === 0) return fail("The invoice has no line items to mirror");

  try {
    let qbCustomerId: string;
    const contact = document.project?.contact;
    if (contact) {
      qbCustomerId = await ensureCustomer(contact);
    } else {
      // A standalone invoice, or a project with a typed client name and no
      // contact record: the customer is created from the invoice itself.
      const displayName = stringFrom(formData.clientName) ?? document.recipientName ?? document.project?.clientName ?? null;
      if (!displayName) throw new Error("The invoice names no client to create the QuickBooks customer from");
      const email = stringFrom(formData.clientEmail) ?? document.recipientEmail ?? null;
      const response = await qbPost("/customer", { DisplayName: displayName, PrimaryEmailAddr: email ? { Address: email } : undefined });
      if (!response.ok) throw new Error(qbErrorMessage(await response.json().catch(() => ({})), "QuickBooks customer export failed"));
      const id = (await response.json())?.Customer?.Id;
      if (!id) throw new Error("QuickBooks returned no Customer id");
      qbCustomerId = String(id);
    }

    const service = await getOrCreateGenericProductionServiceItem();
    if (!service.success) throw new Error(service.error);

    let qbClassId: string | null = null;
    if (document.project) {
      const projectClass = await getOrCreateClassForProject(document.project.id);
      if (!projectClass.success && !projectClass.disabled) throw new Error(projectClass.error);
      if (projectClass.success) qbClassId = projectClass.qbClassId;
    }

    const payload = buildClientInvoiceDocumentPayload({
      documentId,
      createdAt: document.createdAt,
      projectName: document.project?.name ?? stringFrom(formData.projectName),
      poNumber: document.project?.poNumber ?? null,
      formData,
      rows,
      qbCustomerId,
      qbItemId: service.qbItemId,
      qbClassId,
    });
    const validation = validateClientInvoicePayload(payload);
    if (!validation.ok) throw new Error(`Invoice payload failed pre-send validation: ${validation.errors.join("; ")}`);

    const response = await qbPost("/invoice", payload);
    if (!response.ok) throw new Error(qbErrorMessage(await response.json().catch(() => ({})), "Failed to create QuickBooks invoice"));
    const rawId = (await response.json())?.Invoice?.Id;
    if (rawId === undefined || rawId === null || rawId === "") throw new Error("QuickBooks invoice response did not include an id");
    const qbInvoiceId = String(rawId);

    await prisma.document.update({
      where: { id: documentId },
      data: { qbInvoiceId, qbInvoiceSyncStatus: "synced", qbInvoiceLastSyncedAt: new Date(), qbInvoiceSyncError: null },
    });
    await logSync({ entityType: "client_invoice_document", entityId: documentId, action: "create", success: true, qbId: qbInvoiceId });
    return { success: true, qbInvoiceId, qbCustomerId };
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Unknown error");
  }
}

// ── Client Invoice Payment Status (read side) ──
//
// The client pays the QuickBooks invoice. Without this, the workspace never
// learns that a client paid, and the invoice sits at "sent" while the money is
// already in the bank. The QuickBooks invoice's TotalAmt less Balance is what
// the client has paid; any amount above what is recorded here is filed as a
// receipt through recordClientInvoicePayment, the one way money enters, so
// the ledger, status and overpayment guard all behave as for a hand-entered
// payment. Money never leaves this way: a reversal made in QuickBooks is
// logged for a human, not mirrored.

interface ClientInvoiceRefreshResult {
  success: boolean;
  paid: boolean;
  changed: boolean;
  error?: string;
}

export async function refreshClientInvoicePaymentStatus(invoiceId: string): Promise<ClientInvoiceRefreshResult> {
  const tenantId = requireTenant().tenantId;
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, tenantId },
    select: {
      id: true,
      number: true,
      status: true,
      totalCents: true,
      qbInvoiceId: true,
      payments: { select: { id: true, kind: true, amountCents: true, receivedAt: true, reversalOfPaymentId: true } },
    },
  });
  if (!invoice) return { success: false, paid: false, changed: false, error: "Invoice not found" };
  if (!invoice.qbInvoiceId) return { success: false, paid: false, changed: false, error: "No QB invoice linked" };
  if (invoice.status === "void" || invoice.status === "draft") {
    return { success: false, paid: false, changed: false, error: `Invoice is ${invoice.status}` };
  }

  const client = await getQuickBooksClient();
  if (!client) return { success: false, paid: false, changed: false, error: "QuickBooks not connected" };

  try {
    const res = await qbGet(`/invoice/${encodeURIComponent(invoice.qbInvoiceId)}`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, `Failed to fetch invoice ${invoice.qbInvoiceId}`);
      // Deleted inside QuickBooks (fault 610). Flag it so the poll stops, keep
      // the id for the audit trail; a human decides whether to re-export or void.
      const faultCode = (errData as { Fault?: { Error?: Array<{ code?: string }> } })?.Fault?.Error?.[0]?.code;
      if (faultCode === "610" || /object not found/i.test(msg)) {
        await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbInvoiceSyncStatus: "deleted_in_qb", qbLastSyncedAt: new Date() } });
        await logSync({ entityType: "payment_check", entityId: invoiceId, action: "deleted_in_qb", success: true, qbId: invoice.qbInvoiceId, error: msg, syncType: "read" });
        return { success: true, paid: false, changed: true };
      }
      await logSync({ entityType: "payment_check", entityId: invoiceId, action: "payment_check", success: false, error: msg, syncType: "read" });
      return { success: false, paid: false, changed: false, error: msg };
    }

    const data = await res.json();
    const qbInvoice = data?.Invoice ?? {};
    const totalCents = quickBooksToCents(Number(qbInvoice.TotalAmt ?? 0));
    const balanceCents = quickBooksToCents(Number(qbInvoice.Balance ?? 0));
    const qbPaidCents = Math.max(0, totalCents - balanceCents);
    const receivedCents = summarizeInvoicePayments(invoice.totalCents, invoice.payments).receivedCents;
    const paid = balanceCents === 0 && totalCents > 0;

    if (qbPaidCents <= receivedCents) {
      // Nothing new to file. Less than recorded here means a payment was
      // reversed or edited in QuickBooks; that is a producer's call, so it is
      // logged rather than mirrored.
      await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbLastSyncedAt: new Date() } });
      await logSync({
        entityType: "payment_check",
        entityId: invoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbInvoiceId,
        error: qbPaidCents < receivedCents ? `QuickBooks shows ${centsToQuickBooks(qbPaidCents)} paid; ${centsToQuickBooks(receivedCents)} is recorded here` : undefined,
        syncType: "read",
      });
      return { success: true, paid, changed: false };
    }

    // QuickBooks holds money this side has not recorded. File the difference
    // as one receipt, keyed by the cumulative paid amount so the same
    // QuickBooks state never files twice.
    const linkedTxns = Array.isArray(qbInvoice.LinkedTxn) ? qbInvoice.LinkedTxn : [];
    const lastUpdatedTime = qbInvoice?.MetaData?.LastUpdatedTime;
    const receivedAt = lastUpdatedTime ? new Date(lastUpdatedTime) : new Date();
    const lastPayment = linkedTxns.filter((t: { TxnType?: string }) => t?.TxnType === "Payment").at(-1);
    try {
      await recordClientInvoicePayment({
        invoiceId,
        amountCents: qbPaidCents - receivedCents,
        receivedAt,
        method: "OTHER",
        reference: lastPayment?.TxnId ? `QuickBooks payment ${lastPayment.TxnId}` : `QuickBooks invoice ${invoice.qbInvoiceId}`,
        note: `Recorded from QuickBooks: ${centsToQuickBooks(qbPaidCents)} of ${centsToQuickBooks(totalCents)} paid on invoice ${invoice.qbInvoiceId}.`,
        idempotencyKey: `quickbooks_invoice_${invoice.qbInvoiceId}_${qbPaidCents}`,
      });
    } catch (err) {
      // Overpayment means QuickBooks and this side disagree about the total;
      // the drift check (reconcileClientInvoice) raises that. Not receivable
      // means it was voided mid-flight. Both are for a human.
      const msg = err instanceof ClientInvoicePaymentError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : "Unknown error";
      await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbLastSyncedAt: new Date() } });
      await logSync({ entityType: "payment_check", entityId: invoiceId, action: "payment_check", success: false, qbId: invoice.qbInvoiceId, error: msg, syncType: "read" });
      return { success: false, paid, changed: false, error: msg };
    }
    await prisma.clientInvoice.update({ where: { id: invoiceId }, data: { qbLastSyncedAt: new Date() } });
    await logSync({ entityType: "payment_check", entityId: invoiceId, action: paid ? "marked_paid" : "payment_recorded", success: true, qbId: invoice.qbInvoiceId, syncType: "read" });
    return { success: true, paid, changed: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await logSync({ entityType: "payment_check", entityId: invoiceId, action: "payment_check", success: false, error: msg, syncType: "read" });
    return { success: false, paid: false, changed: false, error: msg };
  }
}

/**
 * Walk every exported client invoice still open on this side, up to `limit`
 * per call so the cron stays inside QuickBooks' per-minute quota. Exports
 * that recorded their QuickBooks id only in the sync log are linked first.
 */
export async function refreshAllClientInvoicePaymentStatuses({
  limit = 20,
}: { limit?: number } = {}): Promise<{ checked: number; updated: number; errors: number; hasMore: boolean }> {
  const tenantId = requireTenant().tenantId;
  const unlinked = await prisma.clientInvoice.findMany({ where: { qbInvoiceId: null, status: { in: ["sent", "overdue"] } }, select: { id: true } });
  for (const row of unlinked) {
    const sync = await prisma.qBSyncLog.findFirst({ where: { tenantId, entityType: "client_invoice", entityId: row.id, success: true, qbId: { not: null } }, orderBy: { createdAt: "desc" } });
    if (sync?.qbId) await prisma.clientInvoice.update({ where: { id: row.id }, data: { qbInvoiceId: sync.qbId } });
  }

  const pollWhere: Prisma.ClientInvoiceWhereInput = {
    qbInvoiceId: { not: null },
    status: { in: ["sent", "overdue"] },
    // On Postgres `not` alone drops NULL rows, and every invoice carries a
    // null sync status until it is flagged deleted.
    OR: [{ qbInvoiceSyncStatus: null }, { qbInvoiceSyncStatus: { not: "deleted_in_qb" } }],
  };
  const invoices = await prisma.clientInvoice.findMany({
    where: pollWhere,
    orderBy: { qbLastSyncedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true },
  });
  const total = await prisma.clientInvoice.count({ where: pollWhere });

  let checked = 0;
  let updated = 0;
  let errors = 0;
  for (const inv of invoices) {
    checked++;
    const r = await refreshClientInvoicePaymentStatus(inv.id);
    if (r.error) errors++;
    else if (r.changed) updated++;
  }
  return { checked, updated, errors, hasMore: total > limit };
}

// ── Vendor Bill Sync (Vendor / PurchaseOrder / Commitment) ──
//
// The crew-bill pair above (syncCrewVendorToQB / syncCrewInvoiceToQB) mirrors
// a paid-from-QuickBooks crew invoice as a vendor Bill. VendorInvoice is the
// same shape one hop out: a Vendor is billed against a Commitment's
// PurchaseOrder, and the invoice itself carries the amount, dates, and an
// optional BudgetLineItem coding. This is that pair for VendorInvoice, with
// the same claim, stale-reset, log, and error shape as the crew twin.

export async function syncVendorToQB(vendorId: string): Promise<{
  success: boolean;
  qbVendorId?: string;
  error?: string;
}> {
  if (isExampleRecordId(vendorId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId } });
  if (!vendor) return { success: false, error: "Vendor not found" };
  if (vendor.qbVendorId && vendor.qbVendorId !== SYNCING_FLAG) {
    return { success: true, qbVendorId: vendor.qbVendorId };
  }

  if (vendor.qbVendorId === SYNCING_FLAG) {
    const age = Date.now() - new Date(vendor.updatedAt).getTime();
    if (age > STALE_SYNC_MS) {
      await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
      await logSync({ entityType: "vendor", entityId: vendorId, action: "stale_reset", success: true, error: `Cleared stale sync flag after ${Math.round(age / 1000)}s` });
    } else {
      return { success: false, error: "Vendor sync in progress" };
    }
  }

  const claimed = await prisma.vendor.updateMany({
    where: { id: vendorId, qbVendorId: null },
    data: { qbVendorId: SYNCING_FLAG },
  });
  if (claimed.count === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    const updated = await prisma.vendor.findFirst({ where: { id: vendorId }, select: { qbVendorId: true } });
    if (updated?.qbVendorId && updated.qbVendorId !== SYNCING_FLAG) {
      return { success: true, qbVendorId: updated.qbVendorId };
    }
    return { success: false, error: "Vendor sync already in progress" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
    return { success: false, error: "QuickBooks not connected" };
  }

  // Email-first reconciliation, same reasoning as the crew vendor: a Vendor
  // may already exist in QB from a prior onboarding or manual entry, and
  // linking is always safer than creating a parallel record.
  if (vendor.email) {
    const emailMatches = await findVendorsByEmail(vendor.email).catch(() => [] as QboVendorRow[]);
    if (emailMatches.length === 1) {
      const linkedId = emailMatches[0].Id;
      await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: linkedId } });
      await logSync({ entityType: "vendor", entityId: vendorId, action: "link_existing", success: true, qbId: linkedId, syncType: "read" });
      return { success: true, qbVendorId: linkedId };
    }
    if (emailMatches.length > 1) {
      const ids = emailMatches.map((m) => m.Id).join(", ");
      const msg = `Ambiguous vendor: ${emailMatches.length} QB vendors share email ${vendor.email} (ids: ${ids}). Resolve in QuickBooks before retrying.`;
      await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
      await logSync({ entityType: "vendor", entityId: vendorId, action: "create", success: false, error: msg });
      return { success: false, error: msg };
    }
  }

  const trimmed = vendor.name.trim();
  const vendorData: Record<string, unknown> = { DisplayName: trimmed };
  if (vendor.email) vendorData.PrimaryEmailAddr = { Address: vendor.email };
  const phone = normalizeQboPhone(vendor.phone);
  if (phone) vendorData.PrimaryPhone = { FreeFormNumber: phone };
  if (vendor.city || vendor.state) {
    const billAddr: Record<string, unknown> = {};
    if (vendor.city) billAddr.City = vendor.city;
    if (vendor.state) billAddr.CountrySubDivisionCode = vendor.state;
    vendorData.BillAddr = billAddr;
  }

  try {
    let res = await qbPost("/vendor", vendorData);
    let firstErrData: unknown = {};

    if (!res.ok) {
      firstErrData = await res.json().catch(() => ({}));
      const errCode = (firstErrData as { Fault?: { Error?: Array<{ code?: string }> } })?.Fault?.Error?.[0]?.code;

      if (errCode === "6240") {
        const nameMatches = await findVendorsByDisplayName(vendor.name).catch(() => [] as QboVendorRow[]);
        if (nameMatches.length === 1) {
          const linkedId = nameMatches[0].Id;
          await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: linkedId } });
          await logSync({ entityType: "vendor", entityId: vendorId, action: "link_existing", success: true, qbId: linkedId, syncType: "read" });
          return { success: true, qbVendorId: linkedId };
        }
        if (nameMatches.length > 1) {
          const ids = nameMatches.map((m) => m.Id).join(", ");
          const msg = `Ambiguous vendor: ${nameMatches.length} QB vendors share name "${vendor.name}" (ids: ${ids}). Resolve in QuickBooks before retrying.`;
          await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
          await logSync({ entityType: "vendor", entityId: vendorId, action: "create", success: false, error: msg });
          return { success: false, error: msg };
        }
        vendorData.DisplayName = `${vendor.name} (${vendor.email || vendor.id.slice(-6)})`;
        res = await qbPost("/vendor", vendorData);
      }

      if (!res.ok) {
        const retryErrData = await res.json().catch(() => firstErrData);
        const msg = qbErrorMessage(retryErrData, "Failed to create QB vendor");
        await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
        await logSync({ entityType: "vendor", entityId: vendorId, action: "create", success: false, error: msg });
        return { success: false, error: msg };
      }
    }

    const result = await res.json();
    const qbVendorId = String(result.Vendor.Id);

    await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId } });
    await logSync({ entityType: "vendor", entityId: vendorId, action: "create", success: true, qbId: qbVendorId });
    return { success: true, qbVendorId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await prisma.vendor.update({ where: { id: vendorId }, data: { qbVendorId: null } });
    await logSync({ entityType: "vendor", entityId: vendorId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }
}

export async function syncVendorInvoiceToQB(vendorInvoiceId: string): Promise<{
  success: boolean;
  qbBillId?: string;
  qbVendorId?: string;
  error?: string;
}> {
  if (isExampleRecordId(vendorInvoiceId)) return { success: false, error: EXAMPLE_NOT_SYNCED };
  const invoice = await prisma.vendorInvoice.findFirst({
    where: { id: vendorInvoiceId },
    include: {
      vendor: true,
      purchaseOrder: { include: { project: { select: { name: true } } } },
      budgetLineItem: { select: { category: true } },
    },
  });

  if (!invoice) return { success: false, error: "Vendor invoice not found" };
  if (invoice.qbBillId && invoice.qbBillId !== SYNCING_FLAG) {
    return { success: true, qbBillId: invoice.qbBillId, qbVendorId: invoice.vendor.qbVendorId || undefined };
  }

  if (invoice.qbBillId === SYNCING_FLAG) {
    const age = Date.now() - new Date(invoice.updatedAt).getTime();
    if (age > STALE_SYNC_MS) {
      await prisma.vendorInvoice.update({
        where: { id: vendorInvoiceId },
        data: { qbBillId: null, qbBillSyncStatus: null, qbSyncError: null },
      });
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "stale_reset", success: true, error: `Cleared stale sync flag after ${Math.round(age / 1000)}s` });
    } else {
      return { success: false, error: "Vendor bill sync in progress" };
    }
  }

  const claimed = await prisma.vendorInvoice.updateMany({
    where: { id: vendorInvoiceId, qbBillId: null },
    data: { qbBillId: SYNCING_FLAG, qbBillSyncStatus: "syncing", qbSyncError: null },
  });
  if (claimed.count === 0) {
    await new Promise((r) => setTimeout(r, 2000));
    const updated = await prisma.vendorInvoice.findFirst({ where: { id: vendorInvoiceId }, select: { qbBillId: true } });
    if (updated?.qbBillId && updated.qbBillId !== SYNCING_FLAG) {
      return { success: true, qbBillId: updated.qbBillId };
    }
    return { success: false, error: "Vendor bill sync already in progress" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    const msg = "QuickBooks not connected";
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "not_connected", qbSyncError: msg },
    });
    return { success: false, error: msg };
  }

  const vendorResult = await syncVendorToQB(invoice.vendorId);
  if (!vendorResult.success || !vendorResult.qbVendorId) {
    const msg = `Vendor sync failed: ${vendorResult.error}`;
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  const expenseAccountId = await getExpenseAccountId();
  if (!expenseAccountId) {
    const msg = "No expense account found in QuickBooks. Check your chart of accounts.";
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  if (invoice.amountCents <= 0) {
    const msg = "Vendor invoice amount is missing.";
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  const poNumber = invoice.purchaseOrder.number;
  const projectName = invoice.purchaseOrder.project?.name || "Project";
  const description = invoice.budgetLineItem?.category
    ? invoice.budgetLineItem.category
    : `${projectName} - PO ${poNumber}`;
  const privateNote = [
    `Vendor invoice ${invoice.id}`,
    `PO ${poNumber}`,
    invoice.notes,
  ].filter(Boolean).join("\n\n");

  const billPayload = {
    DocNumber: invoice.invoiceNumber,
    VendorRef: { value: vendorResult.qbVendorId },
    TxnDate: quickBooksDate(invoice.invoiceDate),
    DueDate: quickBooksDate(invoice.dueDate),
    PrivateNote: privateNote,
    Line: [
      {
        DetailType: "AccountBasedExpenseLineDetail",
        Amount: centsToQuickBooks(invoice.amountCents),
        Description: description,
        AccountBasedExpenseLineDetail: {
          AccountRef: { value: expenseAccountId },
        },
      },
    ],
  };

  const billValidation = validateCrewBillPayload(billPayload);
  if (!billValidation.ok) {
    const msg = `Bill payload failed pre-send validation: ${billValidation.errors.join("; ")}`;
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }

  try {
    const res = await qbPost("/bill", billPayload);

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to create QB bill");
      await prisma.vendorInvoice.update({
        where: { id: vendorInvoiceId },
        data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
      });
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
      return { success: false, error: msg };
    }

    const result = await res.json();
    const qbBillId = String(result.Bill.Id);

    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: {
        qbBillId,
        qbBillSyncStatus: "synced",
        qbLastSyncedAt: new Date(),
        qbSyncError: null,
      },
    });

    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: true, qbId: qbBillId });
    return { success: true, qbBillId, qbVendorId: vendorResult.qbVendorId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await prisma.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: { qbBillId: null, qbBillSyncStatus: "error", qbSyncError: msg },
    });
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "create", success: false, error: msg });
    return { success: false, error: msg };
  }
}

/**
 * Delete a vendor Bill in QuickBooks Online. Same delete-not-void shape as
 * voidCrewBillInQB above: QBO Bills have no void verb, so this is a hard
 * delete via POST /bill?operation=delete, idempotent on an already-gone bill.
 */
export async function voidVendorBillInQB(
  qbBillId: string,
  vendorInvoiceId: string,
): Promise<{ success: boolean; error?: string }> {
  if (!qbBillId || qbBillId === SYNCING_FLAG) {
    return { success: true };
  }
  try {
    const getRes = await qbGet(`/bill/${qbBillId}?minorversion=75`);
    if (getRes.status === 404) {
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: true, qbId: qbBillId });
      return { success: true };
    }
    if (!getRes.ok) {
      const errData = await getRes.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to read QB bill for delete");
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    const getData = await getRes.json();
    const syncToken: string | undefined = getData?.Bill?.SyncToken;
    const id: string = getData?.Bill?.Id ?? qbBillId;
    if (syncToken == null) {
      const msg = "QB bill is missing a SyncToken";
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    const delRes = await qbPost("/bill?operation=delete&minorversion=75", { Id: id, SyncToken: syncToken });
    if (!delRes.ok) {
      const errData = await delRes.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, "Failed to delete QB bill");
      if (/not.?found|stale|deleted|does not exist/i.test(msg)) {
        await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: true, qbId: qbBillId });
        return { success: true };
      }
      await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: false, error: msg });
      return { success: false, error: msg };
    }

    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: true, qbId: qbBillId });
    return { success: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error deleting QB bill";
    await logSync({ entityType: "vendor_bill", entityId: vendorInvoiceId, action: "delete", success: false, error: msg }).catch(() => {});
    return { success: false, error: msg };
  }
}

// ── Vendor Bill Payment Status (read side) ──
//
// Mirrors refreshCrewBillPaymentStatus, but the paid transition here moves
// VendorPaymentStatus.state to "paid" (VendorInvoice itself carries no
// status), records the paid rate, reconciles the commitment ledger, and
// re-runs the actualization sync/refresh pair the same way the manual
// payment-status route (app/api/vendor-invoices/[id]/payment-status) does.

interface VendorBillRefreshResult {
  success: boolean;
  paid: boolean;
  changed: boolean;
  error?: string;
}

export async function refreshVendorBillPaymentStatus(
  vendorInvoiceId: string,
): Promise<VendorBillRefreshResult> {
  const tenantId = requireTenant().tenantId;
  const invoice = await prisma.vendorInvoice.findFirst({
    where: { id: vendorInvoiceId },
    select: {
      id: true,
      qbBillId: true,
      invoiceNumber: true,
      amountCents: true,
      currency: true,
      dueDate: true,
      vendorId: true,
      vendor: { select: { category: true, vendorCategory: { select: { name: true } } } },
      purchaseOrder: { select: { projectId: true } },
      paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
  if (!invoice) {
    return { success: false, paid: false, changed: false, error: "Vendor invoice not found" };
  }
  if (!invoice.qbBillId || invoice.qbBillId === SYNCING_FLAG) {
    return { success: false, paid: false, changed: false, error: "No QB bill linked" };
  }
  const current = invoice.paymentStatuses[0];
  if (!current) {
    return { success: false, paid: false, changed: false, error: "No payment status found" };
  }

  const client = await getQuickBooksClient();
  if (!client) {
    return { success: false, paid: false, changed: false, error: "QuickBooks not connected" };
  }

  try {
    const res = await qbGet(`/bill/${invoice.qbBillId}`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = qbErrorMessage(errData, `Failed to fetch bill ${invoice.qbBillId}`);

      const faultCode = (errData as { Fault?: { Error?: Array<{ code?: string }> } })
        ?.Fault?.Error?.[0]?.code;
      const deletedInQbo = faultCode === "610" || /object not found/i.test(msg);
      if (deletedInQbo) {
        await prisma.vendorInvoice.update({
          where: { id: vendorInvoiceId },
          data: {
            qbBillSyncStatus: "deleted_in_qb",
            qbSyncError: msg,
            qbLastSyncedAt: new Date(),
          },
        });
        await logSync({
          entityType: "vendor_bill",
          entityId: vendorInvoiceId,
          action: "deleted_in_qb",
          success: true,
          qbId: invoice.qbBillId,
          error: msg,
          syncType: "read",
        });
        return { success: true, paid: false, changed: true };
      }

      await logSync({
        entityType: "vendor_bill",
        entityId: vendorInvoiceId,
        action: "payment_check",
        success: false,
        error: msg,
        syncType: "read",
      });
      return { success: false, paid: false, changed: false, error: msg };
    }

    const data = await res.json();
    const bill = data?.Bill ?? {};
    const balance = typeof bill.Balance === "number" ? bill.Balance : Number(bill.Balance ?? 0);
    const isPaid = balance === 0;

    if (!isPaid) {
      await prisma.vendorInvoice.update({
        where: { id: vendorInvoiceId },
        data: { qbLastSyncedAt: new Date() },
      });
      await logSync({
        entityType: "vendor_bill",
        entityId: vendorInvoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbBillId,
        syncType: "read",
      });
      return { success: true, paid: false, changed: false };
    }

    if (current.state === "paid") {
      await logSync({
        entityType: "vendor_bill",
        entityId: vendorInvoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbBillId,
        syncType: "read",
      });
      return { success: true, paid: true, changed: false };
    }

    const linkedTxns = Array.isArray(bill.LinkedTxn) ? bill.LinkedTxn : [];
    const lastTxn = linkedTxns[linkedTxns.length - 1];
    const lastUpdatedTime = bill?.MetaData?.LastUpdatedTime;
    const paidAt =
      (lastTxn && typeof lastTxn.TxnId === "string" && lastUpdatedTime
        ? new Date(lastUpdatedTime)
        : null) ??
      (lastUpdatedTime ? new Date(lastUpdatedTime) : new Date());

    let actualization: Awaited<ReturnType<typeof syncVendorInvoiceActualization>> | null = null;
    const transitioned = await prisma.$transaction(async (tx) => {
      // Guarded on the state this read observed, the same shape the manual
      // payment-status route uses: two concurrent writers on the same row
      // (a human clicking "Mark paid" and this poll) can never both land.
      const moved = await tx.vendorPaymentStatus.updateMany({
        where: { vendorInvoiceId, state: current.state },
        data: { state: "paid", paidAt },
      });
      if (moved.count === 0) return false;

      await reconcileCommitmentLedgerEntry(
        {
          projectId: invoice.purchaseOrder.projectId,
          sourceType: "vendor_invoice",
          sourceId: vendorInvoiceId,
          lifecycleStage: "paid",
          label: `Vendor invoice ${invoice.invoiceNumber}`,
          amountCents: invoice.amountCents,
          currency: invoice.currency,
          dueDate: invoice.dueDate,
          paidAt,
        },
        `Vendor invoice paid in QuickBooks (Bill #${invoice.qbBillId})`,
        tx,
      );

      actualization = await syncVendorInvoiceActualization(tx, {
        tenantId,
        vendorInvoiceId,
      });

      await tx.vendorInvoice.update({
        where: { id: vendorInvoiceId },
        data: { qbLastSyncedAt: new Date() },
      });

      return true;
    });

    if (!transitioned) {
      // Somebody else moved this payment between the read above and the
      // write (a human, or a concurrent poll). Not an error: the invoice is
      // paid either way.
      await logSync({
        entityType: "vendor_bill",
        entityId: vendorInvoiceId,
        action: "payment_check",
        success: true,
        qbId: invoice.qbBillId,
        syncType: "read",
      });
      return { success: true, paid: true, changed: false };
    }

    // Reads through the ambient scoped client, so both of these run after
    // the transaction above has committed, not inside it (the same
    // separation the manual payment-status route keeps, and required here:
    // recordPaidRate validates the vendor FK through that same ambient
    // client, which cannot be queried from inside an open transaction on a
    // single-connection database).
    await recordPaidRate({
      vendorId: invoice.vendorId,
      category: vendorRateCategory(invoice.vendor),
      rateCents: invoice.amountCents,
      currency: invoice.currency,
      paidAt,
      sourceInvoiceId: invoice.id,
    });

    const synced = actualization as Awaited<ReturnType<typeof syncVendorInvoiceActualization>> | null;
    if (synced) {
      await refreshVendorInvoiceActualizationSummary(tenantId, synced);
    }

    await logSync({
      entityType: "vendor_bill",
      entityId: vendorInvoiceId,
      action: "marked_paid",
      success: true,
      qbId: invoice.qbBillId,
      syncType: "read",
    });
    return { success: true, paid: true, changed: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    await logSync({
      entityType: "vendor_bill",
      entityId: vendorInvoiceId,
      action: "payment_check",
      success: false,
      error: msg,
      syncType: "read",
    });
    return { success: false, paid: false, changed: false, error: msg };
  }
}

/**
 * Walk every VendorInvoice linked to a QBO Bill and not yet marked paid on
 * this side, up to `limit` per call so the cron stays inside QBO's per-minute
 * quota. Mirrors refreshAllCrewBillPaymentStatuses.
 */
export async function refreshAllVendorBillPaymentStatuses({
  limit = 20,
}: { limit?: number } = {}): Promise<{
  checked: number;
  updated: number;
  errors: number;
  hasMore: boolean;
}> {
  const pollWhere: Prisma.VendorInvoiceWhereInput = {
    qbBillId: { not: null },
    OR: [{ qbBillSyncStatus: null }, { qbBillSyncStatus: { not: "deleted_in_qb" } }],
    paymentStatuses: { none: { state: "paid" } },
  };
  const invoices = await prisma.vendorInvoice.findMany({
    where: pollWhere,
    orderBy: { qbLastSyncedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true },
  });

  const total = await prisma.vendorInvoice.count({ where: pollWhere });

  let checked = 0;
  let updated = 0;
  let errors = 0;

  for (const inv of invoices) {
    checked++;
    const r = await refreshVendorBillPaymentStatus(inv.id);
    if (r.error) errors++;
    else if (r.changed) updated++;
  }

  return { checked, updated, errors, hasMore: total > limit };
}
