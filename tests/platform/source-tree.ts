import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Walk the source tree for gates that ask a question of every file rather
 * than a listed few.
 *
 * The first versions of those gates shelled out to ripgrep. It is installed
 * on the runner that executes `npm run check`, because two scripts there use
 * it, and it is not installed on the one that executes `npm test`, so both
 * gates failed with spawnSync rg ENOENT and proved nothing. A test that can
 * only run where a binary happens to exist is not a gate, so this walks with
 * node:fs and has no dependency to be missing.
 *
 * Not honouring .gitignore is the one behaviour difference from ripgrep.
 * SKIP covers the generated and vendored directories that matters for, and
 * the roots callers pass are source directories in the first place.
 */
const SKIP = new Set([
  "node_modules",
  ".next",
  ".git",
  ".vercel",
  "dist",
  "build",
  "coverage",
  "test-results",
  "playwright-report",
]);

function walk(dir: string, extensions: string[], out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // a root that does not exist is not a failure of the caller's rule
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".well-known") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      walk(path, extensions, out);
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(path);
    }
  }
}

/** Every file under `roots` whose name ends in one of `extensions`. */
export function sourceFiles(roots: string[], extensions: string[]): string[] {
  const out: string[] = [];
  for (const root of roots) walk(root, extensions, out);
  return out.sort();
}

/**
 * The subset of those files whose text contains `needle`. Replaces `rg -l`:
 * callers use it to skip reading files that cannot possibly match, then apply
 * their real rule to what comes back.
 */
export function filesContaining(
  roots: string[],
  extensions: string[],
  needle: string,
): string[] {
  return sourceFiles(roots, extensions).filter((file) =>
    readFileSync(file, "utf8").includes(needle),
  );
}
