import Link from "next/link";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { FinanceOSPage, formatCents } from "@/components/admin/finance/FinancialOS";
import {
  default1099Year,
  load1099Report,
  parse1099Year,
  w9Label,
  type Payee1099Row,
} from "@/lib/tax-1099";
import { taxClassificationLabel } from "@/lib/tax-classification";
import { bulkW9SkipLabel, planBulkW9Requests } from "@/lib/w9-bulk";
import BulkW9Request from "./BulkW9Request";
import RequestOneW9 from "./RequestOneW9";

export const metadata = { title: "1099 prep · Production Engine" };

export const dynamic = "force-dynamic";

const W9_TONE: Record<Payee1099Row["w9"], string> = {
  on_file: "text-emerald-300",
  requested: "text-amber-300",
  missing: "text-red-300",
};

/** Where the payee's W-9 and tax classification are recorded. */
function recordHref(row: Payee1099Row): string {
  return row.payeeType === "vendor" ? `/app/vendors/${row.payeeId}` : `/app/crew/${row.payeeId}`;
}

/**
 * The plan key "Request a W-9" sends for, when this row can be asked right
 * here: missing a W-9, with an email. Crew with no contact record are linked
 * when sent. The button keeps its place as the row refreshes, so a failed
 * send stays on screen.
 */
function oneTargetKey(row: Payee1099Row): string | null {
  if (row.w9 !== "missing" || !row.email?.trim()) return null;
  if (row.payeeType === "vendor") return `vendor:${row.payeeId}`;
  return row.personId ? `person:${row.personId}` : `crew:${row.payeeId}`;
}

