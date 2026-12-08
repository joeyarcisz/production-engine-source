import { prisma } from "./prisma";

/**
 * Money a crew member fronted for the job: receipts marked as paid out of
 * pocket (ReimbursableExpense.paidByName), not yet paid back. The receipt is
 * the job's spend either way; this is only what the job still owes the person
 * who paid it. Grouped by crew row when the receipt names one, otherwise by
 * the name as written, so "Jordan" typed twice is one person.
 */

export type OwedReceipt = { id: string; description: string; vendorName: string | null; amountCents: number; date: string };
export type OwedToCrew = { key: string; name: string; projectCrewId: string | null; totalCents: number; receipts: OwedReceipt[] };

function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export async function listOwedToCrew(projectId: string): Promise<OwedToCrew[]> {
  const rows = await prisma.reimbursableExpense.findMany({
    where: { projectId, deletedAt: null, paidByName: { not: null }, repaidAt: null },
    orderBy: [{ incurredAt: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      description: true,
      vendorName: true,
      amountCents: true,
      incurredAt: true,
      createdAt: true,
      paidByName: true,
      paidByProjectCrewId: true,
    },
  });
  const people = new Map<string, OwedToCrew>();
  for (const row of rows) {
    const name = (row.paidByName ?? "").trim();
    if (!name) continue;
    const key = row.paidByProjectCrewId ? `crew:${row.paidByProjectCrewId}` : `name:${nameKey(name)}`;
    const person = people.get(key) ?? { key, name, projectCrewId: row.paidByProjectCrewId, totalCents: 0, receipts: [] };
    person.totalCents += row.amountCents;
    person.receipts.push({
      id: row.id,
      description: row.description,
      vendorName: row.vendorName,
      amountCents: row.amountCents,
      date: (row.incurredAt ?? row.createdAt).toISOString().slice(0, 10),
    });
    people.set(key, person);
  }
  return [...people.values()].sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name));
}

/**
 * Records that the job paid these receipts back (or, with paidBack false,
 * that it has not). Only this project's out-of-pocket receipts are touched;
 * returns how many changed.
 */
export async function setRepaid(input: {
  projectId: string;
  receiptIds: string[];
  paidBack: boolean;
  note?: string | null;
  userId: string | null;
}): Promise<number> {
  const result = await prisma.reimbursableExpense.updateMany({
    where: {
      id: { in: [...new Set(input.receiptIds)] },
      projectId: input.projectId,
      deletedAt: null,
      paidByName: { not: null },
      repaidAt: input.paidBack ? null : { not: null },
    },
    data: input.paidBack
      ? { repaidAt: new Date(), repaidByUserId: input.userId, repaidNote: input.note?.trim().slice(0, 500) || null }
      : { repaidAt: null, repaidByUserId: null, repaidNote: null },
  });
  return result.count;
}
