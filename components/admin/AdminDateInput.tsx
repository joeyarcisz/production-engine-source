import type { ComponentPropsWithoutRef } from "react";

type AdminDateInputProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "type" | "value"
> & {
  value: string;
  containerClassName?: string;
  emptyLabel?: string;
};

/**
 * A native date input that tells the truth when its controlled value is empty.
 *
 * WebKit can paint today's date inside an empty date control even though the
 * submitted value is still "". A producer reads the painted date, believes a
 * start or end date is set, and submits an empty string. The explicit data
 * state lets CSS suppress those native segments until focus, while the overlay
 * makes the missing value clear.
 */
export function AdminDateInput({
  value,
  className,
  containerClassName,
  emptyLabel = "Not set",
  ...props
}: AdminDateInputProps) {
  const empty = value === "";

  return (
    <span
      className={["group relative block", containerClassName]
        .filter(Boolean)
        .join(" ")}
    >
      <input
        {...props}
        type="date"
        value={value}
        data-empty={empty ? "true" : "false"}
        className={["admin-date-input", className].filter(Boolean).join(" ")}
      />
      {empty ? (
        <span
          aria-hidden="true"
          data-date-empty-label="true"
          className="pointer-events-none absolute inset-y-0 left-3 right-10 flex items-center text-xs text-muted group-focus-within:hidden"
        >
          {emptyLabel}
        </span>
      ) : null}
    </span>
  );
}
