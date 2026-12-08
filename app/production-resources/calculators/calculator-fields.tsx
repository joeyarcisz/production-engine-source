/**
 * Form pieces shared by the three calculators. Each field ties its hint and
 * its error to the input with aria-describedby, so a screen reader hears the
 * reason a total is missing at the field that caused it.
 */
import type { ReactNode } from "react";
import site from "@/components/marketing/site.module.css";
import type { HandbookSource } from "@/lib/production-handbook/types";
import styles from "./calculators.module.css";

export interface FieldError {
  field: string;
  message: string;
}

/** "$1,400.50" or "1400.5" to a number. Blank is NaN, so it never reads as zero. */
export function parseAmount(value: string): number {
  const cleaned = value.replace(/[$,\s]/g, "");
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-12-03" to "December 3, 2026", the same on the server and in every browser. */
export function formatIsoDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

function describedBy(id: string, hint: boolean, invalid: boolean): string | undefined {
  const ids = [hint ? `${id}-hint` : null, invalid ? `${id}-error` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

export function TextField({
  id,
  field,
  label,
  value,
  onChange,
  error,
  hint,
  optional,
  money,
  numeric,
  type = "text",
}: {
  id: string;
  /** The math layer's name for this field, matched against error.field. */
  field: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: FieldError | null;
  hint?: ReactNode;
  optional?: boolean;
  money?: boolean;
  /**
   * A number the reader types, such as hours or a head count. It renders a
   * text input with a decimal keypad, never a number-type input, whose step
   * validation would mark 12.5 hours invalid.
   */
  numeric?: boolean;
  type?: "text" | "time";
}) {
  const invalid = error?.field === field;
  const input = (
    <input
      id={id}
      className={site.input}
      type={type}
      inputMode={numeric || money ? "decimal" : undefined}
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy(id, Boolean(hint), invalid)}
    />
  );
  return (
    <div className={site.field}>
      <label htmlFor={id} className={site.fieldLabel}>
        {label}
        {optional ? <span className={site.fieldOptional}> (optional)</span> : null}
      </label>
      {money ? <span className={styles.money}>{input}</span> : input}
      {hint ? (
        <p id={`${id}-hint`} className={site.fieldHint}>
          {hint}
        </p>
      ) : null}
      {invalid ? (
        <p id={`${id}-error`} className={styles.fieldError}>
          {error.message}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  hint?: ReactNode;
}) {
  return (
    <div className={site.field}>
      <label htmlFor={id} className={site.fieldLabel}>
        {label}
      </label>
      <span className={site.select}>
        <select
          id={id}
          className={site.input}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
          aria-describedby={hint ? `${id}-hint` : undefined}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </span>
      {hint ? (
        <p id={`${id}-hint`} className={site.fieldHint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A rule's plain summary, then the official page it comes from. */
export function RuleNote({ summary, source }: { summary: string; source?: HandbookSource }) {
  return (
    <>
      {summary}
      {source ? (
        <>
          {" "}
          Source:{" "}
          <a href={source.url} className={site.inlineLink}>
            {source.title}
          </a>
          , last checked {formatIsoDate(source.checked)}.
        </>
      ) : null}
    </>
  );
}

/** What the result area says before every required field has a value. */
export function Prompt({ missing }: { missing: string[] }) {
  return (
    <p className={styles.prompt}>
      Enter {joinWords(missing)} to see the result.
    </p>
  );
}

export function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}
