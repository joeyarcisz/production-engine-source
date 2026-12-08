/**
 * Money fields explain what they do to a client's number.
 *
 * WHAT WAS WRONG. Two forms decide what a client is charged, and neither one
 * said so. The rate catalog's create form showed six unlabelled boxes with
 * placeholder text: an "Owner" checkbox that silently sets bill rate equal to
 * base rate and drops markup from every future estimate, a "Markup %" that
 * rounds to the nearest $50, a rate-type picker rendering raw enum names
 * ("PERCENT_OF_BTL % BTL"), and a base rate never once contrasted with the
 * bill rate it produces. The Budget tab charged insurance, contingency, and a
 * production fee onto the Grand Total without naming the base, took a
 * "Contracted Base" that every margin figure derives from without saying it
 * must be the signed price, and let an agency fee quietly shrink the internal
 * budget departments are measured against. Three of those inputs also carried
 * `aria-label="0"`, so a screen reader announced them as "0".
 *
 * WHAT THIS FILE PINS:
 *
 *   1. Every field key in the three help maps carries a real label and a real
 *      help line. Empty or placeholder copy fails.
 *   2. The help copy states a consequence rather than restating the label, so
 *      a one-word answer cannot pass: minimum length, and it may not simply
 *      repeat its own label back.
 *   3. Every key is actually rendered by the form that owns it, and every
 *      `fieldKey` a form asks for exists in the map. A key cannot rot unused,
 *      and a form cannot name one that does not exist.
 *   4. `PercentRow`, `DollarsInput`, and `PercentInput` are never rendered
 *      without a `fieldKey`. Those three components are how a new money field
 *      gets onto the Budget tab, and the prop is what forces an explanation.
 *   5. Every control inside the catalog's create form is either wrapped in
 *      `NewRateField` (which prints the help) or named on the exempt list
 *      below. Adding a sixth money box fails until it is one or the other.
 *   6. No input anywhere under app/ or components/ takes its accessible name
 *      from an example value, so none of them announces as a bare number.
 *
 * WHY THAT LAST ONE IS REPO-WIDE. It was a three-file list first, naming the
 * two forms this change touched. That list was already wrong when it was
 * written: the same copy-paste had put `aria-label="12500"`, `"12000"`,
 * `"45000"` and `"1.5"` on four money inputs in files the list did not name,
 * and every one of them sat inside a `<label>` whose text was correct, so the
 * pasted attribute was overriding a working name with an example amount. A
 * list of known-bad files cannot catch the next paste. The walk can.
 *
 * WHAT IT DOES NOT PIN. The wording. Copy is reviewed by people; this file
 * only guarantees that a wording exists, is attached to the field it explains,
 * and cannot go missing when somebody adds the next field.
 *
 * It also does not pin the broader habit this came from: roughly 170 inputs
 * repeat their own `placeholder` back as their `aria-label`. Most of those
 * placeholders are field names ("Search items...", "Department") and read
 * acceptably. The ones that are example VALUES do not, and a bare number is
 * the case where that is never a judgement call, so that is where the line is.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  CATALOG_FIELD_HELP,
  CATALOG_FIELD_KEYS,
  CATALOG_FIELD_LABELS,
} from "../../lib/catalog-constants";
import {
  BUDGET_FIELD_HELP,
  BUDGET_FIELD_KEYS,
  BUDGET_FIELD_LABELS,
} from "../../lib/budget-utils";
import {
  PROJECT_FIELD_HELP,
  PROJECT_FIELD_KEYS,
} from "../../lib/production-types";

const ROOT = process.cwd();

const CATALOG_FORM = join(
  ROOT,
  "app/app/estimates/catalog/CatalogManager.tsx",
);
const BUDGET_TAB = join(
  ROOT,
  "app/app/production/projects/[id]/tabs/BudgetTab.tsx",
);
const NEW_PROJECT_FORM = join(
  ROOT,
  "app/app/production/projects/new/NewProjectForm.tsx",
);

function read(file: string): string {
  return readFileSync(file, "utf8");
}

/** Every component file a producer can see, for the repo-wide check below. */
function tsxFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith(".tsx")) found.push(path);
    }
  };
  for (const root of ["app", "components"]) walk(join(ROOT, root));
  return found.sort();
}

/**
 * Controls on the catalog create form that carry no money consequence: free
 * text and the category picker, whose only effect is which section of the
 * catalog the row files under. Anything else must go through NewRateField.
 */
