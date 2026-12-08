import type { PayrollCloseoutState, VendorCloseoutState } from "@prisma/client";

/**
 * Vendor closeout is NOT terminal at `closed`, the KB explicitly permits a
 * post-wrap invoice arriving after wrap and requires a `reopened` path back
 * into reconciliation. Payroll closeout IS terminal at `closed` because
 * once payroll is issued and reconciled it is contractually final.
 */
const VENDOR_FORWARD: Record<VendorCloseoutState, VendorCloseoutState[]> = {
  open: ["reconciled", "reopened"],
  reconciled: ["closed", "reopened"],
  closed: ["reopened"],
  reopened: ["reconciled", "closed"],
};

export function canTransitionVendorCloseout(
  from: VendorCloseoutState,
  to: VendorCloseoutState,
): boolean {
  return VENDOR_FORWARD[from]?.includes(to) ?? false;
}

const PAYROLL_FORWARD: Record<PayrollCloseoutState, PayrollCloseoutState[]> = {
  open: ["timecards_final"],
  timecards_final: ["payroll_issued"],
  payroll_issued: ["closed"],
  closed: [],
};

export function canTransitionPayrollCloseout(
  from: PayrollCloseoutState,
  to: PayrollCloseoutState,
): boolean {
  return PAYROLL_FORWARD[from]?.includes(to) ?? false;
}

export function isVendorCloseoutTerminal(s: VendorCloseoutState): boolean {
  return s === "closed";
}

export function isPayrollCloseoutTerminal(s: PayrollCloseoutState): boolean {
  return s === "closed";
}
