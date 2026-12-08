/**
 * The one reader of a crew invoice's amount.
 *
 * The amount lives inside the linked Document's `formData` JSON, so a template
 * field rename silently changes the shape. Every caller shares this module
 * rather than keeping its own key cascade, the same way `lib/estimate-line-math`
 * is the single owner of estimate line rounding.
 */

/** Parse a form value that may arrive as a number or a "$1,234.56" string. */
function numeric(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[$,]/g, "").trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** True when the value is a number or a string that parses to a finite number. */
function isReadable(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") {
    const text = value.replace(/[$,]/g, "").trim();
    return text !== "" && Number.isFinite(Number(text));
  }
  return false;
}

/** Keys that already store integer cents (the `*Cents Int` convention). */
const CREW_CENTS_KEYS = ["totalCents", "amountCents"] as const;

/**
 * Keys that store dollars-with-cents. `totalPayment` is the crew-invoice
 * template's own "Total Payment" currency field and is the key every live crew
 * invoice uses; the rest are tolerated legacy shapes.
 */
const CREW_DOLLAR_KEYS = ["totalPayment", "totalDue", "total", "amount"] as const;

/** Keys the template sums into a total when no explicit total was entered. */
const CREW_COMPONENT_KEYS = [
  "daysWorked",
  "dayRate",
  "kitFee",
  "overtimeAmount",
  "perDiemTotal",
  "mileageReimbursement",
  "reimbursements",
] as const;

export interface CrewAmountResolution {
  cents: number;
  /** True when a known key actually held a readable number. */
  resolved: boolean;
  /** Which shape the amount came from, or null when nothing was readable. */
  sourceKey: string | null;
}

/**
 * Read a crew invoice amount and say plainly whether it could be read.
 *
 * Returning an explicit `resolved` flag rather than collapsing to 0 is the
 * point. An unreadable amount is a defect to surface, not a row to drop: the
 * previous behaviour dropped the row and reported $0.00 owed while crew went
 * unpaid. Donor: GLM Admin 480206e5.
 */
export function resolveCrewInvoiceCents(formData: unknown): CrewAmountResolution {
  const fd =
    formData && typeof formData === "object" && !Array.isArray(formData)
      ? (formData as Record<string, unknown>)
      : null;
  if (!fd) return { cents: 0, resolved: false, sourceKey: null };

  for (const key of CREW_CENTS_KEYS) {
    if (isReadable(fd[key])) {
      return { cents: Math.round(numeric(fd[key])), resolved: true, sourceKey: key };
    }
  }
  for (const key of CREW_DOLLAR_KEYS) {
    if (isReadable(fd[key])) {
      // Quantize to cents first, then to an integer, so client and server
      // rounding land on the same number.
      return {
        cents: Math.round(numeric(fd[key]) * 100),
        resolved: true,
        sourceKey: key,
      };
    }
  }
  if (CREW_COMPONENT_KEYS.some((key) => isReadable(fd[key]))) {
    return {
      cents: crewInvoiceAmountCents(fd),
      resolved: true,
      sourceKey: "components",
    };
  }
  return { cents: 0, resolved: false, sourceKey: null };
}

/** Input is document form data in dollars; return cents at the native Money boundary. */
export function crewInvoiceAmountCents(formData: Record<string, unknown>): number {
  const explicit = numeric(formData.totalPayment);
  const dollars =
    explicit > 0
      ? explicit
      : numeric(formData.daysWorked) *
          (numeric(formData.dayRate) + numeric(formData.kitFee)) +
        numeric(formData.overtimeAmount) +
        numeric(formData.perDiemTotal) +
        numeric(formData.mileageReimbursement) +
        numeric(formData.reimbursements);
  return Math.round(dollars * 100);
}
