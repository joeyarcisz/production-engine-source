import type {
  VendorCommitmentStatus,
  VendorPaymentState,
  VendorQuoteStatus,
} from "@prisma/client";

const QUOTE_TRANSITIONS: Record<VendorQuoteStatus, VendorQuoteStatus[]> = {
  draft: ["open", "rejected"],
  open: ["accepted", "rejected", "expired"],
  accepted: ["converted"],
  converted: [],
  rejected: [],
  expired: [],
};

export const canTransitionQuote = (
  from: VendorQuoteStatus,
  to: VendorQuoteStatus,
) => QUOTE_TRANSITIONS[from].includes(to);

const COMMITMENT_TRANSITIONS: Record<
  VendorCommitmentStatus,
  VendorCommitmentStatus[]
> = {
  // Nothing writes `proposed` today: creation defaults to `booked` and no
  // transition enters it. The state is kept because rows may already hold it,
  // and because a commitment offered to a vendor but not yet confirmed is a
  // real distinction for a producer. Leaving it reachable-outward means such a
  // row can still be booked or cancelled instead of being stuck.
  proposed: ["booked", "cancelled"],
  booked: ["active", "cancelled"],
  active: ["fulfilled", "cancelled"],
  fulfilled: [],
  cancelled: [],
};
const PAYMENT_TRANSITIONS: Record<VendorPaymentState, VendorPaymentState[]> = {
  pending: ["scheduled", "paid", "disputed", "voided"],
  scheduled: ["paid", "disputed", "voided"],
  disputed: ["pending", "paid", "voided"],
  paid: [],
  voided: [],
};
export const canTransitionCommitment = (
  from: VendorCommitmentStatus,
  to: VendorCommitmentStatus,
) => from === to || COMMITMENT_TRANSITIONS[from].includes(to);
export const canTransitionVendorPayment = (
  from: VendorPaymentState,
  to: VendorPaymentState,
) => from === to || PAYMENT_TRANSITIONS[from].includes(to);

// The moves a payment can legally make from where it stands, in table order.
//
// The record page reads this to decide which buttons to draw, so the control a
// producer is offered and the transition the route will accept come from the
// same table. A UI that invented its own ladder could offer a button that the
// API answers with 409, which reads as a broken page rather than an illegal
// move. Terminal states return an empty list and the panel renders nothing.
export const nextVendorPaymentStates = (
  from: VendorPaymentState,
): readonly VendorPaymentState[] => PAYMENT_TRANSITIONS[from];

// PurchaseOrder.status is a plain string column (not a Prisma enum). Cancel is
// the only transition this build writes; issued/partially_invoiced can still
// release the vendor's authorization, fully_invoiced cannot (nothing left to
// release), and cancelled is terminal.
export type PurchaseOrderStatus =
  "issued" | "partially_invoiced" | "fully_invoiced" | "cancelled";
const PURCHASE_ORDER_TRANSITIONS: Record<
  PurchaseOrderStatus,
  PurchaseOrderStatus[]
> = {
  issued: ["partially_invoiced", "fully_invoiced", "cancelled"],
  partially_invoiced: ["fully_invoiced", "cancelled"],
  fully_invoiced: [],
  cancelled: [],
};
export const canTransitionPurchaseOrder = (
  from: string,
  to: PurchaseOrderStatus,
) =>
  from === to ||
  (Object.prototype.hasOwnProperty.call(PURCHASE_ORDER_TRANSITIONS, from) &&
    PURCHASE_ORDER_TRANSITIONS[from as PurchaseOrderStatus].includes(to));
