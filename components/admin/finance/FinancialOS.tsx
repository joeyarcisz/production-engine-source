import Link from "next/link";
import type { ReactNode } from "react";
import CockpitSubnav from "./CockpitSubnav";

export type Tone = "neutral" | "good" | "watch" | "danger";

export interface AttentionItem {
  title: string;
  detail: string;
  tone?: Tone;
  href?: string;
  meta?: string;
}

export interface TimelineItem {
  label: string;
  title: string;
  detail: string;
  amount?: string;
  tone?: Tone;
  href?: string;
}

export interface TimelineGroup {
  label: string;
  items: TimelineItem[];
}

export interface OperatingRow {
  title: string;
  detail: string;
  state: string;
  value?: string;
  tone?: Tone;
  href?: string;
  meta?: string;
}

export interface InlineMetric {
  label: string;
  value: string;
  tone?: Tone;
}

const labelClasses =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";
const outerPaperClasses =
  "mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6 lg:py-10";
const centeredSectionClasses = "mx-auto max-w-3xl border-t border-card-border pt-4";
const compactEmptySectionClasses =
  "mx-auto max-w-3xl border-y border-card-border py-3";
const recordCardClasses =
  "border border-card-border bg-black/20 p-4 text-sm text-white/75 sm:p-5";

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

function toneDot(tone: Tone = "neutral"): string {
  switch (tone) {
    case "good":
      return "bg-green-300";
    case "watch":
      return "bg-amber-300";
    case "danger":
      return "bg-red-300";
    default:
      return "bg-muted";
  }
}

function rowClasses(): string {
  // Status tone appears only on the status pill/text within the row, never
  // on the row background or border. No other admin table tints rows.
  return "border-card-border bg-black/20 text-white/75";
}

export function formatDollars(value: number): string {
  // Defense in depth: never render "$NaN" when an upstream calc went bad.
  if (!Number.isFinite(value)) return "$0";
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(value)).toLocaleString()}`;
}

export function formatCents(cents: number): string {
  // Defense in depth: never render "$NaN" when an upstream calc went bad.
  if (!Number.isFinite(cents)) return "$0.00";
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

export function FinanceOSPage({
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
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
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

export function StatusNarrative({
  label = "Money status",
  title,
  body,
  detail,
  metrics = [],
}: {
  label?: string;
  title: string;
  body?: string;
  detail?: string;
  metrics?: InlineMetric[];
}) {
  body ??= detail;
  const hasBody = typeof body === "string" && body.trim().length > 0;
  const hasMetrics = metrics.length > 0;

  // Tight h1 line when there is nothing else to render below it.
  if (!hasBody && !hasMetrics) {
    return (
      <section className={centeredSectionClasses}>
        <p className={labelClasses}>{label}</p>
        <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          {title}
        </h2>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl border-y border-card-border py-4">
      {hasBody ? <p className={labelClasses}>{label}</p> : null}
      <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            {title}
          </h1>
          {hasBody ? (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-chrome">{body}</p>
          ) : null}
        </div>
        {hasMetrics && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:justify-end">
            {metrics.map((metric) => (
              <div key={`${metric.label}-${metric.value}`} className="min-w-[120px]">
                <dt className="text-[10px] uppercase tracking-widest text-muted">{metric.label}</dt>
                <dd className={`mt-1 font-[family-name:var(--font-heading)] text-lg tabular-nums ${toneText(metric.tone)}`}>
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

export interface FinanceOperation {
  title: string;
  detail: string;
  href: string;
  meta?: string;
}

export function FinanceOperationDirectory({
  title = "Things to do",
  rows,
}: {
  title?: string;
  rows: FinanceOperation[];
}) {
  return (
    <section className={centeredSectionClasses}>
      <SectionHeader label="Money" title={title} />
      <div className="mt-4 grid gap-3">
        {rows.map((row) => (
          <Link
            key={row.title}
            href={row.href}
            className="block"
          >
            <article
              className={`${recordCardClasses} grid gap-2 sm:grid-cols-[minmax(10rem,0.55fr)_1fr_auto] sm:items-center`}
            >
              <span className="font-medium text-white">{row.title}</span>
              <span className="text-muted">{row.detail}</span>
              {row.meta ? <span className={labelClasses}>{row.meta}</span> : null}
            </article>
          </Link>
        ))}
      </div>
    </section>
  );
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

export function FinanceRecordTable({
  title,
  detail,
  action,
  rows,
  emptyLabel,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  rows: FinanceRecordRow[];
  emptyLabel: string;
}) {
  return (
    <section className={centeredSectionClasses}>
      <SectionHeader label="Records" title={title} detail={detail} action={action} />
      {rows.length > 0 ? (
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
                  <span
                    className={`inline-flex min-h-9 items-center justify-center border border-white/15 px-3 py-2 text-center text-[10px] uppercase tracking-widest ${toneText(row.tone)}`}
                  >
                    {row.status ?? "Open"}
                  </span>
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
      ) : (
        <p className="mt-3 text-sm text-muted">{emptyLabel}</p>
      )}
    </section>
  );
}

export interface FinanceSignal {
  label: string;
  value: string;
  detail?: string;
  tone?: Tone;
}

export function FinanceSignalStrip({ items }: { items: FinanceSignal[] }) {
  if (items.length === 0) return null;

  return (
    <section className="border-y border-card-border py-3">
      <dl className="flex flex-col gap-3 text-sm md:flex-row md:flex-wrap md:items-center">
        {items.map((item) => (
          <div key={item.label} className="flex min-w-0 items-baseline gap-2">
            <dt className={labelClasses}>{item.label}</dt>
            <dd className={`font-medium tabular-nums ${toneText(item.tone)}`}>{item.value}</dd>
            {item.detail ? <dd className="text-muted">{item.detail}</dd> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The empty state every collapsing section shares.
 *
 * `emptyTitle` says WHAT is empty. `emptyDetail` says why the section exists
 * and what puts a row in it. Both render. The detail line used to be accepted
 * and thrown away (`void emptyDetail`), which cost /app/financials four written
 * explanations on exactly the screen that needed them most: a brand-new
 * workspace, where every section is empty and the producer has no other way to
 * learn what the page is for.
 *
 * Both props are REQUIRED. A section that can collapse to a bare heading is the
 * defect; the type is what stops it coming back.
 */
function EmptySection({
  title,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  emptyTitle: string;
  emptyDetail: string;
}) {
  // NO-DASHBOARD-THEATER Rule 1: empty sections collapse to a compact strip,
  // not a full card AND not nothing (an all-empty page must never render blank).
  return (
    <section className={compactEmptySectionClasses}>
      <p className={labelClasses}>{title}</p>
      <p className="mt-2 text-sm text-steel">{emptyTitle}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{emptyDetail}</p>
    </section>
  );
}

export function AttentionQueue({
  title = "Needs attention",
  items,
  emptyTitle,
  emptyDetail,
}: {
  title?: string;
  items: AttentionItem[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  if (items.length === 0) {
    return (
      <EmptySection
        title={title}
        emptyTitle={emptyTitle}
        emptyDetail={emptyDetail}
      />
    );
  }

  return (
    <section className={centeredSectionClasses}>
      <p className={labelClasses}>{title}</p>
      <div className="mt-4 grid gap-3">
        {items.map((item) => (
          <LinkedRow
            key={`${item.title}-${item.detail}`}
            href={item.href}
            className={`${recordCardClasses} group grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center`}
          >
            <div className="flex min-w-0 gap-3">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${toneDot(item.tone)}`} />
              <div className="min-w-0">
                <p className={`text-sm ${toneText(item.tone)}`}>{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{item.detail}</p>
              </div>
            </div>
            {item.meta && (
              <span className="text-[10px] uppercase tracking-widest text-muted group-hover:text-steel">
                {item.meta}
              </span>
            )}
          </LinkedRow>
        ))}
      </div>
    </section>
  );
}

