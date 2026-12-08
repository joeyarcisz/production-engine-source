import {
  EXAMPLE_ROW_HINT,
  EXAMPLE_ROW_LABEL,
  isExampleRecordId,
} from "@/lib/example-project";

/**
 * The one marker for a seeded guided-example row, on every list that shows one.
 *
 * WHY IT EXISTS
 * Signup seeds a full fictional project across roughly 77 models into every new
 * workspace (lib/example-project-seed.ts). Before this component, most surfaces
 * showed those rows with nothing to distinguish them: /app/people listed five
 * invented people, with roles, a phone number and a next action, while the
 * onboarding checklist said "Add the client contact: not started" because
 * lib/onboarding.ts correctly skips `pe-example-` ids. The screen and the
 * checklist contradicted each other, and a new owner could not tell which
 * records were theirs.
 *
 * WHAT IT IS NOT
 * It is not a status. Statuses in this product are producer-set and carry tone
 * color (components/admin/StageTag.tsx, the tone pills in
 * components/admin/finance/FinancialOS.tsx). This is deliberately colorless,
 * smaller than a status pill, and reads as provenance rather than state. It
 * says a word, not a hue, so it survives greyscale, color blindness and a
 * printed page.
 *
 * CLASSIFICATION
 * `isExampleRecordId` and nothing else. Same `pe-example-` prefix the money
 * exclusion, the guided-tour route and the onboarding checklist already key on,
 * so a row cannot be a fixture to the checklist and real to the list.
 */
export default function ExampleRecordTag({
  recordId,
  className = "",
}: {
  /** The row's own primary key. Non-example ids render nothing. */
  recordId: string | null | undefined;
  className?: string;
}) {
  if (!isExampleRecordId(recordId)) return null;

  return (
    <span
      title={EXAMPLE_ROW_HINT}
      className={`ml-2 inline-block align-middle border border-card-border px-1.5 py-0.5 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted ${className}`}
    >
      {EXAMPLE_ROW_LABEL}
    </span>
  );
}
