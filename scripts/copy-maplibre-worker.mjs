/**
 * Copy MapLibre's worker files into public/ so the Locations map can start
 * its worker in production.
 *
 * WHY THIS EXISTS
 * maplibre-gl 6 is ESM-only and finds its worker at runtime as a sibling of
 * its own module: new URL("./maplibre-gl-worker.mjs", import.meta.url). Inside
 * the Next bundle import.meta.url is a /_next/static chunk, and the bundler
 * cannot see that computed URL, so the worker file is never emitted. The
 * worker request 404s and the map draws its frame with no tiles and no pins.
 *
 * The worker imports ./maplibre-gl-shared.mjs, so both files are copied, into
 * a folder named for the installed version. LocationMap points
 * setWorkerUrl at /maplibre/<getVersion()>/, so the worker always matches the
 * bundled main thread, and a version bump can never be served a cached
 * worker from the previous release.
 *
 * Runs as `prebuild` and `predev`. The output is gitignored.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = require.resolve("maplibre-gl/package.json");
const { version } = JSON.parse(readFileSync(pkgPath, "utf8"));
const dist = join(dirname(pkgPath), "dist");
const outRoot = join(root, "public", "maplibre");
const out = join(outRoot, version);

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  copyFileSync(join(dist, file), join(out, file));
}
console.log(`maplibre-gl ${version} worker copied to public/maplibre/${version}/`);