function PayeeRow({ row, year }: { row: Payee1099Row; year: number }) {
  const needsW9 = row.w9 !== "on_file";
  const oneTarget = oneTargetKey(row);
  return (
    <li className="border-b border-card-border py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="truncate text-sm text-white">{row.payeeName}</p>
          <p className="text-xs text-muted">
            {row.payeeType === "crew" ? "Crew" : "Vendor"} · {row.paymentCount}{" "}
            {row.paymentCount === 1 ? "payment" : "payments"}
            {row.cardOrAppCents > 0 ? ` · ${formatCents(row.cardOrAppCents)} by card or app, left off` : ""}
          </p>
          <p className="text-xs text-muted">{taxClassificationLabel(row.taxClassification)}</p>
        </div>
        <div className="text-right">
          <p className="text-sm tabular-nums text-white">{formatCents(row.reportableCents)}</p>
          <p className={`text-xs ${W9_TONE[row.w9]}`}>W-9 {w9Label(row.w9).toLowerCase()}</p>
        </div>
      </div>
      {row.overThreshold && !row.corporate ? (
        <div className="mt-1 flex flex-wrap gap-x-5">
          {oneTarget ? <RequestOneW9 year={year} targetKey={oneTarget} /> : null}
          {needsW9 && row.personId && !oneTarget ? (
            <Link
              href={`/app/people/${row.personId}/documents`}
              className="inline-flex min-h-11 items-center text-xs uppercase tracking-widest text-steel underline"
            >
              {row.w9 === "requested" ? "Chase the W-9" : "Request a W-9"}
            </Link>
          ) : null}
          {needsW9 || !row.taxClassification ? (
            <Link
              href={recordHref(row)}
              className="inline-flex min-h-11 items-center text-xs uppercase tracking-widest text-steel underline"
            >
              {row.payeeType === "vendor" && needsW9 && !oneTarget ? "Request a W-9" : "Record the W-9"}
            </Link>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

async function Tax1099Page({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const year = parse1099Year(sp.year);
  const report = await load1099Report(year);
  const over = report.rows.filter((row) => row.overThreshold && !row.corporate);
  const corporate = report.rows.filter((row) => row.overThreshold && row.corporate);
  const under = report.rows.filter((row) => !row.overThreshold);
  const bulkPlan = planBulkW9Requests(report.rows);
  const latest = Math.max(default1099Year(), new Date().getUTCFullYear());
  const years = [latest, latest - 1, latest - 2];

  return (
    <FinanceOSPage
      active="tax"
      title="1099 prep"
      summary={`Who you paid in ${year}, and who crosses the ${formatCents(report.thresholdCents)} 1099-NEC line. 1099-NECs are due to payees and the IRS by January 31. This is the list to file from, not the filing.`}
      headerAction={
        <a
          href={`/api/finance/1099?year=${year}`}
          className="inline-flex min-h-11 items-center border border-card-border px-4 text-xs uppercase tracking-widest text-steel hover:text-white"
        >
          Download CSV
        </a>
      }
    >
      <nav aria-label="Tax year" className="flex gap-4">
        {years.map((option) =>
          option === year ? (
            <span key={option} aria-current="page" className="inline-flex min-h-11 items-center text-sm text-white underline">
              {option}
            </span>
          ) : (
            <Link key={option} href={`/app/financials/1099?year=${option}`} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-steel">
              {option}
            </Link>
          ),
        )}
      </nav>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="border border-card-border p-4">
          <p className="text-[10px] uppercase tracking-widest text-muted">Payees to file</p>
          <p className="mt-1 text-2xl tabular-nums text-white">{report.reportableCount}</p>
        </div>
        <div className="border border-card-border p-4">
          <p className="text-[10px] uppercase tracking-widest text-muted">Reportable total</p>
          <p className="mt-1 text-2xl tabular-nums text-white">{formatCents(report.reportableTotalCents)}</p>
        </div>
        <div className="border border-card-border p-4">
          <p className="text-[10px] uppercase tracking-widest text-muted">Missing a W-9</p>
          <p className={`mt-1 text-2xl tabular-nums ${report.missingW9Count > 0 ? "text-red-300" : "text-white"}`}>
            {report.missingW9Count}
          </p>
        </div>
      </section>

      <BulkW9Request
        year={year}
        recipients={bulkPlan.recipients.map((recipient) => recipient.name)}
        skipped={bulkPlan.skipped.map((skip) => ({ name: skip.name, reason: bulkW9SkipLabel(skip.reason) }))}
      />

      {report.unreadable.length > 0 ? (
        <section className="border border-amber-300/40 p-4">
          <h2 className="text-xs uppercase tracking-widest text-amber-300">
            Not counted ({report.unreadable.length})
          </h2>
          <p className="mt-1 text-xs text-muted">
            These payments are marked paid but could not be counted. Fix them and they join the totals.
          </p>
          <ul className="mt-2 space-y-1 text-sm text-white/80">
            {report.unreadable.map((item, index) => (
              <li key={`${item.payeeName}-${index}`}>
                {item.payeeName}: {item.reason}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="text-xs uppercase tracking-widest text-white">
          At or over {formatCents(report.thresholdCents)} ({over.length})
        </h2>
        {over.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            No one crossed the line in {year}. Paid crew invoices and paid vendor bills count here once they carry a paid date.
          </p>
        ) : (
          <ul className="mt-2">
            {over.map((row) => (
              <PayeeRow key={`${row.payeeType}:${row.payeeId}`} row={row} year={year} />
            ))}
          </ul>
        )}
      </section>

      {corporate.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-xs uppercase tracking-widest text-muted">
            Corporations, usually no 1099 ({corporate.length})
          </summary>
          <p className="text-xs leading-relaxed text-muted">
            Over the line, but their W-9 says corporation or an LLC taxed as one. Payments to an attorney are the usual exception and are reported even to a corporation.
          </p>
          <ul>
            {corporate.map((row) => (
              <PayeeRow key={`${row.payeeType}:${row.payeeId}`} row={row} year={year} />
            ))}
          </ul>
        </details>
      ) : null}

      {under.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-xs uppercase tracking-widest text-muted">
            Under the line ({under.length})
          </summary>
          <ul>
            {under.map((row) => (
              <PayeeRow key={`${row.payeeType}:${row.payeeId}`} row={row} year={year} />
            ))}
          </ul>
        </details>
      ) : null}

      <p className="text-xs leading-relaxed text-muted">
        Card and payment-app payments (PayPal, Venmo) are left off: the card company or the app reports them on a 1099-K.
        Totals are what was paid, reimbursements included. Confirm the list with whoever files your 1099s.
      </p>
    </FinanceOSPage>
  );
}

export default async function Tax1099PageScoped(props: { searchParams: Promise<{ year?: string }> }) {
  const rendered = await runPageInTenantScope(() => Tax1099Page(props));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
