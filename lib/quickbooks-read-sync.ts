import { prisma } from "@/lib/prisma";
import { getQuickBooksConnection } from "@/lib/quickbooks";
import { getAgedPayables, getAgedReceivables, getBalanceSheet, getProfitAndLoss, deriveCashPosition } from "@/lib/quickbooks-read";
import { reconcileExportedClientInvoices } from "@/lib/quickbooks-reconcile";
import {
  refreshAllClientInvoicePaymentStatuses,
  refreshAllCrewBillPaymentStatuses,
  refreshAllVendorBillPaymentStatuses,
} from "@/lib/quickbooks-sync";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { tenantPlanAllows } from "@/lib/billing/plan-features";

export async function runReadSync() {
  const tenantId = requireTenant().tenantId; const connection = await getQuickBooksConnection();
  if (!connection?.connected || !connection.realmId) return { ok: false as const, reason: "not_connected" };
  // A plan without QuickBooks keeps its saved connection but reads nothing (lib/billing/plan-features.ts).
  if (!(await tenantPlanAllows("quickbooks", tenantId))) return { ok: false as const, reason: "plan" };
  const now = new Date(); const staleAfter = new Date(now.getTime() + 6 * 60 * 60_000);
  const reports = await Promise.all([{ type: "pnl" as const, load: getProfitAndLoss }, { type: "balance_sheet" as const, load: getBalanceSheet }, { type: "ar_aging" as const, load: getAgedReceivables }, { type: "ap_aging" as const, load: getAgedPayables }].map(async entry => ({ type: entry.type, payload: await entry.load() })));
  for (const report of reports) await prisma.qboSnapshot.create({ data: { tenantId, realmId: connection.realmId, snapshotType: report.type, payload: report.payload, computed: report.type === "balance_sheet" ? deriveCashPosition() : {}, fetchedAt: now, staleAfter } });
  const reconcile = await reconcileExportedClientInvoices();
  // After snapshots, pull paid-status for crew bills so CrewInvoice rows mark
  // PAID when the corresponding QBO Bill hits Balance=0. This is the
  // self-healing path for "paid in QuickBooks but still Returned here".
  // Failures do not fail the overall sync; they are logged per-invoice inside
  // the helper.
  let crewPayments = { checked: 0, updated: 0, errors: 0, hasMore: false };
  try { crewPayments = await refreshAllCrewBillPaymentStatuses(); } catch (err) { logError({ route: "runReadSync", phase: "crew_payments" }, err); }
  // Same for vendor bills: a producer who pays a vendor from QuickBooks
  // stops seeing the invoice sit unpaid here.
  let vendorPayments = { checked: 0, updated: 0, errors: 0, hasMore: false };
  try { vendorPayments = await refreshAllVendorBillPaymentStatuses(); } catch (err) { logError({ route: "runReadSync", phase: "vendor_payments" }, err); }
  // Same for client invoices: the client pays the QuickBooks invoice, and the
  // money it shows is filed here as a receipt so the invoice reads paid.
  let clientPayments = { checked: 0, updated: 0, errors: 0, hasMore: false };
  try { clientPayments = await refreshAllClientInvoicePaymentStatuses(); } catch (err) { logError({ route: "runReadSync", phase: "client_payments" }, err); }
  await prisma.qBSyncLog.create({ data: { tenantId, entityType: "workspace", entityId: tenantId, action: "reports_and_reconcile", syncType: "read", success: true } });
  return { ok: true as const, snapshots: reports.length, ...reconcile, crewPayments, vendorPayments, clientPayments };
}
export async function refreshClientLifetimePaid() { return { success: false as const, error: "Lifetime paid refresh is not available for native invoices" }; }

/**
 * Deletes the QuickBooks data PE copied INTO its own database for this
 * tenant, so disconnect can truthfully tell Intuit "data is deleted on
 * disconnect".
 *
 * Scope is deliberately narrow: only rows that hold data READ FROM
 * QuickBooks.
 *  - QboSnapshot: the P&L / Balance Sheet / AR & AP aging reports pulled by
 *    runReadSync above.
 *  - QbAccountMap / QbTermMap: Account and Term lookups cached from
 *    QuickBooks by lib/quickbooks-items.ts so PE does not re-query on every
 *    invoice sync.
 *  - QbReconcileAlert: drift alerts whose `qbValue` field is a value read
 *    back from QuickBooks during reconciliation.
 *
 * Deliberately NOT touched: PE's own records (invoices, bills, customers,
 * vendors, payments) that were pushed TO QuickBooks. Their `qb*Id` linkage
 * fields (e.g. ClientInvoice.qbInvoiceId, Vendor.qbVendorId,
 * Project.qbClassId, CatalogItem.qbItemId) are opaque foreign-key pointers
 * PE needs to avoid re-creating the same customer/invoice/class/item as a
 * duplicate in QuickBooks after a reconnect, and clearing them would also
 * erase reconciliation history. They are not copies of QuickBooks data, so
 * leaving them in place does not conflict with the deletion promise.
 *
 * Call this inside the same transaction as the token/connection clearing so
 * a failure never leaves tokens cleared with QuickBooks data still present
 * (or vice versa).
 */
export async function deleteQuickBooksReadData(
  tx: Pick<
    typeof prisma,
    "qboSnapshot" | "qbAccountMap" | "qbTermMap" | "qbReconcileAlert"
  >,
  tenantId: string
) {
  const [snapshots, accountMaps, termMaps, reconcileAlerts] = await Promise.all([
    tx.qboSnapshot.deleteMany({ where: { tenantId } }),
    tx.qbAccountMap.deleteMany({ where: { tenantId } }),
    tx.qbTermMap.deleteMany({ where: { tenantId } }),
    tx.qbReconcileAlert.deleteMany({ where: { tenantId } }),
  ]);
  return {
    snapshots: snapshots.count,
    accountMaps: accountMaps.count,
    termMaps: termMaps.count,
    reconcileAlerts: reconcileAlerts.count,
  };
}
