import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/*
 * The project shell's sticky rows sit above every page in
 * app/app/production/projects/[id]/, inside a pane that is already a viewport
 * minus the top bar. A page sized to the viewport (h-screen, 100vh) therefore
 * overflows by the whole height of that chrome: on the Board that was 240px at
 * 1280x800, with the zoom chip and the trash can below the fold. A page that
 * wants the full remaining height marks its root `.project-shell-fill` and the
 * rule in app/globals.css sizes the chain for it. These checks keep the marker,
 * the rule and the shell hook together, and keep viewport units out.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PROJECT_PAGES = path.join(ROOT, "app/app/production/projects/[id]");
const read = (relative: string) => readFileSync(path.join(ROOT, relative), "utf8");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(full);
    return entry.name.endsWith(".tsx") ? [full] : [];
  });
}

test("no page under the project shell sizes itself to the viewport", () => {
  const offenders = tsxFiles(PROJECT_PAGES).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /\bh-screen\b|\b100d?vh\b/.test(line))
      .map(({ index }) => `${path.relative(ROOT, file)}:${index + 1}`),
  );
  assert.deepEqual(offenders, []);
});

test("every Board root fills the pane through the shell", () => {
  const board = read("app/app/production/projects/[id]/board/BoardPageClient.tsx");
  // Loading, error and the board itself.
  assert.equal(board.match(/className="project-shell-fill /g)?.length, 3);
});

test("every project page grows its shell to the pane floor, never past it", () => {
  const css = read("app/globals.css");
  assert.match(
    css,
    /\.app-shell-main:has\(> \.project-shell\) \{\s*display: flex;\s*flex-direction: column;/,
  );
  // Grow to the floor, never shrink: a long tab must still scroll the pane.
  assert.match(
    css,
    /\.app-shell-main:has\(> \.project-shell\) > \.project-shell \{\s*flex: 1 0 auto;\s*min-height: 0;/,
  );
});

test("the fill marker has a rule and the shell carries its hook", () => {
  const css = read("app/globals.css");
  assert.match(
    css,
    /\.app-shell-main:has\(> \.project-shell > main > \.project-shell-fill\) > \.project-shell \{\s*flex: 1 1 0;\s*min-height: 0;/,
  );
  // Safari sizes <main> from the fill root's min-height: 100% without this.
  assert.match(
    css,
    /\.app-shell-main:has\(> \.project-shell > main > \.project-shell-fill\) > \.project-shell > main \{\s*min-height: 0;/,
  );
  assert.match(
    read("components/admin/production/project-shell/ProjectShell.tsx"),
    /<div className="project-shell flex /,
  );
});
