export const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

export type UtmKey = (typeof UTM_KEYS)[number];
export type UtmAttribution = Partial<Record<UtmKey, string>>;

const MAX_ATTRIBUTION_VALUE_LENGTH = 200;
const LOCAL_ORIGIN = "https://production-engine.com";

function cleanValue(value: string | null): string | undefined {
  if (!value) return undefined;
  const normalized = value.trim().slice(0, MAX_ATTRIBUTION_VALUE_LENGTH);
  return normalized || undefined;
}

export function readUtmAttribution(
  search: string | URLSearchParams
): UtmAttribution {
  const params =
    typeof search === "string"
      ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
      : search;
  const attribution: UtmAttribution = {};

  for (const key of UTM_KEYS) {
    const value = cleanValue(params.get(key));
    if (value) attribution[key] = value;
  }

  return attribution;
}

export function hasUtmAttribution(attribution: UtmAttribution): boolean {
  return UTM_KEYS.some((key) => Boolean(attribution[key]));
}

/**
 * Keeps first-touch UTM parameters attached as a visitor moves from a public
 * resource page to another resource or the estimator.
 *
 * Existing destination parameters win so a deliberate campaign override is
 * never replaced by the current page's query string.
 *
 * `mailto:` destinations are returned byte-for-byte unchanged. Two reasons:
 * the buyer's draft must never show internal campaign slugs, and `URL`
 * re-serializes a mailto query as form data, which turns every `%20` into a
 * literal `+` in mail clients that follow RFC 6068. Campaign attribution for
 * the email handoff is carried by the `growth_cta_click` and
 * `*_request_handoff` analytics events, which already attach the full UTM set.
 */
export function withUtmAttribution(
  href: string,
  currentSearch: string | URLSearchParams
): string {
  if (href.startsWith("#")) return href;
  if (href.startsWith("mailto:")) return href;

  const attribution = readUtmAttribution(currentSearch);
  if (!hasUtmAttribution(attribution)) return href;

  let url: URL;
  try {
    url = new URL(href, LOCAL_ORIGIN);
  } catch {
    return href;
  }

  if (!["http:", "https:"].includes(url.protocol)) return href;

  for (const key of UTM_KEYS) {
    const value = attribution[key];
    if (value && !url.searchParams.has(key)) {
      url.searchParams.set(key, value);
    }
  }

  const isLocal =
    href.startsWith("/") ||
    href.startsWith("./") ||
    href.startsWith("../") ||
    url.origin === LOCAL_ORIGIN;

  return isLocal
    ? `${url.pathname}${url.search}${url.hash}`
    : url.toString();
}
