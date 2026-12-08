import Link from "next/link";
import type { ReactNode } from "react";
import CockpitSubnav from "./CockpitSubnav";

/**
 * Card-pattern equivalents of the FinanceOS layout components. Same data
 * shapes (FinanceOperation, FinanceRecordRow, FinanceSignal) so pages can
 * migrate by changing imports. Built for the Financials overview on the same
 * centered paper surface as the Sales Force work area.
 *
 * FinancialOS.tsx stays in place for vendor and project-finance routes
 * that have not been migrated yet.
 */

type Tone = "neutral" | "good" | "watch" | "danger";

const outerPaperClasses =
  "mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6 lg:py-10";
const centeredSectionClasses = "mx-auto max-w-3xl border-t border-card-border pt-4";
const compactEmptySectionClasses =
  "mx-auto max-w-3xl border-y border-card-border py-3";
const recordCardClasses =
  "border border-card-border bg-black/20 p-4 text-sm text-white/75 sm:p-5";

export interface FinanceOperation {
  title: string;
  detail: string;
  href: string;
  meta?: string;
}

export interface FinanceRecordRow {
  title: string;
  detail?: string;
  status?: string;
  amount?: string;
  href?: string;
  meta?: string;
  tone?: Tone;
}

export interface FinanceSignal {
  label: string;
  value: string;
  detail?: string;
  tone?: Tone;
}

function toneText(tone: Tone = "neutral"): string {
  switch (tone) {
    case "good":
      return "text-green-300";
    case "watch":
      return "text-amber-300";
    case "danger":
      return "text-red-300";
    default:
      return "text-steel";
  }
}

export function formatDollars(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(value)).toLocaleString()}`;
}

export function formatCents(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  return `${sign}$${Math.abs(dollars).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function percent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

export function FinanceCardPage({
  active,
  title,
  summary,
  children,
  headerAction,
}: {
  active: Parameters<typeof CockpitSubnav>[0]["active"];
  title: string;
  summary?: string;
  children: ReactNode;
  headerAction?: ReactNode;
}) {
  return (
    <div className="money-paper">
      <div className={outerPaperClasses}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            {title}
            </h1>
            {summary ? (
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-chrome">
                {summary}
              </p>
            ) : null}
          </div>
          {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
        </header>

        <CockpitSubnav active={active} />

        <div className="space-y-5">{children}</div>
      </div>
    </div>
  );
}

function SectionTitle({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-white">
          {title}
        </h2>
        {detail ? (
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-chrome">
            {detail}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function FinanceCardOperationDirectory({
  title = "Financial operations",
  rows,
}: {
  title?: string;
  rows: FinanceOperation[];
}) {
  return (
    <section className={centeredSectionClasses}>
      <SectionTitle title={title} />
      <ul className="mt-4 grid gap-3">
        {rows.map((row) => (
          <li key={row.title}>
            <Link
              href={row.href}
              className="block"
            >
              <article className={`${recordCardClasses} grid gap-2 sm:grid-cols-[minmax(10rem,0.55fr)_1fr_auto] sm:items-center`}>
                <span className="font-medium text-white">{row.title}</span>
                <span className="text-muted">{row.detail}</span>
                {row.meta ? (
                  <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
                    {row.meta}
                  </span>
                ) : null}
              </article>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FinanceCardRecordTable({
  title,
  detail,
  action,
  rows,
  emptyLabel,
  collapsed = false,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  rows: FinanceRecordRow[];
  /**
   * What to say when there are no rows. REQUIRED, because the alternative
   * shipped: this component used to `void emptyLabel` and `return null`, so on
   * a brand-new workspace /app/financials rendered its heading and then three
   * tables that silently did not exist. A collapsing section still owes the
   * reader a sentence.
   */
  emptyLabel: string;
  /**
   * Render the populated table behind a closed disclosure. For a section that
   * is housekeeping rather than an answer: Setup is 258px of data-source
   * chores on a page whose question is "how is my money", and it pushed the
   * page past the fold on its own. The heading and its standfirst stay
   * visible, so the section still says what it holds.
   */
  collapsed?: boolean;
}) {
  // NO-DASHBOARD-THEATER Rule 1: an empty section collapses to a compact strip,
  // never a full card. It keeps its heading and its action link, because the
  // action is the next step for the producer who has nothing here yet.
  if (rows.length === 0) {
    return (
      <section className={compactEmptySectionClasses}>
        <SectionTitle title={title} action={action} />
        <p className="mt-2 text-xs leading-relaxed text-muted">{emptyLabel}</p>
      </section>
    );
  }

  const body = (
      <div className="mt-4 grid gap-3">
        {rows.map((row, index) => {
          const card = (
            <article className={recordCardClasses}>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_8rem_7rem] lg:items-start">
                <div className="min-w-0">
                  <h3 className="break-words font-semibold text-white">
                    {row.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    {row.detail ?? "No additional detail"}
                  </p>
                  {row.meta ? (
                    <div className="mt-3 text-[10px] uppercase tracking-widest text-muted">
                      {row.meta}
                    </div>
                  ) : null}
                </div>
                {row.status ? (
                  <span
                    className={`inline-flex min-h-9 items-center justify-center border border-white/15 px-3 py-2 text-center text-[10px] uppercase tracking-widest ${toneText(row.tone)}`}
                  >
                    {row.status}
                  </span>
                ) : (
                  <span aria-hidden="true" />
                )}
                {row.amount ? (
                  <span className="text-left text-sm font-semibold tabular-nums text-steel lg:text-right">
                    {row.amount}
                  </span>
                ) : (
                  <span aria-hidden="true" />
                )}
              </div>

              <div className="mt-4 border-t border-card-border/70 pt-3 text-[10px] uppercase tracking-widest text-muted">
                Details
              </div>
            </article>
          );

          return row.href ? (
            <Link
              key={`${row.title}-${index}`}
              href={row.href}
              className="block"
            >
              {card}
            </Link>
          ) : (
            <div key={`${row.title}-${index}`}>{card}</div>
          );
        })}
      </div>
  );

  if (collapsed) {
    return (
      <section className={centeredSectionClasses}>
        <details className="paper-disclosure">
          <summary>
            <SectionTitle title={title} detail={detail} action={action} />
          </summary>
          {body}
        </details>
      </section>
    );
  }

  return (
    <section className={centeredSectionClasses}>
      <SectionTitle title={title} detail={detail} action={action} />
      {body}
    </section>
  );
}

export function FinanceCardSignalStrip({
  items,
  title = "Signals",
  detail,
  action,
}: {
  items: FinanceSignal[];
  title?: string;
  detail?: string;
  action?: ReactNode;
}) {
  if (items.length === 0) return null;

  return (
    <section className="border-y border-card-border py-3">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          {title}
        </p>
        {action}
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
              {item.label}
            </dt>
            <dd
              className={`mt-1 font-[family-name:var(--font-heading)] text-xl font-bold tabular-nums ${toneText(item.tone)}`}
            >
              {item.value}
            </dd>
            {item.detail ? (
              <dd className="text-muted text-xs mt-0.5">{item.detail}</dd>
            ) : null}
          </div>
        ))}
      </dl>
      {detail ? <p className="mt-3 text-xs text-muted">{detail}</p> : null}
    </section>
  );
}

export function QuietLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
    >
      {children}
    </Link>
  );
}
