import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  LOCAL_DOCUMENT_FONT_FAMILIES,
  LOCAL_DOCUMENT_FONT_STYLESHEET,
  needsLocalDocumentFonts,
  withLocalDocumentFonts,
} from "../../lib/document-local-fonts";
import {
  COMPANY_DOCUMENT_HTML_HEADERS,
  sanitizeCompanyDocumentHtml,
} from "../../lib/company-documents";

/**
 * A company document is the thing a producer sends a client to be judged on.
 * It reached them in a fallback face: the sanitizer strips the Google Fonts
 * <link> at save time and the CSP refused every stylesheet, including one this
 * app serves. These pin the whole chain, because every link in it was
 * individually defensible and the result was still wrong.
 */

const read = (rel: string) => readFileSync(rel, "utf8");

test("a document that names a bundled family gets the local stylesheet", () => {
  const html = withLocalDocumentFonts(
    `<html><head><title>Deck</title></head><body style="font-family: 'Playfair Display', serif">Hi</body></html>`,
  );
  assert.match(html, /<link rel="stylesheet" href="\/fonts\/interactive-google-fonts\.css">/);
  assert.match(html, /<head><link/, "the stylesheet must load before the document's own styles");
});

test("a document that needs nothing this origin serves is untouched", () => {
  const html = `<html><head></head><body style="font-family: Georgia, serif">Hi</body></html>`;
  assert.equal(withLocalDocumentFonts(html), html);
});

test("the word Inter in prose does not pull in a 139KB stylesheet", () => {
  const html = `<html><head></head><body><p>Interviews and international work.</p></body></html>`;
  assert.equal(needsLocalDocumentFonts(html), false);
  assert.equal(withLocalDocumentFonts(html), html);
});

test("a family that is not first in the stack still counts", () => {
  assert.equal(
    needsLocalDocumentFonts(`<style>h1{font-family: ui-serif, Georgia, "Fraunces", serif}</style>`),
    true,
    "a real font stack rarely leads with the family it wants",
  );
});

test("a remote Google reference is removed, not left to be refused", () => {
  const html = withLocalDocumentFonts(
    `<html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Syne"></head><body>x</body></html>`,
  );
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.match(html, /interactive-google-fonts\.css/);
});

test("an @import the sanitizer does not touch is swapped too", () => {
  const source = `<html><head><style>@import url('https://fonts.googleapis.com/css2?family=Syne&display=swap');h1{font-family:Syne}</style></head><body>x</body></html>`;
  const html = withLocalDocumentFonts(sanitizeCompanyDocumentHtml(source));
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.match(html, /interactive-google-fonts\.css/);
});

test("serving twice does not stack two stylesheets", () => {
  const once = withLocalDocumentFonts(`<head></head><body style="font-family:Syne">x</body>`);
  assert.equal(withLocalDocumentFonts(once), once);
});

test("a document with no head still gets the stylesheet", () => {
  const html = withLocalDocumentFonts(`<div style="font-family:'Bebas Neue'">x</div>`);
  assert.match(html, /^<link rel="stylesheet"/);
});

test("the injected link survives the sanitizer's order, which is why it runs after", () => {
  const injected = withLocalDocumentFonts(`<head></head><body style="font-family:Syne">x</body>`);
  assert.doesNotMatch(
    sanitizeCompanyDocumentHtml(injected),
    /interactive-google-fonts/,
    "sanitizing after injection would strip the link; the serve path must not do that",
  );
  for (const rel of [
    "app/library/[token]/route.ts",
    "app/api/library/documents/[id]/preview/route.ts",
  ]) {
    assert.match(
      read(rel),
      /withLocalDocumentFonts\(\s*sanitizeCompanyDocumentHtml\(/,
      `${rel} must sanitize first and restore fonts second`,
    );
  }
});

test("the CSP admits a stylesheet from this origin and still refuses a remote one", () => {
  const csp = COMPANY_DOCUMENT_HTML_HEADERS["Content-Security-Policy"];
  assert.match(csp, /style-src [^;]*'self'/, "an external stylesheet needs 'self'; inline alone is not enough");
  assert.match(csp, /font-src [^;]*'self'/);
  assert.doesNotMatch(csp, /fonts\.googleapis\.com|https:\/\/\*/, "no remote host may be admitted");
  assert.match(csp, /script-src 'none'/, "loosening style-src must not loosen anything else");
  assert.match(csp, /default-src 'none'/);
});

test("every family this module claims is one the stylesheet actually defines", () => {
  const css = read("public/fonts/interactive-google-fonts.css");
  const defined = new Set(
    Array.from(css.matchAll(/font-family:\s*'([^']+)'/g), (m) => m[1]),
  );
  for (const family of LOCAL_DOCUMENT_FONT_FAMILIES) {
    assert.ok(
      defined.has(family),
      `${family} is advertised but has no @font-face, so a document naming it downloads 139KB for nothing`,
    );
  }
  for (const family of defined) {
    assert.ok(
      (LOCAL_DOCUMENT_FONT_FAMILIES as readonly string[]).includes(family),
      `${family} is self-hosted but unlisted, so a document naming it never gets the stylesheet`,
    );
  }
});

test("every woff2 the stylesheet points at is actually in the repo", () => {
  const css = read("public/fonts/interactive-google-fonts.css");
  const urls = new Set(Array.from(css.matchAll(/url\((\/fonts\/[^)]+)\)/g), (m) => m[1]));
  assert.ok(urls.size > 0, "the stylesheet must reference the local files");
  for (const url of urls) {
    assert.doesNotMatch(url, /^https?:/, "a remote URL here defeats the whole point");
    readFileSync(`public${url}`); // throws if the file was not carried across
  }
  assert.equal(LOCAL_DOCUMENT_FONT_STYLESHEET, "/fonts/interactive-google-fonts.css");
  readFileSync(`public${LOCAL_DOCUMENT_FONT_STYLESHEET}`);
});
