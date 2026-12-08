/**
 * Shared presentational helpers for the platform command center. Server-safe
 * (no client hooks); plain inline styles to stay self-contained.
 */
import type { CSSProperties, ReactNode } from "react";

export const page: CSSProperties = { fontFamily: "var(--font-inter)", color: "#111" };

const STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  ACTIVE: { bg: "#e7f6ec", fg: "#1a7f43" },
  PAST_DUE: { bg: "#fdf3e2", fg: "#a8730f" },
  SUSPENDED: { bg: "#fdeaea", fg: "#b3261e" },
  CANCELED: { bg: "#eee", fg: "#666" },
};

export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? { bg: "#eee", fg: "#666" };
  return (
    <span
      style={{
        display: "inline-block",
        background: tone.bg,
        color: tone.fg,
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: "0.04em",
        padding: "2px 8px",
        borderRadius: 999,
      }}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ border: "1px solid #ececec", borderRadius: 10, padding: "16px 18px", background: "#fff" }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "#888" }}>
        {label}
      </div>
      <div style={{ fontSize: 28, fontWeight: 700, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}

export function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section style={{ border: "1px solid #ececec", borderRadius: 10, background: "#fff", overflow: "hidden" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "14px 18px",
          borderBottom: "1px solid #f0f0f0",
        }}
      >
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, fontFamily: "var(--font-rajdhani)", letterSpacing: "0.02em" }}>
          {title}
        </h2>
        {action}
      </div>
      <div style={{ padding: 18 }}>{children}</div>
    </section>
  );
}

export function fmtDateTime(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(d);
}

export const th: CSSProperties = {
  textAlign: "left",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: "#999",
  padding: "8px 10px",
  borderBottom: "1px solid #eee",
};

export const td: CSSProperties = {
  padding: "10px",
  borderBottom: "1px solid #f4f4f4",
  fontSize: 14,
};
