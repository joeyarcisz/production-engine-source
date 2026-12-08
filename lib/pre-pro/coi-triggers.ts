/**
 * What made a certificate of insurance necessary.
 *
 * `InsuranceRequest.triggerKind` is a plain String column, so nothing in the
 * database constrains it. The constraint has to live in code, and it matters
 * more than a spelling preference: the readiness engine matches these values
 * exactly. `lib/production-intelligence/readiness/evaluate-project-readiness.ts`
 * clears the "drone insurance trigger" gap only when some request has
 * `triggerKind === "drone"`, and the dependency chain in
 * `dependencies/evaluate-dependency-chains.ts` reads the same string. A request
 * saved as "Drone" clears nothing.
 *
 * One list, imported by the create form, the create route and the edit route,
 * because three copies is how one of them drifts. No imports here at all so a
 * client component can read it.
 */
export const COI_TRIGGER_KINDS = [
  "standard",
  "drone",
  "firearms",
  "pyro",
  "water",
  "minors",
  "animals",
  "vehicle",
  "claims_heavy",
  "other",
] as const;

export type CoiTriggerKind = (typeof COI_TRIGGER_KINDS)[number];

export const COI_TRIGGER_LABELS: Record<CoiTriggerKind, string> = {
  standard: "Standard production",
  drone: "Drone",
  firearms: "Firearms",
  pyro: "Pyro",
  water: "Water",
  minors: "Minors",
  animals: "Animals",
  vehicle: "Vehicle",
  claims_heavy: "Claims heavy",
  other: "Other",
};

/**
 * Rows written before this list was enforced, or by an older import, can hold
 * anything. Reading one back should show what is stored rather than an empty
 * label.
 */
export function coiTriggerLabel(value: string): string {
  return (
    COI_TRIGGER_LABELS[value as CoiTriggerKind] ?? value.replace(/_/g, " ")
  );
}
