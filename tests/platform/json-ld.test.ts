import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { serializeJsonLd } from "@/lib/json-ld";

/**
 * PE had four ways to put JSON-LD inside a script tag: two pages passed
 * JSON.stringify straight into dangerouslySetInnerHTML, two escaped `<` inline,
 * one rendered the JSON as a JSX child. Every one of them is a place where a
 * string from the database lands between <script> and </script>, and
 * JSON.stringify does not escape `<`.
 */

test("a closing script tag inside the data cannot close the real one", () => {
  const out = serializeJsonLd({ name: "Kit </script><img src=x onerror=alert(1)>" });
  assert.doesNotMatch(out, /<\/script>/i);
  assert.doesNotMatch(out, /</);
  assert.doesNotMatch(out, />/);
  // Still the same data to anything that parses it.
  assert.equal(
    JSON.parse(out).name,
    "Kit </script><img src=x onerror=alert(1)>",
  );
});

test("the line separators are escaped too", () => {
  const separators = String.fromCharCode(0x2028) + String.fromCharCode(0x2029);
  const raw = `a${separators[0]}b${separators[1]}c`;
  const out = serializeJsonLd({ note: raw });
  // Written from code points for the same reason lib/json-ld.ts does: a raw
  // U+2028 is a line terminator and cannot sit inside a regex literal.
  assert.ok(!out.includes(separators[0]) && !out.includes(separators[1]));
  assert.equal(JSON.parse(out).note, raw);
});

test("an ampersand is left alone", () => {
  // Not special inside a script element, and escaping it makes every title
  // unreadable in view source for no gain.
  assert.match(serializeJsonLd({ name: "Lights & Grip" }), /Lights & Grip/);
});

test("ordinary data round-trips unchanged", () => {
  const data = {
    "@context": "https://schema.org",
    "@graph": [{ "@type": "Product", name: "ARRI SkyPanel S60-C", offers: null }],
  };
  assert.deepEqual(JSON.parse(serializeJsonLd(data)), data);
});

/** Every .tsx under app/, so a new page cannot quietly reintroduce a spelling. */
function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...tsxFiles(path));
    else if (entry.endsWith(".tsx")) out.push(path);
  }
  return out;
}

test("every JSON-LD block in the app goes through the helper", () => {
  const offenders: string[] = [];
  for (const path of tsxFiles("app")) {
    const source = readFileSync(path, "utf8");
    if (!source.includes("application/ld+json")) continue;
    // The block and its payload sit within a few lines of each other; reading
    // the whole file is enough and needs no parser.
    if (!source.includes("serializeJsonLd(")) offenders.push(path);
    if (/JSON\.stringify\([^)]*\)\.replace\(\/</.test(source)) {
      offenders.push(`${path} (inline escape)`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `These pages emit JSON-LD without lib/json-ld.ts: ${offenders.join(", ")}. ` +
      `JSON.stringify does not escape "<", and a title typed by a workspace ` +
      `admin is what ends up in there.`,
  );
});
