import type { TaxClassification } from "@prisma/client";

/**
 * The federal tax classification a payee checks on Form W-9, line 3a, in the
 * W-9's own order and words. A single-member LLC is a disregarded entity, so
 * the W-9 has it check the first box with its owner; it is not its own option.
 */
export const TAX_CLASSIFICATION_OPTIONS: readonly { value: TaxClassification; label: string }[] = [
  { value: "INDIVIDUAL", label: "Individual, sole proprietor or single-member LLC" },
  { value: "C_CORPORATION", label: "C corporation" },
  { value: "S_CORPORATION", label: "S corporation" },
  { value: "PARTNERSHIP", label: "Partnership" },
  { value: "TRUST_ESTATE", label: "Trust or estate" },
  { value: "LLC_C_CORPORATION", label: "LLC taxed as a C corporation" },
  { value: "LLC_S_CORPORATION", label: "LLC taxed as an S corporation" },
  { value: "LLC_PARTNERSHIP", label: "LLC taxed as a partnership" },
  { value: "OTHER", label: "Other" },
];

export const TAX_CLASSIFICATION_VALUES = TAX_CLASSIFICATION_OPTIONS.map((option) => option.value) as [
  TaxClassification,
  ...TaxClassification[],
];

const LABELS = new Map(TAX_CLASSIFICATION_OPTIONS.map((option) => [option.value, option.label]));

export function taxClassificationLabel(value: TaxClassification | null | undefined): string {
  return value ? (LABELS.get(value) ?? value) : "Not recorded";
}

const CORPORATE = new Set<TaxClassification>([
  "C_CORPORATION",
  "S_CORPORATION",
  "LLC_C_CORPORATION",
  "LLC_S_CORPORATION",
]);

/**
 * True when payments to this payee usually need no 1099-NEC: a corporation,
 * or an LLC taxed as one. Attorneys' fees are the common exception, and they
 * are reported even to a corporation; the page says so rather than guessing.
 */
export function isCorporateClassification(value: TaxClassification | null | undefined): boolean {
  return value ? CORPORATE.has(value) : false;
}

const VALUE_SET = new Set<string>(TAX_CLASSIFICATION_VALUES);

/** A submitted classification, or null for anything that is not one of the W-9's boxes. */
export function parseTaxClassification(raw: unknown): TaxClassification | null {
  return typeof raw === "string" && VALUE_SET.has(raw) ? (raw as TaxClassification) : null;
}
