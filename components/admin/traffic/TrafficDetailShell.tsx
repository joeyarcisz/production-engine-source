/**
 * Chrome for the six Traffic record pages.
 *
 * Presentational and synchronous on purpose: it renders values the page
 * already read inside its own tenant scope, so it never touches Prisma and
 * never needs to re-enter scope the way a nested async Server Component does
 * (see TrafficCockpitSummary.tsx for that case).
 */

import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export interface TrafficDetailFact {
  label: string;
  value: string;
}

interface Props {
  kicker: string;
  title: string;
  subtitle?: string;
  backHref: string;
  backLabel: string;
  facts: TrafficDetailFact[];
  children: React.ReactNode;
}

export default function TrafficDetailShell({
  kicker,
  title,
  subtitle,
  backHref,
  backLabel,
  facts,
  children,
}: Props) {
  return (
    <AdminPaperPage width="narrow">
      <div>
        <Link
          href={backHref}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)]"
        >
          {backLabel}
        </Link>
      </div>

      <header className="mt-4 mb-6 border-b border-card-border pb-5">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {kicker}
        </p>
        <h1 className="mt-2 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-sm text-chrome">{subtitle}</p>}
      </header>

      {facts.length > 0 && (
        <dl className="mb-8 grid gap-3 sm:grid-cols-2">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-[10px] uppercase tracking-widest text-muted">
                {fact.label}
              </dt>
              <dd className="mt-1 text-sm text-steel">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {children}
    </AdminPaperPage>
  );
}
