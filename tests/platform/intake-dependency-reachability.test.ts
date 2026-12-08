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
    "^5.12.1",
    "GHSA-8r6m-32jq-jx6q, GHSA-474x-hrwr-fgx4 and GHSA-7cfw-w2rf-f3jc are reachable through uploaded DOCX/PPTX XML",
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

test("the full production lock keeps the December 2026 advisory packages above patched floors", () => {
  // Each floor is the first patched version of a GitHub advisory that the
  // public repo's Dependabot raised. Most of these packages arrive
  // transitively through package.json overrides, so dropping an override
  // would quietly bring a vulnerable copy back. This test makes that loud.
  const floors: Array<{ name: string; tooLow: (version: string) => boolean; rule: string }> = [
    {
      name: "unzipper",
      tooLow: (version) => !atLeast(version, "0.12.4"),
      rule: "unzipper must be >=0.12.4 (GHSA-2756-j7rr-9464, Zip Slip)",
    },
    {
      name: "glob",
      tooLow: (version) => !atLeast(version, "14.0.6"),
      rule: "glob must be >=14.0.6 (GHSA-c6wh-w8c3-cv3g, GHSA-qxr8-q827-836c, GHSA-3g3m-2fjr-6pw4)",
    },
    {
      // 3.x and 5.x sit outside both advisories' ranges, which start at 7.0.0.
      name: "minimatch",
      tooLow: (version) => versionTuple(version)[0] >= 7 && !atLeast(version, "11.0.8"),
      rule: "minimatch 7 and later must be >=11.0.8 (GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249)",
    },
    {
      name: "terser",
      tooLow: (version) => versionTuple(version)[0] >= 5 && !atLeast(version, "5.51.3"),
      rule: "terser 5 must be >=5.51.3 (GHSA-6jpm-p5cq-9q44)",
    },
    {
      name: "fast-uri",
      tooLow: (version) => versionTuple(version)[0] === 3 && !atLeast(version, "3.1.9"),
      rule: "fast-uri 3 must be >=3.1.9 (four December 2026 advisories)",
    },
    {
      name: "fast-xml-parser",
      tooLow: (version) => !atLeast(version, "5.12.1"),
      rule: "fast-xml-parser must be >=5.12.1 (GHSA-474x-hrwr-fgx4, GHSA-7cfw-w2rf-f3jc)",
    },
  ];

  for (const { name, tooLow, rule } of floors) {
    const versions = productionVersions(name);
    assert.ok(versions.length > 0, `expected production ${name} packages in the lock`);
    assert.deepEqual(
      versions.filter(({ version }) => tooLow(version)),
      [],
      rule,
    );
  }
});
