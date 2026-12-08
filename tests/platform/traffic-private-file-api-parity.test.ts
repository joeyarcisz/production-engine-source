import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("GLM traffic sidecar and package reads stay admin-only, tenant-scoped private blob paths", () => {
  const cases = [
    {
      file: "app/api/traffic/localizations/[id]/file/route.ts",
      model: "localizationVariant",
      route: "GET /api/traffic/localizations/[id]/file",
    },
    {
      file: "app/api/traffic/packages/[id]/file/route.ts",
      model: "trafficPackage",
      route: "GET /api/traffic/packages/[id]/file",
    },
  ];

  for (const entry of cases) {
    const source = read(entry.file);
    assert.match(source, /authorizeRequest\(\{ adminOnly: true \}\)/);
    assert.match(source, /export const GET = withTenantRoute\(GETInner\)/);
    assert.match(source, new RegExp(`prisma\\.${entry.model}\\.findFirst\\(`));
    assert.doesNotMatch(source, new RegExp(`prisma\\.${entry.model}\\.findUnique\\(`));
    assert.match(source, /streamPrivateBlob\(/);
    assert.match(source, new RegExp(entry.route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(source, /error: "Not found"/);
    assert.match(source, /error: "Server error"/);
  }
});
