/**
 * Read a company's brand off its own website: name, accent color and the
 * logo candidates, in the order worth trying. Pure (HTML string in, facts
 * out) so it is unit-tested without a network. Fetching and re-hosting the
 * logo live in lib/website-brand-import.ts.
 */

export type LogoCandidate = { url: string; source: LogoSource; size: number };
export type LogoSource =
  | "apple-touch-icon"
  | "icon"
  | "img-logo"
  | "og-image"
  | "manifest";

export type ExtractedBrand = {
  companyName: string | null;
  themeColor: string | null;
  manifestUrl: string | null;
  logoCandidates: LogoCandidate[];
};

type Tag = Record<string, string>;

function parseAttrs(raw: string): Tag {
  const attrs: Tag = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return attrs;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function tags(html: string, name: string): Tag[] {
  const out: Tag[] = [];
  const re = new RegExp(`<${name}\\b([^>]*)>`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(parseAttrs(m[1]));
  return out;
}

function absolute(href: string | undefined, base: string): string | null {
  if (!href || href.startsWith("data:")) return null;
  try {
    const url = new URL(href, base);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** Largest edge from a `sizes="180x180"` attribute, 0 when unknown/any. */
function sizeOf(sizes: string | undefined): number {
  if (!sizes) return 0;
  return Math.max(
    0,
    ...sizes
      .split(/\s+/)
      .map((s) => Number(s.toLowerCase().split("x")[0]))
      .filter(Number.isFinite),
  );
}

/** Normalize #rgb / #rrggbb to #rrggbb, anything else to null. */
export function normalizeHex(value: string | null | undefined): string | null {
  const v = value?.trim().toLowerCase() ?? "";
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  return null;
}

/**
 * Strip marketing tails off a <title>: "ArchesMedia | Video Production" and
 * "Home - ArchesMedia" both come back as the brand part.
 */
export function cleanSiteName(raw: string | null | undefined, host: string): string | null {
  const text = decodeEntities(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const parts = text.split(/\s+[|\-–·:]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 120);
  const hostWord = host.replace(/^www\./, "").split(".")[0].toLowerCase();
  const byHost = parts.find((p) =>
    p.toLowerCase().replace(/[^a-z0-9]/g, "").includes(hostWord),
  );
  if (byHost) return byHost.slice(0, 120);
  const nonHome = parts.filter((p) => !/^(home|welcome)$/i.test(p));
  return (nonHome.sort((a, b) => a.length - b.length)[0] ?? parts[0]).slice(0, 120);
}

export function extractBrandFromHtml(html: string, pageUrl: string): ExtractedBrand {
  const host = new URL(pageUrl).hostname;
  const metas = tags(html, "meta");
  const links = tags(html, "link");
  const meta = (key: string) =>
    metas.find(
      (m) => (m.property ?? m.name ?? "").toLowerCase() === key,
    )?.content ?? null;

  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const companyName =
    cleanSiteName(meta("og:site_name"), host) ??
    cleanSiteName(meta("application-name"), host) ??
    cleanSiteName(title, host);

  const themeColor =
    normalizeHex(meta("theme-color")) ??
    normalizeHex(meta("msapplication-tilecolor"));

  const candidates: LogoCandidate[] = [];
  const push = (url: string | null, source: LogoSource, size = 0) => {
    if (url && !candidates.some((c) => c.url === url)) {
      candidates.push({ url, source, size });
    }
  };

  let manifestUrl: string | null = null;
  for (const link of links) {
    const rel = (link.rel ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("manifest")) manifestUrl = absolute(link.href, pageUrl);
    if (rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed")) {
      push(absolute(link.href, pageUrl), "apple-touch-icon", sizeOf(link.sizes) || 180);
    } else if (rel.includes("icon")) {
      push(absolute(link.href, pageUrl), "icon", sizeOf(link.sizes));
    }
  }

  for (const img of tags(html, "img")) {
    const hint = `${img.alt ?? ""} ${img.class ?? ""} ${img.id ?? ""} ${img.src ?? ""}`;
    if (/logo/i.test(hint)) push(absolute(img.src, pageUrl), "img-logo");
  }
  push(absolute(meta("og:image") ?? undefined, pageUrl), "og-image");

  return {
    companyName,
    themeColor,
    manifestUrl,
    logoCandidates: rankLogoCandidates(candidates),
  };
}

/**
 * Which picture is "the logo". A square app icon is the most reliable mark a
 * site publishes on purpose; an <img> tagged "logo" is often the real
 * wordmark but can be a light-on-dark variant; og:image is usually a hero
 * photo with the logo somewhere on it, so it is the last resort.
 */
export function rankLogoCandidates(candidates: LogoCandidate[]): LogoCandidate[] {
  const weight: Record<LogoSource, number> = {
    "apple-touch-icon": 400,
    manifest: 350,
    "img-logo": 300,
    icon: 200,
    "og-image": 0,
  };
  return [...candidates].sort(
    (a, b) =>
      weight[b.source] + Math.min(b.size, 512) / 10 -
      (weight[a.source] + Math.min(a.size, 512) / 10),
  );
}
