#!/usr/bin/env node
// The price bands in lib/estimator-calibration-data.ts are one company's
// price history: typical totals and spreads for past real jobs, keyed by
// project archetype. lib/estimate-price-check.ts keeps that table on the
// server, and browser code is meant to import only its types. This script
// scans the built browser code for the band table's own keys, so a leak
// (a stray value import, a bundler pulling in the whole module, etc.) fails
// the build instead of shipping quietly.
//
//   node scripts/check-built-price-bands.mjs                 .next/static, after next build
//   node scripts/check-built-price-bands.mjs --url <origin>  the scripts a live /estimator links
//   node scripts/check-built-price-bands.mjs --static-dir <path>  scan this directory instead

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const CALIBRATION_DATA_PATH = "lib/estimator-calibration-data.ts";

export function readBandKeys(sourceText) {
  const keys = [];
  const re = /^\s*"([a-z0-9_]+)":\s*\{/gm;
  let match;
  while ((match = re.exec(sourceText)) !== null) keys.push(match[1]);
  return keys;
}

export function findBandKeys(text, keys) {
  return keys.filter((key) => text.includes(key));
}

function jsFilesUnder(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { recursive: true });
  } catch {
    throw new Error(`missing ${dir}; run next build first`);
  }
  return entries
    .filter((file) => String(file).endsWith(".js"))
    .map((file) => join(dir, String(file)))
    .filter((file) => statSync(file).isFile());
}

async function scanUrl(origin, keys) {
  const page = await fetch(new URL("/estimator", origin), { headers: { "cache-control": "no-cache" } });
  if (!page.ok) throw new Error(`GET ${page.url} returned ${page.status}`);
  const html = await page.text();
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  const urls = [...new Set(srcs.map((src) => new URL(src, origin).href))];
  const hits = [];
  for (const url of urls) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`GET ${url} returned ${res.status}`);
    const text = await res.text();
    const found = findBandKeys(text, keys);
    if (found.length > 0) hits.push({ from: url, keys: found });
  }
  return { total: urls.length, hits };
}

function flag(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function report(total, hits, label) {
  if (hits.length > 0) {
    console.error(
      `Found price band keys in ${hits.length} built browser ${label}:\n` +
        hits.map((hit) => `  ${hit.from}: ${hit.keys.join(", ")}`).join("\n"),
    );
    process.exit(1);
  }
  console.log(`No price band keys in ${total} built browser ${label}.`);
}

async function main() {
  const url = flag("--url");
  const staticDir = flag("--static-dir") ?? ".next/static";

  const keys = readBandKeys(readFileSync(CALIBRATION_DATA_PATH, "utf8"));
  if (keys.length === 0) throw new Error(`found no price band keys in ${CALIBRATION_DATA_PATH}`);

  if (url) {
    const { total, hits } = await scanUrl(url, keys);
    report(total, hits, "files");
    return;
  }

  const files = jsFilesUnder(staticDir);
  const hits = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const found = findBandKeys(text, keys);
    if (found.length > 0) hits.push({ from: file, keys: found });
  }
  report(files.length, hits, "files");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`check-built-price-bands: ${error.message}`);
    process.exit(2);
  });
}
