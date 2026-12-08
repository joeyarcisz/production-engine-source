import React from "react";
import SentWithPE from "./SentWithPE";

/**
 * PE seam: the donor stamped GLM's siteConfig (name/email/phone/url) into
 * every print document. The twin's identity is TenantConfig DATA, so the
 * server boundary resolves it once and passes it down as `brand`.
 */
export interface PrintBrand {
  companyName: string;
  logoUrl?: string | null;
  accentColor?: string | null;
  email?: string | null;
  phone?: string | null;
  url?: string | null;
}

const DEFAULT_BRAND: PrintBrand = { companyName: "Production Engine" };

function brandContactLine(brand: PrintBrand): string {
  return [brand.companyName, brand.email, brand.phone]
    .filter(Boolean)
    .join(" | ");
}

export function PrintDocShell({
  children,
  clientLogoUrl,
  clientName,
  brand = DEFAULT_BRAND,
  sentWithFrom,
}: {
  children: React.ReactNode;
  clientLogoUrl?: string | null;
  clientName?: string | null;
  brand?: PrintBrand;
  sentWithFrom?: string | null;
}) {
  return (
    <div
      className="min-h-screen bg-white text-black font-body"
      style={
        {
          "--print-brand-accent": brand.accentColor ?? "#000000",
        } as React.CSSProperties
      }
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        <header
          className="flex items-start justify-between gap-4 pb-2 mb-2 border-b-2"
          style={{ borderBottomColor: "var(--print-brand-accent)" }}
        >
          <div className="flex items-center gap-3">
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={brand.logoUrl}
                alt={`${brand.companyName} logo`}
                className="max-h-12 max-w-32 object-contain"
              />
            ) : null}
            <div className="font-heading uppercase tracking-[0.12em] text-base sm:text-lg font-bold text-black">
              {brand.companyName}
            </div>
          </div>
          <div className="flex items-start justify-end gap-3 text-right text-[10px] sm:text-xs text-gray-600 leading-relaxed">
            {clientLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clientLogoUrl}
                alt={`${clientName ?? "Client"} logo`}
                className="max-h-10 max-w-28 object-contain"
              />
            ) : null}
            <div>
              {brand.email ? <div>{brand.email}</div> : null}
              {brand.phone ? <div>{brand.phone}</div> : null}
              {brand.url ? <div>{brand.url}</div> : null}
            </div>
          </div>
        </header>
        {children}
        <div className="mt-3 text-center font-heading uppercase tracking-[0.18em] text-[10px] text-gray-500">
          {brandContactLine(brand)}
        </div>
        {sentWithFrom ? <SentWithPE from={sentWithFrom} /> : null}
      </div>
    </div>
  );
}

export function PrintTitle({ title }: { title: string }) {
  return (
    <h1 className="font-heading uppercase tracking-[0.15em] text-2xl sm:text-3xl font-bold text-black text-center my-4">
      {title}
    </h1>
  );
}

export function PrintMetaGrid({
  cells,
}: {
  cells: { label: string; value: string | null }[];
}) {
  const filtered = cells.filter((c) => c.value);
  if (filtered.length === 0) return null;
  const cols = Math.min(filtered.length, 4);
  return (
    <div
      className={`grid grid-cols-2 ${
        cols >= 3 ? "sm:grid-cols-3" : ""
      } ${cols >= 4 ? "sm:grid-cols-4" : ""} border border-gray-300`}
    >
      {filtered.map((c, i) => (
        <div
          key={i}
          className={`px-3 py-2 ${
            i < filtered.length - 1 ? "border-r border-gray-300" : ""
          } ${
            i >= 2 && filtered.length > 2
              ? "border-t sm:border-t-0 border-gray-300"
              : ""
          }`}
        >
          <div className="font-heading uppercase tracking-[0.06em] text-[10px] text-gray-600 font-semibold">
            {c.label}
          </div>
          <div className="text-xs sm:text-sm text-black font-medium">
            {c.value}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PrintSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-5">
      <h2 className="font-heading uppercase tracking-[0.1em] text-[13px] font-bold text-black border-b-2 border-black pb-1 mb-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function PrintTh({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`font-heading uppercase tracking-[0.06em] text-[10px] font-semibold text-gray-700 text-left px-2 py-1.5 ${className}`}
    >
      {children}
    </th>
  );
}

export function PrintTd({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <td className={`px-2 py-1.5 align-top ${className}`}>{children}</td>
  );
}

export function PrintKVRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <tr className="border-t border-gray-200 first:border-t-0">
      <td className="font-heading uppercase tracking-[0.06em] text-[11px] font-semibold w-28 align-top px-2 py-1.5 bg-gray-50">
        {label}
      </td>
      <td className="px-2 py-1.5 align-top">{value}</td>
    </tr>
  );
}

export function PrintDisclaimer({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-8 pt-4 border-t border-gray-300 text-[11px] text-gray-700 leading-relaxed">
      {children}
    </div>
  );
}

export function PrintExpiredState({
  label,
  brand = DEFAULT_BRAND,
}: {
  label: string;
  brand?: PrintBrand;
}) {
  return (
    <div className="min-h-screen bg-white text-black flex items-center justify-center px-6 font-body">
      <div className="text-center max-w-md">
        <div className="font-heading uppercase tracking-[0.18em] text-base font-bold mb-3 border-b-2 border-black pb-2">
          {brand.companyName}
        </div>
        <h1 className="font-heading uppercase tracking-[0.15em] text-xl font-bold mb-3">
          {label} Link Expired
        </h1>
        <p className="text-sm text-gray-700 mb-6">
          This {label.toLowerCase()} link has expired. Contact the producer
          for a new link.
        </p>
        <div className="font-heading uppercase tracking-[0.15em] text-[10px] text-gray-500">
          {[brand.email, brand.phone].filter(Boolean).join(" | ")}
        </div>
      </div>
    </div>
  );
}

/**
 * PE seam: the donor pinned its home timezone; the twin's timezone is
 * TenantConfig.ianaTimezone, passed by the resolving boundary (see
 * lib/tenant-timezone). Shoot dates are stored at NOON UTC, not midnight, so
 * the noon anchor absorbs any offset under 12h, but the caller should still
 * pass the workspace's zone rather than lean on the fallback, or the printed
 * "Date" cell and the "Day N of M" label (which resolves through shootDayKey)
 * can disagree on one document. UTC remains the fallback for a caller with no
 * zone to hand, not a claim that UTC is right.
 */
export function formatShootDate(d: Date | string, timeZone = "UTC"): string {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dt.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone,
  });
}

/**
 * formatTime lives in lib/printable-helpers, not here. It is a pure formatter
 * with no React in it, and the browser-print Printable* client components need
 * it without pulling this shell into their bundle. Import it from there rather
 * than adding a second copy. The two that existed had different empty-case
 * contracts ("" vs null) and cost a typecheck error when they met.
 */

export function emptyIfPlaceholder(
  s: string | null | undefined,
): string | null {
  if (!s) return null;
  const trimmed = s.trim().toLowerCase();
  if (trimmed === "" || trimmed === "tbd" || trimmed === "tba" || trimmed === "n/a") {
    return null;
  }
  return s;
}
