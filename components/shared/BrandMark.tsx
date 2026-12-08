import React from "react";

/**
 * A workspace's mark for its own public pages and client portal: logo when it
 * has one, otherwise its name, with an optional accent rule underneath. Pass
 * values from getWorkspaceBrand(), which sanitizes both.
 */
export function BrandMark({
  companyName,
  logoUrl,
  accentColor,
  size = 36,
  rule = false,
}: {
  companyName: string;
  logoUrl?: string | null;
  accentColor?: string | null;
  size?: number;
  rule?: boolean;
}) {
  return (
    <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            style={{ height: size, width: "auto", maxWidth: size * 5, objectFit: "contain" }}
          />
        ) : null}
        <span style={{ fontWeight: 600, fontSize: Math.max(13, size * 0.42) }}>{companyName}</span>
      </div>
      {rule && accentColor ? (
        <span
          aria-hidden="true"
          style={{ display: "block", width: 48, height: 3, background: accentColor }}
        />
      ) : null}
    </div>
  );
}
