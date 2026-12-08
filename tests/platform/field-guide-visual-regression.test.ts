import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const hub = readFileSync("app/production-resources/page.tsx", "utf8");
const guide = readFileSync(
  "app/production-resources/[slug]/page.tsx",
  "utf8"
);
const components = readFileSync(
  "app/production-resources/resource-components.tsx",
  "utf8"
);
const styles = readFileSync(
  "app/production-resources/resources.module.css",
  "utf8"
);

const handbookHub = readFileSync("app/production-resources/handbook/page.tsx", "utf8");
const handbookArticle = readFileSync(
  "app/production-resources/handbook/[slug]/page.tsx",
  "utf8"
);
const handbookStyles = readFileSync(
  "app/production-resources/handbook/handbook.module.css",
  "utf8"
);

test("every field guide wears the public site's shell", () => {
  for (const source of [hub, guide, handbookHub, handbookArticle]) {
    assert.match(source, /<SiteNav trialCtaId="[a-z_]+" \/>/);
    assert.match(source, /<SiteFooter trialCtaId="[a-z_]+" \/>/);
    assert.doesNotMatch(source, /ResourceHeader|ResourceFooter|siteAligned/);
  }
  assert.match(components, /<ProductionEngineIcon\b/);
  assert.doesNotMatch(components, /\bCameraMark\b|DWG\./);
  assert.doesNotMatch(styles, /background-image|gradient\(/);
  assert.doesNotMatch(handbookStyles, /background-image|gradient\(/);
});

test("guide headlines stay within the approved content scale", () => {
  assert.match(
    styles,
    /\.guideTitle\s*\{[^}]*font-size: clamp\(38px, 4\.15vw, 52px\)/
  );
  assert.match(
    styles,
    /@media \(max-width: 640px\)[\s\S]*\.guideTitle\s*\{[^}]*font-size: clamp\(32px, 9\.5vw, 38px\)/
  );
  assert.doesNotMatch(styles, /font-size:[^;]*90px/);
});
