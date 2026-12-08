/**
 * One line per person on a job, from their approved timecards: days, hours by
 * rate and pay. Pure, so the Timecards panel can sum what it already loaded.
 * Unapproved days are counted apart and never added in.
 */

export type SummaryCard = {
  projectCrewId: string;
  projectCrew: { name: string; role: string };
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  totalCents: number;
  approvedAt: string | Date | null;
};

export type LaborSummaryRow = {
  projectCrewId: string;
  name: string;
  role: string;
  approvedDays: number;
  pendingDays: number;
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  approvedCents: number;
};

export function summarizeLabor(cards: SummaryCard[]): {
  rows: LaborSummaryRow[];
  totals: Omit<LaborSummaryRow, "projectCrewId" | "name" | "role">;
} {
  const byLine = new Map<string, LaborSummaryRow>();
  for (const card of cards) {
    let row = byLine.get(card.projectCrewId);
    if (!row) {
      row = {
        projectCrewId: card.projectCrewId,
        name: card.projectCrew.name,
        role: card.projectCrew.role,
        approvedDays: 0,
        pendingDays: 0,
        straightTenths: 0,
        overtimeTenths: 0,
        doubleTimeTenths: 0,
        approvedCents: 0,
      };
      byLine.set(card.projectCrewId, row);
    }
    if (!card.approvedAt) {
      row.pendingDays += 1;
      continue;
    }
    row.approvedDays += 1;
    row.straightTenths += card.straightTenths;
    row.overtimeTenths += card.overtimeTenths;
    row.doubleTimeTenths += card.doubleTimeTenths;
    row.approvedCents += card.totalCents;
  }
  const rows = [...byLine.values()].sort((a, b) => a.name.localeCompare(b.name));
  const totals = rows.reduce(
    (t, r) => ({
      approvedDays: t.approvedDays + r.approvedDays,
      pendingDays: t.pendingDays + r.pendingDays,
      straightTenths: t.straightTenths + r.straightTenths,
      overtimeTenths: t.overtimeTenths + r.overtimeTenths,
      doubleTimeTenths: t.doubleTimeTenths + r.doubleTimeTenths,
      approvedCents: t.approvedCents + r.approvedCents,
    }),
    { approvedDays: 0, pendingDays: 0, straightTenths: 0, overtimeTenths: 0, doubleTimeTenths: 0, approvedCents: 0 },
  );
  return { rows, totals };
}