export function TimelineStream({
  title,
  groups,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  groups: TimelineGroup[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  const visibleGroups = groups.filter((group) => group.items.length > 0);

  if (visibleGroups.length === 0) {
    return (
      <EmptySection
        title={title}
        emptyTitle={emptyTitle}
        emptyDetail={emptyDetail}
      />
    );
  }

  return (
    <section className={centeredSectionClasses}>
      <p className={labelClasses}>{title}</p>
      <div className="mt-4 space-y-5">
        {visibleGroups.map((group) => (
          <div key={group.label} className="grid gap-3 md:grid-cols-[104px_minmax(0,1fr)]">
            <p className="pt-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {group.label}
            </p>
            <div className="grid gap-3">
              {group.items.map((item) => (
                <LinkedRow
                  key={`${group.label}-${item.label}-${item.title}`}
                  href={item.href}
                  className={`${recordCardClasses} group grid gap-2 sm:grid-cols-[88px_minmax(0,1fr)_auto] sm:items-center`}
                >
                  <span className={`text-[10px] uppercase tracking-widest ${toneText(item.tone)}`}>
                    {item.label}
                  </span>
                  <span>
                    <span className="block text-sm text-steel">{item.title}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted">{item.detail}</span>
                  </span>
                  {item.amount && (
                    <span className={`text-right text-sm tabular-nums ${toneText(item.tone)}`}>
                      {item.amount}
                    </span>
                  )}
                </LinkedRow>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OperatingRows({
  title,
  rows,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  rows: OperatingRow[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  if (rows.length === 0) {
    return (
      <EmptySection
        title={title}
        emptyTitle={emptyTitle}
        emptyDetail={emptyDetail}
      />
    );
  }

  return (
    <section className={centeredSectionClasses}>
      <p className={labelClasses}>{title}</p>
      <div className="mt-4 grid gap-3">
        {rows.map((row) => (
          <LinkedRow
            key={`${row.title}-${row.state}-${row.value ?? ""}`}
            href={row.href}
            className={`${recordCardClasses} group grid gap-3 md:grid-cols-[minmax(0,1fr)_150px_130px] md:items-center ${rowClasses()}`}
          >
            <div className="min-w-0">
              <p className="truncate text-sm text-steel">{row.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">{row.detail}</p>
            </div>
            <div>
              <p className={`text-[10px] uppercase tracking-widest ${toneText(row.tone)}`}>{row.state}</p>
              {row.meta && <p className="mt-1 text-[10px] text-muted/70">{row.meta}</p>}
            </div>
            {row.value && (
              <p className={`text-left text-sm tabular-nums md:text-right ${toneText(row.tone)}`}>{row.value}</p>
            )}
          </LinkedRow>
        ))}
      </div>
    </section>
  );
}

export function SectionHeader({
  label,
  title,
  detail,
  action,
}: {
  label: string;
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className={labelClasses}>{label}</p>
        <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
          {title}
        </h2>
        {detail && <p className="mt-1 text-xs leading-relaxed text-muted">{detail}</p>}
      </div>
      {action}
    </div>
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

function LinkedRow({
  href,
  className,
  children,
}: {
  href?: string;
  className: string;
  children: ReactNode;
}) {
  const card = <article className={className}>{children}</article>;
  if (!href) return card;
  return (
    <Link href={href} className="block">
      {card}
    </Link>
  );
}