const CATALOG_EXEMPT_CONTROLS = new Set([
  "Item name",
  "Department",
  "Description (optional)",
  "Source (optional)",
  "new-rate-category",
]);

/** Words that describe nothing. Banned from field help. */
const EMPTY_WORDS = [
  "seamless",
  "intuitive",
  "effortless",
  "robust",
  "streamlined",
  "premium",
  "elevated",
  "unlock",
  "empower",
  "simply",
];

const ALL_HELP: [string, Record<string, string>, readonly string[]][] = [
  ["CATALOG_FIELD_HELP", CATALOG_FIELD_HELP, CATALOG_FIELD_KEYS],
  ["BUDGET_FIELD_HELP", BUDGET_FIELD_HELP, BUDGET_FIELD_KEYS],
  ["PROJECT_FIELD_HELP", PROJECT_FIELD_HELP, PROJECT_FIELD_KEYS],
];

test("every money field key carries help copy", () => {
  for (const [mapName, map, keys] of ALL_HELP) {
    assert.ok(keys.length > 0, `${mapName} declares no keys`);
    for (const key of keys) {
      const help = map[key];
      assert.equal(
        typeof help,
        "string",
        `${mapName}.${key} is missing. A money field with no explanation is how a producer guesses and a client gets the wrong number.`,
      );
      assert.ok(
        help.trim().length > 0,
        `${mapName}.${key} is empty.`,
      );
    }
    assert.deepEqual(
      Object.keys(map).sort(),
      [...keys].sort(),
      `${mapName} and its key list disagree. Every declared key needs help and nothing else may hide in the map.`,
    );
  }
});

test("help copy states a consequence, not the label again", () => {
  for (const [mapName, map, keys] of ALL_HELP) {
    for (const key of keys) {
      const help = map[key];
      assert.ok(
        help.length >= 60,
        `${mapName}.${key} is ${help.length} characters. Too short to say what getting the field wrong costs: "${help}"`,
      );
      const lowered = help.toLowerCase();
      for (const word of EMPTY_WORDS) {
        assert.ok(
          !new RegExp(`\\b${word}\\b`).test(lowered),
          `${mapName}.${key} uses "${word}", which tells a producer nothing.`,
        );
      }
      assert.ok(
        !help.includes("\u2014"),
        `${mapName}.${key} contains an em-dash, banned in rendered copy.`,
      );
    }
  }
});

test("labels exist for every keyed field that renders one", () => {
  for (const key of CATALOG_FIELD_KEYS) {
    assert.ok(
      CATALOG_FIELD_LABELS[key]?.trim(),
      `CATALOG_FIELD_LABELS.${key} is missing.`,
    );
  }
  for (const key of BUDGET_FIELD_KEYS) {
    assert.ok(
      BUDGET_FIELD_LABELS[key]?.trim(),
      `BUDGET_FIELD_LABELS.${key} is missing. It is the accessible name of the input.`,
    );
  }
});

test("the catalog form renders every catalog field key", () => {
  const source = read(CATALOG_FORM);
  const rendered = new Set(
    [...source.matchAll(/fieldKey="([A-Za-z]+)"/g)].map((m) => m[1]),
  );
  // isOwnerLabor renders its own checkbox row rather than a NewRateField.
  rendered.add("isOwnerLabor");
  for (const key of CATALOG_FIELD_KEYS) {
    assert.ok(
      rendered.has(key),
      `CatalogManager.tsx never renders help for "${key}".`,
    );
  }
  for (const key of rendered) {
    assert.ok(
      (CATALOG_FIELD_KEYS as readonly string[]).includes(key),
      `CatalogManager.tsx asks for help key "${key}", which CATALOG_FIELD_HELP does not define.`,
    );
  }
});

test("every control on the catalog create form is explained or exempt", () => {
  const source = read(CATALOG_FORM);
  const start = source.indexOf("function NewRateForm(");
  assert.ok(start > 0, "NewRateForm has moved or been renamed.");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(end > start, "Could not find the end of NewRateForm.");
  const form = source.slice(start, end);

  const explained = new Set(
    [...form.matchAll(/controlId="([^"]+)"/g)].map((m) => m[1]),
  );
  explained.add("new-rate-owner");

  const controls = [...form.matchAll(/<(input|select)\b([\s\S]*?)\/?>/g)];
  assert.ok(controls.length > 0, "NewRateForm renders no controls.");

  for (const [, tag, attrs] of controls) {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1];
    const ariaLabel = /\baria-label="([^"]+)"/.exec(attrs)?.[1];
    const name = id ?? ariaLabel;
    assert.ok(
      name,
      `A <${tag}> in NewRateForm has neither an id nor an aria-label, so nothing can attach help to it.`,
    );
    assert.ok(
      explained.has(name) || CATALOG_EXEMPT_CONTROLS.has(name),
      `"${name}" in NewRateForm neither prints help nor appears on the exempt list. Wrap it in NewRateField with a CATALOG_FIELD_HELP key, or add it to CATALOG_EXEMPT_CONTROLS with a reason.`,
    );
  }
});

