/**
 * Typography for the HTML documents a client actually opens.
 *
 * Company collateral is authored HTML, and authored HTML asks for its fonts
 * from Google. Two things in this app remove that, both of them correct on
 * their own terms and jointly leaving the document in a fallback face:
 *
 *  1. `sanitizeCompanyDocumentHtml` strips every `<link>` and `<meta>` before
 *     storage. The Google stylesheet link goes with them, permanently, at save
 *     time. Nothing downstream can tell the document ever wanted a typeface.
 *  2. `COMPANY_DOCUMENT_HTML_HEADERS` sets `default-src 'none'` with no host in
 *     `style-src` or `font-src`, so even a surviving `@import` from
 *     fonts.googleapis.com is refused, as is the woff2 behind it.
 *
 * The result reaches the client: a capabilities deck or proposal built around
 * Playfair Display renders in whatever generic the stack falls back to. That
 * is the single most visible thing about a document a producer sends a client
 * to be judged on.
 *
 * So the families are served from this origin. `public/fonts/interactive-google-fonts.css`
 * carries an `@font-face` for each of them pointing at a local woff2, which
 * satisfies `'self'` and makes the document render as authored without any
 * third-party request from the client's browser.
 *
 * This is applied at the SERVE boundary, not on write. The link is already
 * gone from every stored document by the time this module could have seen it,
 * so recognizing the need has to happen from what survives: the family names
 * in the document's own CSS, or a Google reference in a `@import` the
 * sanitizer does not touch.
 */

/**
 * The families `public/fonts/interactive-google-fonts.css` defines.
 *
 * This list is the contract with that file: a family here that the stylesheet
 * does not define makes the injection pointless, and a family the stylesheet
 * defines but that is missing here never triggers it.
 * tests/platform/document-local-fonts.test.ts holds the two in agreement.
 */
export const LOCAL_DOCUMENT_FONT_FAMILIES = [
  "Azeret Mono",
  "Barlow Condensed",
  "Bebas Neue",
  "Cormorant Garamond",
  "Courier Prime",
  "DM Mono",
  "DM Serif Display",
  "Epilogue",
  "Fira Code",
  "Fragment Mono",
  "Fraunces",
  "IBM Plex Serif",
  "Instrument Serif",
  "Inter",
  "JetBrains Mono",
  "Libre Baskerville",
  "Literata",
  "Overpass Mono",
  "Playfair Display",
  "Rajdhani",
  "Roboto Mono",
  "Space Grotesk",
  "Space Mono",
  "Syne",
] as const;

export const LOCAL_DOCUMENT_FONT_STYLESHEET = "/fonts/interactive-google-fonts.css";

/**
 * A remote Google Fonts stylesheet, however it was reached.
 *
 * `<link>` is included even though the sanitizer removes it: this module is
 * also correct on raw input, and a caller that runs it first should not be
 * quietly relying on the sanitizer to finish the job.
 */
const GOOGLE_FONT_LINK =
  /<link\b(?=[^>]*\bhref\s*=\s*["']https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"']*["'])[^>]*>\s*/gi;

const GOOGLE_FONT_IMPORT =
  /@import\s+(?:url\()?\s*["']?https:\/\/fonts\.googleapis\.com\/[^"')]+["']?\s*\)?\s*;/gi;

/** Any reference to the remote service, for the "did this want fonts" test. */
const GOOGLE_FONT_REFERENCE = /fonts\.(?:googleapis|gstatic)\.com/i;

/**
 * A family name as it appears in a `font-family` declaration.
 *
 * Anchored to `font-family` so the word "Inter" inside the document's prose
 * does not pull in a 139KB stylesheet. The declaration is matched loosely
 * after that, because a real one is `font-family: 'Playfair Display', Georgia,
 * serif` and the family being asked for is rarely first.
 */
function declaresFamily(html: string, family: string): boolean {
  const name = family.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `font-family\\s*[:=]\\s*[^;{}"'>]{0,200}?["']?${name}["']?(?![-\\w])`,
    "i",
  ).test(html);
}

/** Whether this document asks for a typeface this origin can serve. */
export function needsLocalDocumentFonts(html: string): boolean {
  if (GOOGLE_FONT_REFERENCE.test(html)) return true;
  return LOCAL_DOCUMENT_FONT_FAMILIES.some((family) => declaresFamily(html, family));
}

/**
 * The document with its typography restored: any remote Google reference
 * removed, and this origin's stylesheet linked once in `<head>`.
 *
 * A document that asks for nothing this origin serves comes back untouched, so
 * the stylesheet is never paid for by a document that cannot use it. A
 * document already carrying the link is left alone rather than given a second.
 */
export function withLocalDocumentFonts(html: string): string {
  if (html.includes(LOCAL_DOCUMENT_FONT_STYLESHEET)) return html;
  if (!needsLocalDocumentFonts(html)) return html;

  const rewritten = html.replace(GOOGLE_FONT_LINK, "").replace(GOOGLE_FONT_IMPORT, "");
  const stylesheet = `<link rel="stylesheet" href="${LOCAL_DOCUMENT_FONT_STYLESHEET}">`;

  if (/<head\b[^>]*>/i.test(rewritten)) {
    return rewritten.replace(/<head\b[^>]*>/i, (open) => `${open}${stylesheet}`);
  }
  if (/<\/head>/i.test(rewritten)) {
    return rewritten.replace(/<\/head>/i, `${stylesheet}</head>`);
  }
  return `${stylesheet}${rewritten}`;
}
