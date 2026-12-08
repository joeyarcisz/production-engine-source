export type CoveragePriority =
  | "must_have"
  | "legally_required"
  | "editorial"
  | "alternate"
  | "vanity";

export const COVERAGE_PRIORITIES: CoveragePriority[] = [
  "must_have",
  "legally_required",
  "editorial",
  "alternate",
  "vanity",
];

export interface PlannedShot {
  id: string;
  description: string;
  priority?: CoveragePriority | null;
}

export interface CoverageGap {
  shotId: string;
  description: string;
  priority: CoveragePriority;
}

export function computeCoverageGaps(input: {
  plannedShots: PlannedShot[];
  capturedShotIds: Set<string>;
}): CoverageGap[] {
  return input.plannedShots
    .filter((s) => !input.capturedShotIds.has(s.id))
    .map((s) => ({
      shotId: s.id,
      description: s.description,
      priority: s.priority ?? "editorial",
    }));
}

export function summarizeCoverageGaps(gaps: CoverageGap[]): Record<CoveragePriority, number> {
  const counts: Record<CoveragePriority, number> = {
    must_have: 0,
    legally_required: 0,
    editorial: 0,
    alternate: 0,
    vanity: 0,
  };
  for (const g of gaps) counts[g.priority] += 1;
  return counts;
}