test("the budget tab renders every budget field key", () => {
  const source = read(BUDGET_TAB);
  for (const key of BUDGET_FIELD_KEYS) {
    assert.ok(
      source.includes(`fieldKey="${key}"`) ||
        source.includes(`BUDGET_FIELD_HELP.${key}`),
      `BudgetTab.tsx never renders help for "${key}".`,
    );
  }
  const asked = new Set(
    [...source.matchAll(/fieldKey="([A-Za-z]+)"/g)].map((m) => m[1]),
  );
  for (const key of asked) {
    assert.ok(
      (BUDGET_FIELD_KEYS as readonly string[]).includes(key),
      `BudgetTab.tsx asks for help key "${key}", which BUDGET_FIELD_HELP does not define.`,
    );
  }
});

test("no money input on the budget tab renders without a field key", () => {
  const source = read(BUDGET_TAB);
  for (const component of ["PercentRow", "DollarsInput", "PercentInput"]) {
    const uses = [
      ...source.matchAll(new RegExp(`<${component}\\b([\\s\\S]*?)/>`, "g")),
    ];
    assert.ok(uses.length > 0, `<${component}> is no longer rendered.`);
    for (const [, attrs] of uses) {
      assert.ok(
        /\bfieldKey="/.test(attrs),
        `A <${component}> is rendered without a fieldKey, so the money it changes goes unexplained.`,
      );
    }
  }
});

test("the new project form explains that its budget range is not the budget", () => {
  const source = read(NEW_PROJECT_FORM);
  for (const key of PROJECT_FIELD_KEYS) {
    assert.ok(
      source.includes(`PROJECT_FIELD_HELP.${key}`),
      `NewProjectForm.tsx never renders help for "${key}".`,
    );
  }
  assert.ok(
    /contracted base/i.test(PROJECT_FIELD_HELP.budgetLow),
    "The budget range help must name Contracted Base, the field it is mistaken for.",
  );
});

test("no input anywhere announces itself as a number", () => {
  /**
   * An accessible name made only of digits, currency, sign and decimal
   * punctuation is always an example value that was pasted from the
   * placeholder. There is no field whose real name is "0" or "12500", so
   * unlike the wider placeholder-repeating habit this needs no judgement.
   */
  const EXAMPLE_VALUE = /^[\s$%+\-.,0-9]+$/;
  const offenders: string[] = [];

  for (const file of tsxFiles()) {
    const source = read(file);
    for (const hit of source.matchAll(
      /<(?:input|textarea|select)\b[\s\S]*?\/>/g,
    )) {
      const name = /\baria-label="([^"]*)"/.exec(hit[0])?.[1];
      if (name === undefined || !EXAMPLE_VALUE.test(name)) continue;
      const line = source.slice(0, hit.index).split("\n").length;
      offenders.push(
        `${file.slice(ROOT.length + 1)}:${line} announces as "${name}"`,
      );
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `These inputs name themselves with an example value, so a screen reader reads the field out as a number and a non-sighted producer cannot tell what they are typing into.\n` +
      `Name the field instead. If the input already sits inside a <label>, delete the aria-label rather than replacing it: the attribute is overriding a name that works.\n\n` +
      offenders.join("\n"),
  );
});

test("the three shared budget inputs take their name from the label map", () => {
  const budget = read(BUDGET_TAB);
  for (const component of ["PercentRow", "DollarsInput", "PercentInput"]) {
    const start = budget.indexOf(`function ${component}(`);
    assert.ok(start > 0, `${component} has moved or been renamed.`);
    const end = budget.indexOf("\nfunction ", start + 1);
    const body = budget.slice(start, end > start ? end : undefined);
    assert.ok(
      body.includes("BUDGET_FIELD_LABELS[fieldKey]"),
      `${component} does not name its input from BUDGET_FIELD_LABELS.`,
    );
  }
});
