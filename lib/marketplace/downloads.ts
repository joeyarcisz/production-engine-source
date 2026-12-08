/** Public descriptions only. Private storage credentials and URLs never belong here. */
export interface MarketplaceDownload {
  slug: string;
  name: string;
  filename: `${string}.pdf`;
  pages: number;
  orientation: "portrait" | "landscape";
  summary: string;
}

export const MARKETPLACE_DOWNLOADS = [
  {
    slug: "call-sheet", name: "Call sheet", filename: "call-sheet.pdf",
    pages: 2, orientation: "portrait",
    summary: "Crew contacts, locations, emergency information, calls, schedule, cast and notes in a two-page call sheet.",
  },
  {
    slug: "budget-top-sheet", name: "Budget top sheet", filename: "budget-top-sheet.pdf",
    pages: 1, orientation: "portrait",
    summary: "Category estimates, actual costs and variance for manual entry. No automatic totals or calculations.",
  },
  {
    slug: "shot-list", name: "Shot list", filename: "shot-list.pdf",
    pages: 1, orientation: "landscape",
    summary: "Eight shot rows on a landscape page to plan your coverage and keep notes on set.",
  },
] as const satisfies readonly MarketplaceDownload[];

export type DownloadSlug = (typeof MARKETPLACE_DOWNLOADS)[number]["slug"];

export function getMarketplaceDownload(slug: string) {
  return MARKETPLACE_DOWNLOADS.find((entry) => entry.slug === slug);
}

export function downloadPagePath(slug: DownloadSlug): string {
  return `/marketplace/downloads/${slug}`;
}
