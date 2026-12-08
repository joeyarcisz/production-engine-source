import { INVOICE_STATUS_META } from "@/lib/invoice-display";
import type { ClientInvoiceDisplayStatus } from "@/lib/invoice-display";

/**
 * Thin outline status pill for a client invoice. Mirrors the contacts
 * role-pill treatment (components/admin/StageTag): mostly monochrome, with the
 * text color carrying the one semantic accent. Renders forest green for paid
 * and muted brick for overdue inside the paper surfaces.
 */
export default function InvoiceStatusTag({
  status,
}: {
  status: ClientInvoiceDisplayStatus;
}) {
  const meta = INVOICE_STATUS_META[status];
  return (
    <span
      className={`inline-block text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm ${meta.pillClass}`}
    >
      {meta.label}
    </span>
  );
}
