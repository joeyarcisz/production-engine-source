#!/usr/bin/env node
// Fails when the built (or served) stylesheet is missing a selector that
// app/globals.css declares, i.e. the CSS was compiled from a different
// globals.css than the one in this checkout.
//
// On 2026-09-18 three production builds were READY on the right commit yet
// served CSS built from the previous globals.css: Turbopack's build cache,
// restored by Vercel from an earlier deploy, supplied the old globals.css text
// while Tailwind scanned current sources (the cache is turned off in
// next.config.ts). Deploy state and commit SHA both said shipped; only the
// stylesheet could say otherwise, so this reads the stylesheet.
//
//   node scripts/check-built-css.mjs                 .next/static, after next build
//   node scripts/check-built-css.mjs --url <origin>  the sheets a live /sign-in links
//
// Add --ref <commit> to compare against globals.css at that commit instead of
// the working tree; after a deploy, pass the commit that deploy built.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";

// Tailwind at-rules whose bodies are templates, not rules emitted as written.
const TEMPLATE_AT_RULES = /^(-\w+-)?keyframes$|^utility$|^custom-variant$/;

// One spelling for both sides, covering every rewrite lightningcss made to
// globals.css when minifying it: combinator whitespace, `(even)` as `(2n)`,
// `::after` as `:after`, and `[class*="a:b"]` as `[class*=a\:b]`.
export function normalizeSelector(selector) {
  return selector
    .replace(/\s+/g, " ")
    .replace(/\s*([>+~,])\s*/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\(even\)/g, "(2n)")
    .replace(/::(before|after|first-line|first-letter)\b/g, ":$1")
    .replace(
      /\[([-\w]+)([*^$~|]?=)(["']?)((?:\\.|[^\]"'\\])*)\3\]/g,
      (_, name, op, _quote, value) => `[${name}${op}${value.replace(/\\(.)/g, "$1")}]`,
    )
    .trim();
}

export function sourceSelectors(css) {
  const selectors = new Set();
  postcss.parse(css).walkRules((rule) => {
    for (let node = rule.parent; node; node = node.parent) {
      if (node.type === "atrule" && TEMPLATE_AT_RULES.test(node.name)) return;
    }
    for (const selector of rule.selectors) selectors.add(normalizeSelector(selector));
  });
  return [...selectors];
}

// A selector counts only as a whole item of a selector list, so `.b` is not
// satisfied by `.a .b{` or `:is(.a,.b){`.
function hasSelector(built, selector) {
  for (let i = built.indexOf(selector); i !== -1; i = built.indexOf(selector, i + 1)) {
    const before = i === 0 ? "}" : built[i - 1];
    const after = built[i + selector.length];
    if ("{};,/".includes(before) && (after === "{" || after === ",")) return true;
  }
  return false;
}

export function missingSelectors(sourceCss, builtCss) {
  const built = normalizeSelector(builtCss);
  return sourceSelectors(sourceCss).filter((selector) => !hasSelector(built, selector));
}

function builtSheets(dir) {
  const files = readdirSync(dir, { recursive: true })
    .filter((file) => String(file).endsWith(".css"))
    .map((file) => join(dir, String(file)));
  if (files.length === 0) throw new Error(`no .css files under ${dir}; run next build first`);
  return { from: `${files.length} sheets under ${dir}`, css: files.map((f) => readFileSync(f, "utf8")).join("\n") };
}

async function liveSheets(origin) {
  const page = await fetch(new URL("/sign-in", origin), { headers: { "cache-control": "no-cache" } });
  if (!page.ok) throw new Error(`GET ${page.url} returned ${page.status}`);
  const html = await page.text();
  const hrefs = [...new Set(html.match(/\/_next\/static\/[^"'\s?]+\.css/g) ?? [])];
  if (hrefs.length === 0) throw new Error(`${page.url} links no stylesheet`);
  const sheets = await Promise.all(
    hrefs.map(async (href) => {
      const res = await fetch(new URL(href, origin));
      if (!res.ok) throw new Error(`GET ${res.url} returned ${res.status}`);
      return res.text();
    }),
  );
  const deployment = html.match(/dpl_[A-Za-z0-9]+/)?.[0] ?? "unknown deployment";
  return { from: `${hrefs.join(", ")} (${deployment})`, css: sheets.join("\n") };
}

function flag(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main() {
  const url = flag("--url");
  const ref = flag("--ref");
  const { from, css } = url ? await liveSheets(url) : builtSheets(".next/static");
  const source = ref
    ? execFileSync("git", ["show", `${ref}:app/globals.css`], { encoding: "utf8" })
    : readFileSync("app/globals.css", "utf8");
  const total = sourceSelectors(source).length;
  if (total === 0) throw new Error("found no selectors in app/globals.css");
  const missing = missingSelectors(source, css);
  if (missing.length > 0) {
    console.error(
      `Stylesheet is missing ${missing.length} of ${total} selectors from app/globals.css` +
        ` at ${ref ?? "the working tree"}.\n` +
        `It was compiled from a different globals.css. Read: ${from}\n` +
        missing.slice(0, 20).map((s) => `  ${s}`).join("\n"),
    );
    process.exit(1);
  }
  console.log(`Stylesheet carries all ${total} selectors from app/globals.css. Read: ${from}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`check-built-css: ${error.message}`);
    process.exit(1);
  });
}
