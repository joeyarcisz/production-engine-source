/**
 * "Type your website, get your brand." Fetches the page, reads name/color/
 * logo candidates (lib/website-brand-extract.ts), downloads the best logo that
 * is actually an image of a usable size, normalizes it to PNG through sharp
 * (which also flattens any SVG, so no script ever reaches our storage), and
 * re-hosts it in the workspace logo store so we never hotlink someone's site.
 *
 * It never writes TenantConfig. It returns values for the caller to stage
 * (settings form) or save (signup provisioning).
 */
import sharp from "sharp";
import { safePublicFetch, UnsafeUrlError } from "@/lib/safe-public-fetch";
import { storeWorkspaceLogo } from "@/lib/workspace-logo-store";
import { UsageCapError } from "@/lib/billing/usage-caps";
import {
  extractBrandFromHtml,
  normalizeHex,
  rankLogoCandidates,
  type LogoCandidate,
} from "@/lib/website-brand-extract";

const MAX_HTML = 2 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const MIN_LOGO_EDGE = 64;
const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/gif",
]);

export class BrandImportError extends Error {}

export type ImportedBrand = {
  sourceUrl: string;
  companyName: string | null;
  primaryColor: string | null;
  logoUrl: string | null;
};

/** Accept "archesmedia.com" as well as a full URL. */
export function normalizeWebsiteInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new BrandImportError("Enter your website address.");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) throw new Error();
    return url.toString();
  } catch {
    throw new BrandImportError("That does not look like a website address.");
  }
}

async function manifestFacts(manifestUrl: string) {
  try {
    const res = await safePublicFetch(manifestUrl, {
      accept: "application/manifest+json, application/json",
      maxBytes: 256 * 1024,
    });
    const json = JSON.parse(res.body.toString("utf8")) as {
      theme_color?: string;
      icons?: { src?: string; sizes?: string }[];
    };
    const icons: LogoCandidate[] = (json.icons ?? []).flatMap((icon) => {
      try {
        return icon.src
          ? [{
              url: new URL(icon.src, res.finalUrl).toString(),
              source: "manifest" as const,
              size: Number((icon.sizes ?? "0").split("x")[0]) || 0,
            }]
          : [];
      } catch {
        return [];
      }
    });
    return { themeColor: normalizeHex(json.theme_color), icons };
  } catch {
    return { themeColor: null, icons: [] };
  }
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The logo's accent: the most common VIVID color, not the most common color.
 * A mark is usually a neutral shape with one brand color in it (GLM's is a
 * light grey gear around an orange play button), and sharp's `dominant`
 * returns the grey. Opaque pixels are bucketed by hue-ish RGB cells; only
 * saturated, mid-lightness pixels vote. A fully neutral logo has no accent.
 */
export function vividAccent(pixels: Uint8Array, channels: number): string | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + channels - 1 < pixels.length; i += channels) {
    if (channels === 4 && pixels[i + 3] < 128) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const light = (max + min) / 2;
    const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
    if (sat < 0.35 || light < 30 || light > 235) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const cell = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cell.n += 1; cell.r += r; cell.g += g; cell.b += b;
    buckets.set(key, cell);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const cell of buckets.values()) if (!best || cell.n > best.n) best = cell;
  if (!best || best.n < 8) return null;
  return toHex(
    Math.round(best.r / best.n),
    Math.round(best.g / best.n),
    Math.round(best.b / best.n),
  );
}

/**
 * A declared theme-color that is grey, white or black is a browser-chrome
 * choice until proven otherwise (a real site declared #E0E0E0 while its
 * mark is orange), so it loses to the logo's vivid color.
 */
/** Pure white or near-black is browser chrome in every case, never a brand. */
export function notExtreme(hex: string | null): string | null {
  if (!hex) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return min > 245 || max < 30 ? null : hex;
}

export function chromaticOrNull(hex: string | null): string | null {
  if (!hex) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) < 24 ? null : hex;
}

