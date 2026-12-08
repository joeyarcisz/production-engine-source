"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

/**
 * Shared shell for the vendor-chain create forms.
 *
 * Every page in the vendor chain (vendors, quotes, commitments, purchase
 * orders, vendor invoices) needs the same two shapes:
 *
 *   - a create control that is reachable at zero records, not only once the
 *     list is already populated; and
 *   - when the record genuinely cannot exist yet, a notice that names the
 *     upstream record and links to a real form for it, never to another
 *     empty page.
 *
 * `CreatePanel` is the first shape. `UpstreamNotice` is the second.
 */

export const FIELD_LABEL =
  "text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]";

export const FIELD_CONTROL =
  "mt-1 w-full rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2 text-sm text-steel outline-none placeholder:text-muted focus:border-steel/70";

export const PRIMARY_BUTTON =
  "rounded-sm bg-steel px-4 py-2 text-xs uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]";

export const QUIET_BUTTON =
  "rounded-sm border border-card-border/70 px-4 py-2 text-xs uppercase tracking-widest text-muted transition-colors hover:border-white/30 hover:text-steel font-[family-name:var(--font-heading)]";

export function CreatePanel({
  trigger,
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  trigger: string;
  title: string;
  hint: string;
  defaultOpen?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={PRIMARY_BUTTON}>
        {trigger}
      </button>
    );
  }

  return (
    <section className="rounded-sm border border-steel/35 bg-white/[0.018] p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.12em] text-steel">
            {title}
          </h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">{hint}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="shrink-0 text-[10px] uppercase tracking-widest text-muted underline-offset-4 transition-colors hover:text-steel hover:underline font-[family-name:var(--font-heading)]"
        >
          Close
        </button>
      </div>
      <div className="mt-5">{children(() => setOpen(false))}</div>
    </section>
  );
}

/**
 * Rendered when the record on this page is a consequence of an upstream
 * record that does not exist yet. It must name the upstream record in the
 * producer's words and link to a page that can actually create one.
 */
export function UpstreamNotice({
  title,
  detail,
  actionLabel,
  href,
}: {
  title: string;
  detail: string;
  actionLabel: string;
  href: string;
}) {
  return (
    <div className="rounded-sm border border-card-border/50 bg-white/[0.015] p-5">
      <p className="text-sm text-steel">{title}</p>
      <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">{detail}</p>
      <Link href={href} className={`mt-4 inline-block ${PRIMARY_BUTTON}`}>
        {actionLabel}
      </Link>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs leading-relaxed text-red-300">
      {message}
    </p>
  );
}

/** Turns a `YYYY-MM-DD` date input into the ISO datetime the API validates. */
export function dateInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return `${value}T00:00:00.000Z`;
}
