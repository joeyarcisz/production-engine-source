/**
 * The screens that really create a money record, one per row of the Money
 * page's "Record money" sheet. A plain module on purpose: the server page
 * reads each href to decide access, and a server component cannot read a
 * plain object exported from a "use client" file.
 */

export type MoneyRouteKey = "clientInvoice" | "crewInvoice" | "vendorBill" | "purchaseOrder";

export const MONEY_ROUTES: Record<
  MoneyRouteKey,
  { href: string; name: string; detail: string; label: string }
> = {
  clientInvoice: {
    href: "/app/documents/new?template=client-invoice",
    name: "Bill a client",
    detail: "Create a client invoice at any point in a project and send it when you are ready. It shows under Invoices.",
    label: "New invoice",
  },
  crewInvoice: {
    href: "/app/documents/new?template=crew-invoice",
    name: "Pay crew",
    detail: "Raise a crew invoice for someone's days. Picking the project fills in the work dates. It shows under Crew pay.",
    label: "Crew invoice",
  },
  vendorBill: {
    href: "/app/vendors/invoices",
    name: "A vendor sent a bill",
    detail: "Log the bill with its amount and due date. It queues under Vendors and spending until it is paid.",
    label: "Log a bill",
  },
  purchaseOrder: {
    href: "/app/vendors/purchase-orders",
    name: "Commit to a vendor",
    detail: "Issue a purchase order before the work starts, so the spend is on the books before the bill arrives.",
    label: "Issue a PO",
  },
};