async function accentFromLogo(png: Buffer): Promise<string | null> {
  const { data, info } = await sharp(png)
    .resize(96, 96, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return vividAccent(new Uint8Array(data), info.channels);
}

async function loadLogo(candidate: LogoCandidate): Promise<Buffer | null> {
  try {
    const res = await safePublicFetch(candidate.url, {
      accept: "image/*",
      maxBytes: MAX_IMAGE,
    });
    if (res.contentType && !IMAGE_TYPES.has(res.contentType)) return null;
    const image = sharp(res.body, { density: 300, animated: false });
    const meta = await image.metadata();
    const edge = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (meta.format !== "svg" && edge < MIN_LOGO_EDGE) return null;
    return await image
      .resize(512, 512, { fit: "inside", withoutEnlargement: meta.format !== "svg" })
      .trim({ threshold: 10 })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

export async function importBrandFromWebsite(
  rawUrl: string,
  context: { tenantId: string; origin: string },
): Promise<ImportedBrand> {
  const url = normalizeWebsiteInput(rawUrl);
  let page;
  try {
    page = await safePublicFetch(url, {
      accept: "text/html,application/xhtml+xml",
      maxBytes: MAX_HTML,
    });
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw new BrandImportError(error.message);
    throw new BrandImportError("We could not reach that website.");
  }
  if (page.contentType && !page.contentType.includes("html")) {
    throw new BrandImportError("That address is not a web page.");
  }

  const extracted = extractBrandFromHtml(page.body.toString("utf8"), page.finalUrl);
  const manifest = extracted.manifestUrl
    ? await manifestFacts(extracted.manifestUrl)
    : { themeColor: null, icons: [] };
  const candidates = rankLogoCandidates([
    ...extracted.logoCandidates,
    ...manifest.icons,
  ]).slice(0, 6);

  let logoPng: Buffer | null = null;
  for (const candidate of candidates) {
    logoPng = await loadLogo(candidate);
    if (logoPng) break;
  }

  let logoUrl: string | null = null;
  if (logoPng) {
    try {
      logoUrl = await storeWorkspaceLogo(logoPng, context);
    } catch (error) {
      // A workspace out of storage still gets its colors and name; only the
      // logo is skipped.
      if (!(error instanceof UsageCapError)) throw error;
    }
  }

  // A vivid declared color is a deliberate brand choice; the logo's vivid
  // color is next; a muted declared color (a cream or stone house color) is
  // the last resort, because for a monochrome mark it IS the brand.
  const declared = extracted.themeColor ?? manifest.themeColor;
  const primaryColor =
    chromaticOrNull(extracted.themeColor) ??
    chromaticOrNull(manifest.themeColor) ??
    (logoPng ? await accentFromLogo(logoPng) : null) ??
    notExtreme(declared);

  if (!extracted.companyName && !primaryColor && !logoUrl) {
    throw new BrandImportError("We could not find any branding on that page.");
  }

  return {
    sourceUrl: page.finalUrl,
    companyName: extracted.companyName,
    primaryColor,
    logoUrl,
  };
}

/**
 * Signup path: the new owner gave a website, so brand the workspace before
 * they have looked at it. Runs after the verify response (next/server
 * `after`), fills only what is still empty, and never touches the company
 * name they typed. A failure leaves the workspace unbranded, which the
 * Getting Started "workspace" step already asks them to check.
 */
export async function brandNewWorkspaceFromWebsite(
  tenantId: string,
  websiteUrl: string,
  origin: string,
): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  const { withTenant } = await import("@/lib/tenant-context");
  const { logError } = await import("@/lib/logger");
  try {
    const brand = await importBrandFromWebsite(websiteUrl, { tenantId, origin });
    await withTenant({ tenantId, writable: true }, async () => {
      const config = await prisma.tenantConfig.findFirst({
        select: { id: true, logoUrl: true, primaryColor: true },
      });
      if (!config) return;
      await prisma.tenantConfig.update({
        where: { id: config.id },
        data: {
          websiteUrl: brand.sourceUrl,
          ...(config.logoUrl ? {} : { logoUrl: brand.logoUrl }),
          ...(config.primaryColor ? {} : { primaryColor: brand.primaryColor }),
        },
      });
    });
  } catch (error) {
    if (!(error instanceof BrandImportError)) {
      logError({ route: "signup brand import", tenantId }, error);
    }
  }
}
