export const PRESSURE_POINTS = [
  "midday_company_move",
  "multiple_looks",
  "child_hours",
  "natural_light",
  "heavy_client",
  "product_beauty",
  "real_people",
  "vehicles_stunts",
  "social_volume",
] as const;

export type PressurePoint = (typeof PRESSURE_POINTS)[number];

const PRESSURE_POINT_LABELS: Record<PressurePoint, string> = {
  midday_company_move: "Midday company move",
  multiple_looks: "Multiple looks at one location",
  child_hours: "Child labor windows",
  natural_light: "Natural-light dependent",
  heavy_client: "Heavy client attendance",
  product_beauty: "Product beauty work",
  real_people: "Real people or documentary",
  vehicles_stunts: "Vehicles, stunts, or risk",
  social_volume: "Social volume capture",
};

export function pressurePointLabel(p: PressurePoint): string {
  return PRESSURE_POINT_LABELS[p];
}

export function isPressurePoint(value: unknown): value is PressurePoint {
  return typeof value === "string" && (PRESSURE_POINTS as readonly string[]).includes(value);
}

export const COMMAND_QUESTIONS: Array<{ key: string; question: string }> = [
  { key: "must_accomplish", question: "What today must accomplish?" },
  { key: "most_likely_to_fail", question: "What is most likely to fail?" },
  { key: "approved_without_proof", question: "What is being treated as approved without proof?" },
  { key: "spend_committed", question: "What spend is committed?" },
  { key: "downstream_consequence", question: "What downstream consequence is being created now?" },
  { key: "decision_to_force", question: "What decision must be forced before day end?" },
];
