import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

/**
 * One JSON call for the bank-money controls. Resolves to the parsed body, or
 * throws an ApiMessageError carrying the route's own message.
 */
export async function bankFetch<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new ApiMessageError(await readApiError(res, "The request did not go through."));
  return (await res.json().catch(() => ({}))) as T;
}

export function bankErrorMessage(error: unknown, fallback: string): string {
  return displayErrorMessage(error, fallback);
}

export function formatBankDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );
}

export function formatUsdCents(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export const bankButtonClasses =
  "border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:border-steel transition-colors disabled:opacity-50";
export const bankQuietButtonClasses =
  "px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50";
export const bankHeadingClasses =
  "font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel";
