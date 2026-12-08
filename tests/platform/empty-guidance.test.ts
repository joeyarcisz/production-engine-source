/**
 * A prop that exists only to be thrown away must not ship again.
 *
 * WHAT WENT WRONG
 * Three finance components accepted an explanatory `emptyDetail` / `emptyLabel`
 * prop and discarded it on the first line of the body:
 *
 *   components/admin/finance/FinanceCardLayout.tsx   void emptyLabel; return null
 *   components/admin/finance/FinancialOS.tsx         void emptyDetail;  (x3)
 *
 * Thirteen written explanations across app/app/financials/** were computed on
 * every render and never reached a pixel, and FinanceCardRecordTable went
 * further: with no rows it returned null, so /app/financials on a brand-new
 * workspace rendered one setup warning and three tables that silently did not
 * exist. The copy was already written. Nothing displayed it.
 *
 * WHY THE GUARD IS STRUCTURAL, NOT A COPY CHECK
 * Pinning the strings would pass the day someone deletes the render again and
 * leaves the strings at the call sites. The failure mode is a prop DECLARED and
 * NOT CONSUMED, so that is what is tested: every prop each component declares
 * must be destructured out of the parameter list AND referenced in the body.
 * `void x;` fails it, and so does the quieter version where a prop stays in the
 * type and is never destructured at all. TypeScript reports neither.
 */
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AttentionQueue,
  OperatingRows,
  TimelineStream,
} from "../../components/admin/finance/FinancialOS";
import { FinanceCardRecordTable } from "../../components/admin/finance/FinanceCardLayout";

/**
 * Every surface that owns the money empty states. Both directories, because
 * the components and their call sites drifted apart once already.
 */
const GUARDED_DIRECTORIES = [
  "components/admin/finance",
  "app/app/financials",
];

function tsxFilesUnder(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (full.endsWith(".tsx")) found.push(full);
    }
  };
  walk(join(process.cwd(), dir));
  return found;
}

/** Index of the character closing the bracket opened at `start`. */
function closingIndex(
  source: string,
  start: number,
  open: string,
  close: string,
): number {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === open) depth += 1;
    else if (source[i] === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Prop names declared at the top level of an inline props type literal.
 *
 * Depth-aware on purpose: `Parameters<typeof CockpitSubnav>[0]["active"]` and
 * nested object types must not contribute phantom prop names.
 */
export function declaredPropNames(typeLiteral: string): string[] {
  const inner = typeLiteral.slice(1, -1);
  const depth = { curly: 0, paren: 0, square: 0, angle: 0 };
  const names: string[] = [];
  let atSlotStart = true;

  for (let i = 0; i < inner.length; i += 1) {
    const char = inner[i];
    if (char === "{") depth.curly += 1;
    else if (char === "}") depth.curly -= 1;
    else if (char === "(") depth.paren += 1;
    else if (char === ")") depth.paren -= 1;
    else if (char === "[") depth.square += 1;
    else if (char === "]") depth.square -= 1;
    else if (char === "<") depth.angle += 1;
    else if (char === ">") depth.angle = Math.max(0, depth.angle - 1);

    const topLevel =
      depth.curly === 0 &&
      depth.paren === 0 &&
      depth.square === 0 &&
      depth.angle === 0;

    if (topLevel && atSlotStart && /[A-Za-z_$]/.test(char)) {
      const slot = /^([A-Za-z_$][\w$]*)\s*\??\s*:/.exec(inner.slice(i));
      if (slot) names.push(slot[1]);
    }

    if (char === ";" || char === "," || char === "\n") atSlotStart = true;
    else if (!/\s/.test(char)) atSlotStart = false;
  }

  return [...new Set(names)];
}

interface ComponentShape {
  file: string;
  name: string;
  /** The destructuring pattern, e.g. `{ title, rows, emptyLabel }`. */
  pattern: string;
  /** The inline props type literal. */
  typeLiteral: string;
  /** The function body, braces included. */
  body: string;
}

/**
 * Every `function Name({ ... }: { ... }) { ... }` in one file.
 *
 * Capitalised names only: these are the components. A helper taking a plain
 * value has no props to discard.
 */
export function componentsWithInlineProps(source: string, file: string): ComponentShape[] {
  const shapes: ComponentShape[] = [];
  const declaration = /\bfunction\s+([A-Z][\w$]*)\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = declaration.exec(source))) {
    const parenOpen = source.indexOf("(", match.index);
    const parenClose = closingIndex(source, parenOpen, "(", ")");
    if (parenClose < 0) continue;

    const params = source.slice(parenOpen + 1, parenClose);
    if (params.trim()[0] !== "{") continue;

    const patternOpen = parenOpen + 1 + params.indexOf("{");
    const patternClose = closingIndex(source, patternOpen, "{", "}");
    if (patternClose < 0 || patternClose > parenClose) continue;

    const afterPattern = source.slice(patternClose + 1, parenClose);
    const typeOffset = afterPattern.indexOf("{");
    if (typeOffset < 0) continue;
    const typeOpen = patternClose + 1 + typeOffset;
    const typeClose = closingIndex(source, typeOpen, "{", "}");
    if (typeClose < 0) continue;

    const bodyOpen = source.indexOf("{", parenClose);
    const bodyClose = closingIndex(source, bodyOpen, "{", "}");
    if (bodyClose < 0) continue;

    shapes.push({
      file,
      name: match[1],
      pattern: source.slice(patternOpen, patternClose + 1),
      typeLiteral: source.slice(typeOpen, typeClose + 1),
      body: source.slice(bodyOpen, bodyClose + 1),
    });
  }

  return shapes;
}

const mentions = (haystack: string, name: string) =>
  new RegExp(`\\b${name}\\b`).test(haystack);

