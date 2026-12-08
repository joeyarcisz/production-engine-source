import { prisma } from "@/lib/prisma";
import { qbRequest } from "@/lib/quickbooks";
import { quickBooksToCents } from "@/lib/quickbooks-sync";
import { requireTenant } from "@/lib/tenant-context";
import { tenantPlanAllows } from "@/lib/billing/plan-features";

export async function reconcileClientInvoice(invoiceId: string) {
  const tenantId = requireTenant().tenantId;
  const local = await prisma.clientInvoice.findFirst({ where: { id: invoiceId, tenantId } });
  const sync = await prisma.qBSyncLog.findFirst({ where: { tenantId, entityType: "client_invoice", entityId: invoiceId, success: true, qbId: { not: null } }, orderBy: { createdAt: "desc" } });
  if (!local || !sync?.qbId) return { ok: false as const, reason: "not_exported" };
  const response = await qbRequest(`/invoice/${encodeURIComponent(sync.qbId)}`); if (!response.ok) return { ok: false as const, reason: "quickbooks_read_failed" };
  const external = (await response.json())?.Invoice; if (!external) return { ok: false as const, reason: "missing_invoice" };
  const checks = [{ kind: "total", local: local.totalCents, external: quickBooksToCents(Number(external.TotalAmt ?? 0)) }, { kind: "number", local: local.number, external: String(external.DocNumber ?? "") }];
  let alertCount = 0;
  for (const check of checks) {
    if (String(check.local) === String(check.external)) continue;
    const duplicate = await prisma.qbReconcileAlert.findFirst({ where: { tenantId, clientInvoiceId: local.id, qbInvoiceId: sync.qbId, driftKind: check.kind, resolvedAt: null } });
    if (!duplicate) { await prisma.qbReconcileAlert.create({ data: { tenantId, clientInvoiceId: local.id, qbInvoiceId: sync.qbId, driftKind: check.kind, localValue: String(check.local), qbValue: String(check.external) } }); alertCount++; }
  }
  return { ok: true as const, alertCount };
}

export async function reconcileExportedClientInvoices() {
  const tenantId = requireTenant().tenantId;
  // The nightly pass covers every active workspace; one whose plan has paused
  // QuickBooks is skipped rather than failing on each exported invoice.
  if (!(await tenantPlanAllows("quickbooks", tenantId))) return { checked: 0, alerts: 0 };
  const ids = await prisma.qBSyncLog.findMany({ where: { tenantId, entityType: "client_invoice", success: true, qbId: { not: null } }, distinct: ["entityId"], select: { entityId: true } });
  let alerts = 0; for (const row of ids) { const result = await reconcileClientInvoice(row.entityId); if (result.ok) alerts += result.alertCount; }
  return { checked: ids.length, alerts };
}
