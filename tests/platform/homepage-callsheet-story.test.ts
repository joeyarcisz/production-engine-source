import assert from "node:assert/strict"; // pragma: allowlist secret
import { readFileSync } from "node:fs"; // pragma: allowlist secret
import test from "node:test"; // pragma: allowlist secret
import { CALLSHEET_CANONICAL_URL } from "@/lib/entity"; // pragma: allowlist secret

const homepage = readFileSync("app/page.tsx", "utf8"); // pragma: allowlist secret
const layout = readFileSync("app/layout.tsx", "utf8"); // pragma: allowlist secret
const featureContent = readFileSync("lib/feature-content.ts", "utf8"); // pragma: allowlist secret
const compare = readFileSync("app/compare/studiobinder/page.tsx", "utf8"); // pragma: allowlist secret

function renderedHomeCopy(source: string): string { // pragma: allowlist secret
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // pragma: allowlist secret
} // pragma: allowlist secret

test("homepage no longer claims PE sends or auto-builds the crew call sheet", () => { // pragma: allowlist secret
  const copy = renderedHomeCopy(homepage); // pragma: allowlist secret
  const layoutCopy = renderedHomeCopy(layout); // pragma: allowlist secret
  assert.doesNotMatch(copy, /sends the call sheet/); // pragma: allowlist secret
  assert.doesNotMatch(copy, /Call sheets that build themselves/); // pragma: allowlist secret
  assert.doesNotMatch(copy, /send call sheets/); // pragma: allowlist secret
  assert.doesNotMatch(copy, /the sheet the crew shows up on/); // pragma: allowlist secret
  assert.doesNotMatch(layoutCopy, /send call sheets/); // pragma: allowlist secret
  assert.doesNotMatch(layoutCopy, /crew plan, and call sheet/); // pragma: allowlist secret
}); // pragma: allowlist secret

test("homepage and the call-sheet feature page point crew confirm at CallSheet", () => { // pragma: allowlist secret
  assert.match(homepage, /CALLSHEET_CANONICAL_URL/); // pragma: allowlist secret
  assert.match(homepage, /CALLSHEET_PRODUCT_NAME/); // pragma: allowlist secret
  assert.match(homepage, /Crew confirm and Sun Path/); // pragma: allowlist secret
  assert.match(featureContent, /calltimes\.app/); // pragma: allowlist secret
  assert.match( // pragma: allowlist secret
    featureContent, // pragma: allowlist secret
    /Is Production Engine the call sheet the crew confirms\?/, // pragma: allowlist secret
  ); // pragma: allowlist secret
  assert.match(compare, /Crew confirm and Sun\s+Path are CallSheet/); // pragma: allowlist secret
  assert.equal(CALLSHEET_CANONICAL_URL, "https://calltimes.app/"); // pragma: allowlist secret
}); // pragma: allowlist secret

test("homepage emits Person JSON-LD next to Organization", () => { // pragma: allowlist secret
  assert.match(homepage, /personJsonLd\(\)/); // pragma: allowlist secret
  assert.match(homepage, /organizationJsonLd\(\)/); // pragma: allowlist secret
  assert.match(homepage, /softwareApplicationJsonLd\(\)/); // pragma: allowlist secret
}); // pragma: allowlist secret

test("homepage and root layout titles start with Production Engine", () => { // pragma: allowlist secret
  assert.match(homepage, /title:\s*"Production Engine /); // pragma: allowlist secret
  assert.match(layout, /title: "Production Engine /); // pragma: allowlist secret
  assert.doesNotMatch(renderedHomeCopy(homepage), /\bAI\b/); // pragma: allowlist secret
  assert.doesNotMatch(renderedHomeCopy(layout), /\bAI\b/); // pragma: allowlist secret
  assert.doesNotMatch(renderedHomeCopy(homepage), /\u2014/); // pragma: allowlist secret
  assert.doesNotMatch(renderedHomeCopy(layout), /\u2014/); // pragma: allowlist secret
}); // pragma: allowlist secret
