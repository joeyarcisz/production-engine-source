import Link from "next/link";
import type { ReactNode } from "react";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { formatUSD } from "@/lib/money-format";

/**
 * Shared presentation and form primitives for the vendor procurement surfaces
 * (quote record, commitment record, purchase order record).
 *
 * These exist so the stages of the chain read as one system instead of
 * separately invented forms, and so every money field on the chain goes
 * through exactly one `<input>` that carries MONEY_INPUT_PROPS. Adding a money
 * field to a procurement form therefore cannot silently drop cents: there is
 * only one input to get right.
 *
 * Every amount on this chain is stored in cents (`amountCents`, `subtotalCents`).
 * `formatMoney` takes DOLLARS, so call sites divide by 100 the way the existing
 * queue pages already do. Keeping the conversion at the call site rather than
 * inside the formatter means a caller that forgets it renders an obviously
 * wrong number instead of a plausible one.
 */

/**
 * Dollars with cents. `formatDollars` in lib/resource-intelligence rounds to
 * whole dollars, which is right for a scan-level queue metric and wrong for a
 * record page where the producer is reconciling an invoice against a PO cap.
 *
 * The formatting itself is `formatUSD` in lib/money-format, which is the one
 * place the two-decimal contract is decided. This wrapper exists only to return
 * `null` rather than `""` for a missing amount, because these record pages pass
 * the result straight into `?? "Not set"` and an empty string would satisfy the
 * `??` and render a blank cell instead of the fallback.
 */
export function formatMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return formatUSD(value);
}

/** A stored DateTime rendered as the calendar day it was entered as. */
export function formatDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.valueOf())) return null;
  return date.toISOString().slice(0, 10);
}

export function Crumb({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)]"
    >
      {children}
    </Link>
  );
}

export function RecordHeader({
  eyebrow,
  title,
  status,
  summary,
}: {
  eyebrow: string;
  title: string;
  status?: ReactNode;
  summary?: ReactNode;
}) {
  return (
    <header className="border-b border-card-border/35 pb-6">
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {eyebrow}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-[0.14em] text-white">
          {title}
        </h1>
        {status}
      </div>
      {summary ? (
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">{summary}</p>
      ) : null}
    </header>
  );
}

export function FactList({ children }: { children: ReactNode }) {
  return <dl className="grid gap-3 sm:grid-cols-2">{children}</dl>;
}

export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 border-b border-card-border/25 pb-2">
      <dt className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-chrome">{value}</dd>
    </div>
  );
}

export function Panel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="border-y border-card-border/35 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {title}
        </p>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/**
 * A section that can be empty at load renders as a one-line strip, not a card
 * with placeholder copy. The strip states the fact and nothing else, because
 * the control that changes the fact is always adjacent on these pages.
 */
export function EmptyStrip({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted">{children}</p>;
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-block rounded-sm bg-steel px-4 py-2 text-xs uppercase tracking-widest text-black transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
    >
      {children}
    </Link>
  );
}

export function QuietLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-sm border border-card-border/40 px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel font-[family-name:var(--font-heading)]"
    >
      {children}
    </Link>
  );
}

export const fieldInputClass =
  "mt-1 w-full rounded-sm border border-card-border bg-transparent px-3 py-2 text-sm text-steel";

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}

export function TextInput({
  value,
  onChange,
  required,
  placeholder,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  placeholder?: string;
  id?: string;
}) {
  return (
    <input
      id={id}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      placeholder={placeholder}
      className={fieldInputClass}
    />
  );
}

export function DateInput({
  value,
  onChange,
  required,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  id?: string;
}) {
  return (
    <input
      id={id}
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      className={fieldInputClass}
    />
  );
}

/**
 * The single money input on the whole procurement chain. MONEY_INPUT_PROPS
 * carries `step="0.01"` and `inputMode="decimal"`; nothing here re-declares
 * `type`, `step`, or `inputMode` after the spread, which the money-input
 * contract guard checks for directly.
 */
export function MoneyInput({
  value,
  onChange,
  required,
  min,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  min?: string;
  id?: string;
}) {
  return (
    <input
      {...MONEY_INPUT_PROPS}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      min={min}
      placeholder="0.00"
      className={fieldInputClass}
    />
  );
}

export function TextArea({
  value,
  onChange,
  rows = 3,
}: {
  value: string;
  onChange: (next: string) => void;
  rows?: number;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={rows}
      className={`${fieldInputClass} leading-relaxed`}
    />
  );
}

export function SubmitButton({
  pending,
  idleLabel,
  pendingLabel,
  disabled,
}: {
  pending: boolean;
  idleLabel: string;
  pendingLabel: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="rounded-sm bg-steel px-4 py-2 text-xs uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
    >
      {pending ? pendingLabel : idleLabel}
    </button>
  );
}

export function ActionButton({
  onClick,
  pending,
  label,
  tone = "neutral",
  size = "compact",
}: {
  onClick: () => void;
  pending: boolean;
  label: string;
  tone?: "neutral" | "primary" | "danger";
  /** "touch" gives a 44px tap target for pages used on a phone. */
  size?: "compact" | "touch";
}) {
  const toneClass =
    tone === "primary"
      ? "bg-steel text-black hover:bg-white"
      : tone === "danger"
        ? "border border-[#7e2f2f]/60 text-red-300 hover:border-red-400"
        : "border border-card-border/50 text-steel hover:border-white/30";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className={`rounded-sm px-3 ${size === "touch" ? "min-h-11 py-3" : "py-2"} text-[10px] uppercase tracking-widest transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)] ${toneClass}`}
    >
      {label}
    </button>
  );
}

export function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="text-xs text-red-400">{message}</p>;
}
