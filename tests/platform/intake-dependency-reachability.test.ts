import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

type LockPackage = {
  version?: string;
  dev?: boolean;
};

function versionTuple(version: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  assert.ok(match, `expected a semantic version, received ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function atLeast(version: string, floor: string): boolean {
  const actual = versionTuple(version);
  const minimum = versionTuple(floor);
  for (let index = 0; index < actual.length; index += 1) {
    if (actual[index]! > minimum[index]!) return true;
    if (actual[index]! < minimum[index]!) return false;
  }
  return true;
}

function productionVersions(packageName: string) {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
    packages: Record<string, LockPackage>;
  };
  const packagePath = new RegExp(
    `(?:^|/)node_modules/${packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
  );
  return Object.entries(lock.packages)
    .filter(([path, metadata]) => metadata.dev !== true && packagePath.test(path))
    .map(([path, metadata]) => ({ path, version: metadata.version ?? "" }));
}

test("untrusted intake uses patched XML and image parsers", () => {
  const source = readFileSync("lib/intake-document-extraction.ts", "utf8");
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    dependencies: Record<string, string>;
  };

  assert.match(source, /from "fast-xml-parser"/);
  assert.match(source, /from "sharp"/);
  assert.equal(
    pkg.dependencies["fast-xml-parser"],
    "^5.10.1",
    "GHSA-8r6m-32jq-jx6q is reachable through uploaded DOCX/PPTX XML",
  );
  assert.equal(
    pkg.dependencies.sharp,
    "^0.35.3",
    "GHSA-f88m-g3jw-g9cj is reachable through uploaded image metadata",
  );
});

test("the brace-expansion advisory has no application import edge", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    dependencies: Record<string, string>;
  };
  const extraction = readFileSync("lib/intake-document-extraction.ts", "utf8");

  assert.equal(pkg.dependencies["brace-expansion"], undefined);
  assert.doesNotMatch(extraction, /brace-expansion/);
});

test("the full production lock keeps high-advisory parser packages above patched floors", () => {
  const sharp = productionVersions("sharp");
  const undici = productionVersions("undici");
  const braces = productionVersions("brace-expansion");

  assert.ok(sharp.length > 0, "expected production sharp packages in the lock");
  assert.ok(undici.length > 0, "expected production undici packages in the lock");
  assert.ok(
    braces.length > 0,
    "expected production brace-expansion packages in the lock",
  );

  assert.deepEqual(
    sharp.filter(({ version }) => !atLeast(version, "0.35.0")),
    [],
    "every production sharp must be >=0.35.0",
  );
  assert.deepEqual(
    undici.filter(({ version }) => {
      const [major] = versionTuple(version);
      if (major === 6) return !atLeast(version, "6.28.0");
      if (major === 7) return !atLeast(version, "7.29.0");
      return major < 6;
    }),
    [],
    "production undici 6 must be >=6.28.0 and undici 7 must be >=7.29.0",
  );
  assert.deepEqual(
    braces.filter(({ version }) => {
      const [major] = versionTuple(version);
      if (major === 1) return !atLeast(version, "1.1.18");
      if (major === 2) return !atLeast(version, "2.1.4");
      if (major === 5) return !atLeast(version, "5.0.9");
      return major < 5;
    }),
    [],
    "production brace-expansion must use patched 1.x, 2.x, or >=5.0.9",
  );
});
