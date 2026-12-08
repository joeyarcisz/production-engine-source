import type { CatalogCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { qbRequest } from "@/lib/quickbooks";
import { requireTenant } from "@/lib/tenant-context";
import { EXAMPLE_NOT_SYNCED, isExampleRecordId } from "@/lib/example-project";

const escape = (value: string) => value.replace(/'/g, "\\'");
async function responseError(response: Response): Promise<string> { const body = await response.json().catch(() => ({})); return body?.Fault?.Error?.[0]?.Detail ?? `QuickBooks request failed (${response.status})`; }

export async function ensureItemInQb(name: string, incomeAccountId: string, unitPriceHint: number | null) {
  const query = encodeURIComponent(`SELECT Id FROM Item WHERE Name = '${escape(name)}'`);
  const lookup = await qbRequest(`/query?query=${query}`);
  if (lookup.ok) { const id = (await lookup.json())?.QueryResponse?.Item?.[0]?.Id; if (id) return { success: true as const, qbItemId: String(id) }; }
  const body: Record<string, unknown> = { Name: name, Type: "Service", IncomeAccountRef: { value: incomeAccountId } };
  if (unitPriceHint !== null) body.UnitPrice = unitPriceHint;
  const created = await qbRequest("/item", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!created.ok) return { success: false as const, error: await responseError(created) };
  const id = (await created.json())?.Item?.Id;
  return id ? { success: true as const, qbItemId: String(id) } : { success: false as const, error: "QuickBooks returned no Item id" };
}

export async function getOrCreateIncomeAccountForCategory(category: CatalogCategory) {
  const tenantId = requireTenant().tenantId;
  const mapped = await prisma.qbAccountMap.findFirst({ where: { tenantId, category } });
  if (mapped) return { success: true as const, qbAccountId: mapped.qbAccountId };
  const name = `${category.replaceAll("_", " ")} Income`.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  const lookup = await qbRequest(`/query?query=${encodeURIComponent(`SELECT Id FROM Account WHERE Name = '${escape(name)}'`)}`);
  let id = lookup.ok ? (await lookup.json())?.QueryResponse?.Account?.[0]?.Id : null;
  if (!id) { const created = await qbRequest("/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ Name: name, AccountType: "Income", AccountSubType: "ServiceFeeIncome" }) }); if (!created.ok) return { success: false as const, error: await responseError(created) }; id = (await created.json())?.Account?.Id; }
  if (!id) return { success: false as const, error: "QuickBooks returned no Account id" };
  await prisma.qbAccountMap.create({ data: { tenantId, category, qbAccountId: String(id), qbAccountName: name } });
  return { success: true as const, qbAccountId: String(id) };
}

export async function getOrCreateGenericProductionServiceItem() {
  const account = await getOrCreateIncomeAccountForCategory("PRODUCTION_FEE");
  return account.success ? ensureItemInQb("Production Services", account.qbAccountId, null) : account;
}

export async function getOrCreateServiceItemForCatalog(catalogItemId: string) {
  // Example records are fictional and never sent to QuickBooks.
  if (isExampleRecordId(catalogItemId)) return { success: false as const, error: EXAMPLE_NOT_SYNCED };
  const row = await prisma.catalogItem.findFirst({ where: { id: catalogItemId } });
  if (!row) return { success: false as const, error: "Catalog item not found" };
  if (row.qbItemId) return { success: true as const, qbItemId: row.qbItemId };
  const account = await getOrCreateIncomeAccountForCategory(row.category);
  if (!account.success) return account;
  const item = await ensureItemInQb(`${row.category}: ${row.name}`, account.qbAccountId, row.billRateCents / 100);
  if (item.success) await prisma.catalogItem.update({ where: { id: row.id }, data: { qbItemId: item.qbItemId } });
  return item;
}

const TERMS: Record<string, { name: string; dueDays: number }> = { due_on_receipt: { name: "Due on receipt", dueDays: 0 }, net_15: { name: "Net 15", dueDays: 15 }, net_30: { name: "Net 30", dueDays: 30 }, net_45: { name: "Net 45", dueDays: 45 }, net_60: { name: "Net 60", dueDays: 60 } };
export const isKnownSalesTermCode = (code: string) => !!TERMS[code.toLowerCase()];
export async function getOrCreateSalesTerm(code: string) {
  const tenantId = requireTenant().tenantId; const normalized = code.toLowerCase(); const config = TERMS[normalized];
  if (!config) return { success: false as const, error: "Unknown sales term" };
  const mapped = await prisma.qbTermMap.findFirst({ where: { tenantId, code: normalized } });
  if (mapped) return { success: true as const, qbTermId: mapped.qbTermId };
  const lookup = await qbRequest(`/query?query=${encodeURIComponent(`SELECT Id FROM Term WHERE Name = '${escape(config.name)}'`)}`);
  const id = lookup.ok ? (await lookup.json())?.QueryResponse?.Term?.[0]?.Id : null;
  if (!id) return { success: false as const, error: "QuickBooks sales term is unavailable" };
  await prisma.qbTermMap.create({ data: { tenantId, code: normalized, qbTermId: String(id), qbTermName: config.name, dueDays: config.dueDays } });
  return { success: true as const, qbTermId: String(id) };
}
export type ProjectClassResult =
  | { success: true; qbClassId: string }
  | { success: false; error: string; disabled?: boolean };

/**
 * One QuickBooks Class per project, named after the project.
 *
 * A Class on every invoice line is how a production company reads P&L by job
 * in QuickBooks. Without it every shoot's revenue lands in one bucket and the
 * customer's P&L by Class report is empty, which is the whole reason they
 * turned Class Tracking on.
 *
 * `Project.qbClassId` is the cache. There is deliberately no in-process one:
 * the donor keeps a module-level map and a `classTrackingKnownDisabled` flag,
 * and both are single-tenant assumptions. A disabled flag set by one workspace
 * would silently stop class tracking for every other workspace sharing the
 * server, and it would keep skipping after a customer turned the feature on
 * until the process restarted. One extra read per invoice sync is the cheaper
 * side of that trade.
 */
export async function getOrCreateClassForProject(
  projectId: string,
): Promise<ProjectClassResult> {
  const project = await prisma.project.findFirst({
    where: { id: projectId },
    select: { id: true, name: true, qbClassId: true },
  });
  if (!project) return { success: false as const, error: "Project not found" };
  if (project.qbClassId) {
    return { success: true as const, qbClassId: project.qbClassId };
  }

  const className = project.name.trim();
  if (!className) {
    return { success: false as const, error: "Project has no name to use as a Class name" };
  }

  const save = async (qbClassId: string) => {
    await prisma.project.updateMany({ where: { id: project.id }, data: { qbClassId } });
    return { success: true as const, qbClassId };
  };

  const lookup = await qbRequest(
    `/query?query=${encodeURIComponent(`SELECT Id FROM Class WHERE Name = '${escape(className)}'`)}`,
  );
  if (lookup.ok) {
    const existing = (await lookup.json())?.QueryResponse?.Class?.[0]?.Id;
    if (existing) return save(String(existing));
  }

  const created = await qbRequest("/class", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ Name: className }),
  });
  if (!created.ok) {
    const detail = await responseError(created);
    if (isClassTrackingUnavailable(detail)) {
      return { success: false as const, error: "QuickBooks Class Tracking is disabled", disabled: true };
    }
    return { success: false as const, error: detail };
  }
  const id = (await created.json())?.Class?.Id;
  return id
    ? save(String(id))
    : { success: false as const, error: "QuickBooks returned no Class id" };
}

/**
 * Whether a Class failure means the customer cannot use classes at all.
 *
 * Class Tracking is off by default, and QuickBooks Simple Start does not have
 * it at any price. Both are settled facts about that workspace's books, not
 * errors worth failing an invoice over, so the mirror ships without a ClassRef
 * instead. Every other failure is a real one and is reported.
 */
export function isClassTrackingUnavailable(detail: string): boolean {
  const lowered = detail.toLowerCase();
  return (
    lowered.includes("classtrackingpertxnline") ||
    lowered.includes("class tracking is off") ||
    lowered.includes("classes are not enabled") ||
    lowered.includes("feature not supported") ||
    lowered.includes("not included in your")
  );
}
