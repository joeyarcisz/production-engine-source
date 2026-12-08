/**
 * The top of every email a workspace sends to its clients and crew: its logo
 * (or its name when there is none) over a thin accent rule. One helper so the
 * senders stop hand-writing a grey name eyebrow each. Platform emails from
 * Production Engine to its own users stay grayscale and do not use this.
 *
 * Inputs must come from getWorkspaceBrand(), which already sanitizes the logo
 * URL (https only) and the accent (hex or rgb only). Everything is escaped
 * again here anyway, because this string is spliced into raw HTML.
 */
import type { WorkspaceBrand } from "@/lib/tenant-branding";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderEmailBrandHeader(
  brand: Pick<WorkspaceBrand, "companyName" | "logoUrl" | "accentColor">,
): string {
  const name = escapeHtml(brand.companyName);
  const mark = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${name}" height="40" style="display:block;height:40px;width:auto;max-width:200px;border:0;margin:0 0 12px;" />`
    : `<p style="margin:0 0 12px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#5c5446;font-weight:600;">${name}</p>`;
  const rule = brand.accentColor
    ? `<div style="height:3px;line-height:3px;font-size:0;background:${escapeHtml(brand.accentColor)};margin:0 0 20px;">&nbsp;</div>`
    : `<div style="height:1px;line-height:1px;font-size:0;background:#e2dccf;margin:0 0 20px;">&nbsp;</div>`;
  return `${mark}${rule}`;
}
