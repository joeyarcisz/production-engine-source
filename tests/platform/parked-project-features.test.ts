import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { PROJECT_NAV_DESTINATIONS, filterDestinations, visibleProjectDestinations } from "../../lib/project-nav";
import { EXAMPLE_GUIDE_DESTINATIONS } from "../../lib/example-project-guide";

const parked = ["ask-the-machine", "pre-pro-studio"];
test("parked features are absent from navigation, search and the example guide", () => {
  for (const destinations of [PROJECT_NAV_DESTINATIONS, visibleProjectDestinations(), EXAMPLE_GUIDE_DESTINATIONS, filterDestinations("Ask the Machine"), filterDestinations("Pre-Pro")]) {
    assert.ok(destinations.every(({ key }) => !parked.includes(key)));
  }
  assert.ok(PROJECT_NAV_DESTINATIONS.some(({ route }) => route.endsWith("/pre-pro")), "ordinary production planning remains available");
});

// Execute real entry points and the real parking decision. Every unrelated
// dependency throws if invoked, proving parked routes stop before side effects.
async function loadEntry(path: string) {
  const result = await build({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false,
    plugins: [{ name: "isolate-entry", setup(builder) {
      builder.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return;
        if (args.path.includes("parked-project-features")) return { path: resolve("lib/parked-project-features.ts") };
        return { path: args.path, external: true };
      });
    } }],
  });
  const compiled = { exports: {} as Record<string, (...args: unknown[]) => unknown> };
  runInNewContext(result.outputFiles[0].text, { module: compiled, exports: compiled.exports, Response,
    require(name: string) {
      if (name === "next/navigation") return { notFound() { throw new Error("NEXT_HTTP_ERROR_FALLBACK;404"); } };
      if (name === "@/lib/route-tenant") return { withTenantRoute: (handler: unknown) => handler };
      return new Proxy({}, { get: (_target, key) => key === "__esModule" ? true : () => { throw new Error(`Unexpected dependency: ${name}.${String(key)}`); } });
    },
  });
  return compiled.exports;
}

for (const key of parked) {
  test(`${key} direct page is unavailable before rendering or tenant work`, async () => {
    const page = await loadEntry(`app/app/production/projects/[id]/${key}/page.tsx`);
    await assert.rejects(async () => page.default({ params: Promise.resolve({ id: "qa" }) }), /NEXT_HTTP_ERROR_FALLBACK;404/);
  });
}

test("parked Ask the Machine API does not read a request or call AI", async () => {
  const route = await loadEntry("app/api/admin/cinematography-ask/route.ts");
  const response = await route.POST({ json() { throw new Error("Request must not be read"); } }) as Response;
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Not found" });
});
