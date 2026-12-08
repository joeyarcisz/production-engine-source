/**
 * Integer-cents money helpers, launch-plan convention #1:
 * "Money is integer cents, everywhere. No floats in schema or logic."
 *
 * Percentages are integer basis points (bps): 825 bps = 8.25%.
 * Formatting divides by 100 for DISPLAY ONLY; arithmetic never leaves ints.
 */

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Asserts a value is a safe integer number of cents and returns it. */
export function assertCents(value: number, label = "cents"): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer number of cents, got: ${value}`);
  }
  return value;
}

/**
 * Converts a dollar amount (number, or string like "$1,234.56") to integer
 * cents, rounding half-up at the third decimal digit. Numbers are converted
 * through their decimal string representation so 10.005 → 1001, not the
 * float-drift answer (Math.round(10.005 * 100) === 1000).
 */
export function dollarsToCents(input: number | string): number {
  let text: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new MoneyError(`cannot convert non-finite number to cents: ${input}`);
    }
    // toString() is the shortest round-tripping decimal; scientific notation
    // (huge/tiny magnitudes) falls back to fixed notation.
    text = /e/i.test(String(input)) ? input.toFixed(6) : String(input);
  } else {
    text = input.trim();
  }

  const match = text.match(/^(-)?\$?\s*(\d{1,3}(?:,\d{3})*|\d+)?(?:\.(\d+))?$/);
  if (!match || (match[2] === undefined && match[3] === undefined)) {
    throw new MoneyError(`not a dollar amount: "${input}"`);
  }
  const sign = match[1] ? -1 : 1;
  const intPart = (match[2] ?? "0").replace(/,/g, "");
  const frac = match[3] ?? "";

  const centsFromFrac = Number((frac + "00").slice(0, 2));
  const roundUp = frac.length > 2 && Number(frac[2]) >= 5 ? 1 : 0;

  const cents = sign * (Number(intPart) * 100 + centsFromFrac + roundUp);
  return assertCents(cents, "converted cents");
}

/** Exact integer sum; every member and the total must be safe-integer cents. */
export function sumCents(values: number[]): number {
  let total = 0;
  for (const v of values) total += assertCents(v);
  return assertCents(total, "sum");
}

/**
 * Multiplies cents by a (possibly fractional) factor, e.g. a day rate by
 * 1.5 days, rounding the result to the nearest cent.
 */
export function mulCents(cents: number, factor: number): number {
  assertCents(cents);
  if (typeof factor !== "number" || !Number.isFinite(factor)) {
    throw new MoneyError(`factor must be a finite number, got: ${factor}`);
  }
  return assertCents(Math.round(cents * factor), "product");
}

/** Applies integer basis points: applyBps(10000, 825) === 825 (8.25%). */
export function applyBps(cents: number, bps: number): number {
  assertCents(cents);
  if (!Number.isSafeInteger(bps)) {
    throw new MoneyError(`bps must be an integer number of basis points, got: ${bps}`);
  }
  return assertCents(Math.round((cents * bps) / 10_000), "bps result");
}

/** Formats integer cents for display (defaults to en-US USD). */
export function formatCents(
  cents: number,
  opts: { currency?: string; locale?: string } = {}
): string {
  assertCents(cents);
  const { currency = "USD", locale = "en-US" } = opts;
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}

/**
 * Formats a DOLLAR amount for display, always with both cents digits.
 *
 * The defect this closes: `$${value.toLocaleString()}` drops a trailing zero,
 * so $1,247.50 rendered as "$1,247.5". That was invisible while every money
 * field truncated to whole dollars; it is visible the moment a producer can
 * actually type cents. Use this for any surface holding dollars; use
 * `formatCents` for integer-cents columns.
 */
export function formatDollars(
  dollars: number,
  opts: { currency?: string; locale?: string } = {}
): string {
  if (!Number.isFinite(dollars)) return "N/A";
  const { currency = "USD", locale = "en-US" } = opts;
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(dollars);
}

/**
 * Formats integer cents that may be absent. Null/undefined render as the
 * placeholder rather than "$0.00", so an unrecorded amount never reads as zero.
 */
export function formatCentsOrPlaceholder(
  cents: number | null | undefined,
  placeholder = "N/A",
  opts: { currency?: string; locale?: string } = {}
): string {
  if (cents === null || cents === undefined) return placeholder;
  return formatCents(cents, opts);
}

/**
 * Formats integer basis points as a percent string for DISPLAY ONLY.
 * 460 bps -> "4.6%", 2000 bps -> "20.0%". Never feed a bps value straight to
 * a percent label: that is the 100x class this helper exists to close.
 */
export function formatBps(bps: number, opts: { digits?: number } = {}): string {
  if (!Number.isFinite(bps)) {
    throw new MoneyError(`bps must be a finite number, got: ${bps}`);
  }
  const { digits = 1 } = opts;
  return `${(bps / 100).toFixed(digits)}%`;
}
