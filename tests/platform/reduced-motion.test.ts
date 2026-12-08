import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { filesContaining } from "./source-tree";

/**
 * A looping animation runs until the page closes, so it is the kind a reader
 * turns on the operating system's reduced-motion setting to escape.
 *
 * Three ran unconditionally. A travelling shimmer on the board upload
 * placeholder, an opacity pulse marking the current stage on the client
 * project portal, and smooth scrolling on the app shell. The first two were
 * declared inline, which is why nothing could switch them off: an inline
 * `animation` beats any stylesheet rule short of !important, so the fix was to
 * move each into a class first.
 *
 * This walks the tree rather than listing the three files, so the next
 * infinite animation someone writes has to answer for itself.
 *
 * The question is asked per file, so a file that already carries one escape
 * absorbs a second animation without being asked again. That is a real hole
 * and it is worth knowing where it is: app/globals.css is the file most
 * likely to collect animations, and it has an escape. Closing it properly
 * means matching each animation to the selector switched off under the media
 * query, which is a CSS parser. The second test below does that matching by
 * hand for the two that were inline.
 */

function candidateFiles(): string[] {
  return filesContaining(["app", "components"], [".tsx", ".css"], "infinite");
}

/**
 * Line based on purpose. The first attempt matched the property and its value
 * with one regex, and the character class it used to stop at the end of the
 * declaration excluded the double quote, so `animation: "pulse 2s infinite"`
 * in a JSX style object never matched. That is the form both real offenders
 * were written in, which would have made this gate pass while missing the
 * exact thing it exists to catch.
 *
 * A declaration split across lines is not caught. Worth knowing, not worth
 * a CSS parser: both forms in this codebase are written on one line.
 */
function loopsForever(source: string): boolean {
  return source
    .split("\n")
    .some((line) => line.includes("infinite") && /\banimation/.test(line));
}

test("a looping animation carries a reduced-motion escape in its own file", () => {
  const offenders: string[] = [];
  for (const file of candidateFiles()) {
    const source = readFileSync(file, "utf8");
    if (!loopsForever(source)) continue;
    if (!/prefers-reduced-motion/.test(source)) offenders.push(file);
  }
  assert.deepEqual(
    offenders,
    [],
    `these loop forever with no way for a reader to stop them: ${offenders.join(", ")}`,
  );
});

test("the two animations that were inline are now overridable classes", () => {
  const cases: Array<[string, string]> = [
    ["app/portal/[projectId]/PortalProjectClient.tsx", "portal-stage-current"],
    ["components/admin/board/elements/ImageElement.tsx", "board-upload-shimmer"],
  ];
  for (const [file, className] of cases) {
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      new RegExp(`\\.${className}\\s*\\{[^}]*animation:`),
      `${file} must declare the animation on .${className}`,
    );
    assert.doesNotMatch(
      source,
      /style=\{\{[^}]*animation:|animation: "[a-zA-Z-]+ [\d.]+m?s/,
      `${file} still sets animation inline, which no media query can override`,
    );
    assert.match(
      source,
      new RegExp(
        `@media \\(prefers-reduced-motion: reduce\\)[\\s\\S]{0,200}\\.${className}[\\s\\S]{0,80}animation: none`,
      ),
      `${file} must switch .${className} off under reduced motion`,
    );
  }
});

test("the app shell stops animating the scroll when asked", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]{0,200}\.app-shell-main[\s\S]{0,60}scroll-behavior: auto/,
    "the shell asks for smooth scrolling unconditionally without this",
  );
});