describe("finance components cannot declare a prop they discard", () => {
  const shapes = GUARDED_DIRECTORIES.flatMap((dir) =>
    tsxFilesUnder(dir).flatMap((file) =>
      componentsWithInlineProps(
        readFileSync(file, "utf8"),
        file.slice(process.cwd().length + 1),
      ),
    ),
  );

  test("the guard actually found components to check", () => {
    // A parser that silently matches nothing is a guard that passes forever.
    assert.ok(
      shapes.length >= 12,
      `expected the finance surfaces to yield components, found ${shapes.length}`,
    );
    const names = new Set(shapes.map((shape) => shape.name));
    for (const required of [
      "FinanceCardRecordTable",
      "AttentionQueue",
      "TimelineStream",
      "OperatingRows",
    ]) {
      assert.ok(names.has(required), `${required} must be under the guard`);
    }
  });

  test("every declared prop is destructured and used", () => {
    const offences: string[] = [];
    for (const shape of shapes) {
      for (const prop of declaredPropNames(shape.typeLiteral)) {
        if (!mentions(shape.pattern, prop)) {
          offences.push(
            `${shape.file} ${shape.name}: declares "${prop}" and never destructures it`,
          );
          continue;
        }
        if (!mentions(shape.body, prop)) {
          offences.push(
            `${shape.file} ${shape.name}: destructures "${prop}" and never uses it`,
          );
        }
      }
    }
    assert.deepEqual(
      offences,
      [],
      `render these props or delete them:\n${offences.join("\n")}`,
    );
  });

  test("no component voids a value to silence the compiler", () => {
    // `void x;` is how all four of these were hidden. It reads as intentional,
    // which is exactly why it survived review.
    const offences: string[] = [];
    for (const dir of GUARDED_DIRECTORIES) {
      for (const file of tsxFilesUnder(dir)) {
        const source = readFileSync(file, "utf8");
        for (const hit of source.matchAll(/^\s*void\s+([A-Za-z_$][\w$]*)\s*;/gm)) {
          offences.push(
            `${file.slice(process.cwd().length + 1)}: void ${hit[1]};`,
          );
        }
      }
    }
    assert.deepEqual(offences, [], offences.join("\n"));
  });
});

describe("an empty money section still explains itself", () => {
  const EMPTY_TITLE = "No unpaid crew.";
  const EMPTY_DETAIL = "Crew you have booked bill you here.";

  test("AttentionQueue renders both lines with no items", () => {
    const markup = renderToStaticMarkup(
      createElement(AttentionQueue, {
        title: "Needs attention",
        items: [],
        emptyTitle: EMPTY_TITLE,
        emptyDetail: EMPTY_DETAIL,
      }),
    );
    assert.match(markup, /Needs attention/);
    assert.ok(markup.includes(EMPTY_TITLE));
    assert.ok(markup.includes(EMPTY_DETAIL));
  });

  test("TimelineStream renders both lines with no groups", () => {
    const markup = renderToStaticMarkup(
      createElement(TimelineStream, {
        title: "From wrap to paid",
        groups: [{ label: "Closeouts", items: [] }],
        emptyTitle: EMPTY_TITLE,
        emptyDetail: EMPTY_DETAIL,
      }),
    );
    assert.ok(markup.includes(EMPTY_TITLE));
    assert.ok(markup.includes(EMPTY_DETAIL));
  });

  test("OperatingRows renders both lines with no rows", () => {
    const markup = renderToStaticMarkup(
      createElement(OperatingRows, {
        title: "Crew waiting to be paid",
        rows: [],
        emptyTitle: EMPTY_TITLE,
        emptyDetail: EMPTY_DETAIL,
      }),
    );
    assert.ok(markup.includes(EMPTY_TITLE));
    assert.ok(markup.includes(EMPTY_DETAIL));
  });

  test("FinanceCardRecordTable keeps its heading instead of vanishing", () => {
    const markup = renderToStaticMarkup(
      createElement(FinanceCardRecordTable, {
        title: "Crew pay",
        rows: [],
        emptyLabel: EMPTY_DETAIL,
      }),
    );
    // The reported defect was `return null`: the whole section disappeared.
    assert.notEqual(markup.trim(), "");
    assert.match(markup, /Crew pay/);
    assert.ok(markup.includes(EMPTY_DETAIL));
  });
});

describe("every money page passes real guidance, not a placeholder", () => {
  const CALL_SITES = [
    "app/app/financials/page.tsx",
    "app/app/financials/payroll/page.tsx",
    "app/app/financials/procurement/page.tsx",
    "app/app/financials/revenue/page.tsx",
    "app/app/financials/cashflow/page.tsx",
  ];

  test("no empty-state prop is passed an empty or one-word string", () => {
    const offences: string[] = [];
    for (const relative of CALL_SITES) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      for (const hit of source.matchAll(
        /\b(emptyLabel|emptyTitle|emptyDetail)="([^"]*)"/g,
      )) {
        if (hit[2].trim().split(/\s+/).length < 4) {
          offences.push(`${relative}: ${hit[1]}="${hit[2]}"`);
        }
      }
    }
    assert.deepEqual(offences, [], offences.join("\n"));
  });

  test("the overview's collapsing tables all carry an emptyLabel", () => {
    const source = readFileSync(
      join(process.cwd(), "app/app/financials/page.tsx"),
      "utf8",
    );
    const tables = source.match(/<FinanceCardRecordTable\b/g) ?? [];
    const labels = source.match(/\bemptyLabel=/g) ?? [];
    assert.ok(tables.length > 0, "the overview must still render record tables");
    assert.equal(
      labels.length,
      tables.length,
      "every record table on /app/financials needs its own empty-state sentence",
    );
  });
});
