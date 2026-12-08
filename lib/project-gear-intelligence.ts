export type GearItem = { id: string; name: string; category?: string | null; dailyRateCents?: number | null; active?: boolean };
export type GearNeed = { label: string; terms: string[]; quantity?: number };

function normalized(value: string) { return value.trim().toLocaleLowerCase(); }

export function rankGearForNeed(items: GearItem[], need: GearNeed): GearItem[] {
  const terms = need.terms.map(normalized).filter(Boolean);
  return items.filter((item) => item.active !== false).map((item) => {
    const haystack = normalized(`${item.name} ${item.category ?? ""}`);
    const score = terms.reduce((total, term) => total + (haystack.includes(term) ? term.length : 0), 0);
    return { item, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).map(({ item }) => item);
}

export function buildDeterministicGearPlan(items: GearItem[], needs: GearNeed[]) {
  return needs.map((need) => {
    const ranked = rankGearForNeed(items, need); const selected = ranked[0] ?? null; const quantity = Math.max(1, Math.trunc(need.quantity ?? 1));
    return { need: need.label, quantity, selected, dailyCostCents: selected?.dailyRateCents == null ? null : selected.dailyRateCents * quantity, alternates: ranked.slice(1, 4) };
  });
}

export function projectEquipmentDailyTotalCents(items: Array<{ dailyRateCents: number | null; quantity: number }>) {
  return items.reduce((total, item) => total + Math.max(0, item.dailyRateCents ?? 0) * Math.max(0, Math.trunc(item.quantity)), 0);
}
