/**
 * The estimator's price check: where this path's total sits against past
 * jobs of the same kind. The server works it out and shapes it for the viewer
 * (lib/estimate-price-check), so this component only displays it. It imports
 * types only: the historical band table must never reach browser code
 * (scripts/check-built-price-bands.mjs fails the build if it does).
 */
import type {
  PriceCheck,
  PriceCheckPosition,
} from "@/lib/estimate-price-check";

const POSITION_TEXT: Record<PriceCheckPosition, string> = {
  far_below: "Far below the middle half. Check that no core line is missing.",
  below: "Below the middle half",
  inside: "Inside the middle half",
  above: "Above the middle half",
  far_above:
    "Far above the middle half. Confirm the scope drivers are real before sending.",
};

// The amber each surface already uses for its own warnings.
const WARNING_TEXT = {
  dark: { heading: "text-amber-500/80", value: "text-amber-200/70" },
  paper: { heading: "text-amber-700", value: "text-amber-700" },
} as const;

function usd(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export default function EstimateCalibrationNote({
  check,
  surface = "dark",
}: {
  check: PriceCheck | null | undefined;
  surface?: "dark" | "paper";
}) {
  if (!check) return null;

  const far = check.position === "far_above" || check.position === "far_below";
  const warning = WARNING_TEXT[surface];
  const labelClass =
    "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

  return (
    <div className="border-t border-card-border pt-3">
      <p
        className={`text-[10px] uppercase tracking-widest ${far ? warning.heading : "text-muted"} font-[family-name:var(--font-heading)] mb-1.5`}
      >
        Price check
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 items-baseline">
        <dt className={labelClass}>Past jobs</dt>
        <dd className="text-[11px]">
          {check.kind} · {check.jobs} {check.jobs === 1 ? "job" : "jobs"}
        </dd>
        {check.dollars && (
          <>
            <dt className={labelClass}>Typical</dt>
            <dd className="text-[11px] tabular-nums">
              {usd(check.dollars.typical)} · middle half {usd(check.dollars.low)} to{" "}
              {usd(check.dollars.high)}
            </dd>
          </>
        )}
        <dt className={labelClass}>This price</dt>
        <dd className={`text-[11px] ${far ? warning.value : ""}`}>
          {POSITION_TEXT[check.position]}
        </dd>
      </dl>
      <p className="mt-1.5 text-[10px] text-muted/60">
        From one production company&apos;s jobs, 2015 to 2026. Not adjusted for inflation.
      </p>
    </div>
  );
}
