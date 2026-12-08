import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");
const brandSurfaces = [
  "app/page.tsx",
  "app/features/feature-components.tsx",
  "components/marketing/SiteChrome.tsx",
  "app/production-resources/resource-components.tsx",
  "components/icons.tsx",
];

test("public brand placements use the shared PE identity instead of retired camera marks", () => {
  for (const file of brandSurfaces) {
    const source = read(file);
    assert.doesNotMatch(source, /\b(?:CameraMark|IconCamera34|GearPlayLogo)\b/, file);
    assert.match(source, /ProductionEngine(?:Icon|Mark)/, file);
  }
  const home = read("app/page.tsx");
  const features = read("app/features/feature-components.tsx");
  // The nav and footer every public page shares.
  const chrome = read("components/marketing/SiteChrome.tsx");
  for (const [source, name] of [[home, "PeCta"], [features, "FeatureCta"], [chrome, "Brand"], [chrome, "SiteFooter"]]) {
    const start = source.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `${name} is missing`);
    const component = source.slice(start);
    assert.match(component.slice(0, component.indexOf("\n}\n") + 2), /<ProductionEngineIcon\b/, name);
  }
  for (const name of ["SiteNav", "AuthPage"]) {
    const start = chrome.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `${name} is missing`);
    const component = chrome.slice(start);
    assert.match(component.slice(0, component.indexOf("\n}\n") + 2), /<Brand \/>/, `${name} renders the shared brand`);
  }
});

test("portal and toolkit identity examples cannot reintroduce the retired logo", () => {
  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
  }
  for (const file of walk("app/portal").filter(file => file.endsWith(".tsx"))) {
    assert.doesNotMatch(read(file), /GearPlayLogo|CameraMark|IconCamera34/, file);
  }
  const toolkit = read("app/brand-toolkit/elements.tsx");
  assert.doesNotMatch(toolkit, /\b(?:IconCamera34|CameraMark)\b/, "Retired camera logos must not remain in the toolkit");
});
