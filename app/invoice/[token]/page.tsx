import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicPayView } from "@/lib/client-invoice-pay";
import { resolveClientInvoicePayToken } from "@/lib/public-tokens";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";
import { BrandMark } from "@/components/shared/BrandMark";
import PayButton from "./PayButton";

/**
 * Where a client pays a deposit.
 *
 * The paper palette of the other client-facing surfaces, because this page and
 * the estimate options page are the same document to the person reading them:
 * one approves the work, the other pays for it, and a client who approved on
 * cream paper and then landed on the dark workspace chrome would reasonably
 * wonder whose site they had been sent to with their card.
 *
 * Every refusal renders as a full page with the amount still visible. The
 * failure mode being avoided is a client who follows a lapsed link, sees only
 * "this link is not active", and cannot tell whether they owe money, already
 * paid, or are being phished. The number and the invoice reference stay on
 * screen in every state; only the button goes away.
 */

const PAPER = "#dcd6c8";
const PAPER_HI = "#eae3d2";
const LINEN = "#c8bfab";
const ASH = "#8a8170";
const IRON = "#5c5446";
const GRAPHITE = "#2a2722";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveClientInvoicePayToken(token);
  if (!resolved) {
    return {
      title: "Invoice Payment | Production Engine",
      description: "Pay a production invoice.",
      robots: { index: false, follow: false },
    };
  }
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return {
    ...brandPageMetadata(brand, "Invoice Payment"),
    description: "Pay a production invoice.",
    robots: { index: false, follow: false },
  };
}

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

/** A due date is a DATE the producer typed, so it prints in UTC, not local. */
function dueDay(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export default async function InvoicePayPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const query = (await searchParams) ?? {};
  const justPaid = query.paid === "1";

  const resolved = await resolveClientInvoicePayToken(token);
  if (!resolved) notFound();

  const view = await withTenant({ tenantId: resolved.tenantId }, () =>
    loadPublicPayView(resolved.invoiceId),
  );
  if (!view) notFound();

  const outstanding = Math.max(0, view.totalCents - view.paidCents);
  const due = dueDay(view.dueAt);
  const heading = view.isDeposit ? "Deposit request" : "Invoice";

  return (
    <main
      className="min-h-screen w-full px-6 py-16"
      style={{ backgroundColor: PAPER, color: GRAPHITE }}
    >
      <div className="mx-auto w-full max-w-xl">
        <BrandMark
          companyName={view.companyName}
          logoUrl={view.logoUrl}
          accentColor={view.accentColor}
          size={28}
          rule
        />
        <h1 className="mt-4 text-2xl font-bold" style={{ color: GRAPHITE }}>
          {heading}
        </h1>
        <p className="mt-1 text-sm" style={{ color: IRON }}>
          {view.projectName} · {view.invoiceNumber}
        </p>

        <div
          className="mt-8 border p-6"
          style={{ backgroundColor: PAPER_HI, borderColor: LINEN }}
        >
          <p
            className="text-[10px] font-semibold uppercase tracking-[0.2em]"
            style={{ color: ASH }}
          >
            Amount due
          </p>
          <p className="mt-1 text-4xl font-bold tabular-nums" style={{ color: GRAPHITE }}>
            {money(outstanding, view.currency)}
          </p>

          {view.paidCents > 0 && outstanding > 0 ? (
            <p className="mt-2 text-xs" style={{ color: IRON }}>
              {money(view.paidCents, view.currency)} of{" "}
              {money(view.totalCents, view.currency)} already received.
            </p>
          ) : null}

          {view.memo ? (
            <p className="mt-4 text-sm" style={{ color: IRON }}>
              {view.memo}
            </p>
          ) : null}

          {due ? (
            <p className="mt-2 text-xs" style={{ color: ASH }}>
              Due {due}
            </p>
          ) : null}
        </div>

        {justPaid ? (
          <p
            className="mt-6 border px-4 py-3 text-sm"
            style={{ borderColor: LINEN, backgroundColor: PAPER_HI, color: IRON }}
          >
            Thank you. Your payment went through. Stripe has emailed you a
            receipt, and this page updates once the payment settles, which is
            usually immediate but can take a moment.
          </p>
        ) : null}

        {view.decision.payable ? (
          <>
            <PayButton
              token={token}
              label={`Pay ${money(view.decision.amountDueCents, view.currency)} by card`}
              style={{ background: GRAPHITE, color: PAPER_HI, muted: ASH }}
            />
            <p className="mt-3 text-center text-[11px]" style={{ color: ASH }}>
              Payment is processed by Stripe. Card details are entered on
              Stripe&apos;s page and are never seen by {view.companyName} or by
              Production Engine.
            </p>
          </>
        ) : (
          <p
            className="mt-6 border px-4 py-3 text-sm"
            style={{ borderColor: LINEN, backgroundColor: PAPER_HI, color: IRON }}
          >
            {view.decision.clientMessage}
          </p>
        )}
      </div>
    </main>
  );
}
