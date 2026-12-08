import type { ClientInvoiceStatus } from "@prisma/client";

const TRANSITIONS: Record<ClientInvoiceStatus, ClientInvoiceStatus[]> = {
  // Paid is derived only from the append-only receipt ledger. A lifecycle
  // patch may issue/void an invoice, but it cannot manufacture cash.
  draft: ["sent", "void"],
  sent: ["overdue", "void"],
  overdue: ["sent", "void"],
  paid: [],
  void: [],
};

export function canTransitionClientInvoice(from: ClientInvoiceStatus, to: ClientInvoiceStatus) {
  return from === to || TRANSITIONS[from].includes(to);
}

export function canEditClientInvoiceTerms({
  status,
  billingMilestoneKey,
  paymentCount,
}: {
  status: ClientInvoiceStatus;
  billingMilestoneKey: string | null;
  paymentCount: number;
}) {
  return (
    status === "draft" &&
    billingMilestoneKey === null &&
    paymentCount === 0
  );
}

export function lifecycleTimestamps(status: ClientInvoiceStatus, at = new Date()) {
  if (status === "sent") return { status, issuedAt: at };
  if (status === "paid") return { status, paidAt: at };
  if (status === "void") return { status, voidedAt: at };
  return { status };
}
