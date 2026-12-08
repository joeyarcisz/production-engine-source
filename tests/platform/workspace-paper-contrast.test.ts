import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("app/globals.css", "utf8");
const chipColors = readFileSync("lib/paper-chip-colors.ts", "utf8");

function ruleBodyAfter(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}(?=\\s*[,{])`).exec(source);
  assert.ok(match, `selector not found in app/globals.css: ${selector}`);
  const openBrace = source.indexOf("{", match!.index);
  const closeBrace = source.indexOf("}", openBrace);
  assert.ok(
    openBrace !== -1 && closeBrace !== -1,
    `no rule body found for: ${selector}`,
  );
  return source.slice(openBrace + 1, closeBrace);
}

function declaredValue(body: string, property: string): string {
  const match = new RegExp(`${property}:\\s*([^;]+);`).exec(body);
  assert.ok(match, `missing "${property}" declaration`);
  return match![1].trim();
}

test("bg-green/bg-amber/bg-red pin exact translucent rgba backgrounds on money-paper and admin-paper", () => {
  for (const [tone, expectedValue] of [
    ["bg-green", "rgba(59, 101, 77, 0.14)"],
    ["bg-amber", "rgba(138, 98, 40, 0.14)"],
    ["bg-red", "rgba(126, 47, 47, 0.12)"],
  ]) {
    for (const alias of ["money-paper", "admin-paper"]) {
      const body = ruleBodyAfter(css, `.${alias} [class*="${tone}"]`);
      assert.equal(
        declaredValue(body, "background-color"),
        expectedValue,
        `${alias} ${tone} background changed`,
      );
    }
  }
});

test("border-rose pins an exact translucent maroon border under all paper aliases", () => {
  for (const alias of [
    "money-paper",
    "admin-paper",
  ]) {
    const body = ruleBodyAfter(css, `.${alias} [class*="border-rose"]`);
    assert.equal(
      declaredValue(body, "border-color"),
      "rgba(126, 47, 47, 0.36)",
      `${alias} border-rose color changed`,
    );
  }
});

test("number-input spin buttons stay suppressed under all paper aliases", () => {
  for (const alias of [
    "money-paper",
    "admin-paper",
  ]) {
    const spinBody = ruleBodyAfter(
      css,
      `.${alias} input[type="number"]::-webkit-outer-spin-button`,
    );
    assert.equal(
      declaredValue(spinBody, "-webkit-appearance"),
      "none",
      `${alias} number input restored WebKit spin buttons`,
    );
    assert.equal(
      declaredValue(spinBody, "margin"),
      "0",
      `${alias} number input spin-button margin changed`,
    );

    const mozBody = ruleBodyAfter(css, `.${alias} input[type="number"]`);
    assert.equal(
      declaredValue(mozBody, "-moz-appearance"),
      "textfield",
      `${alias} number input no longer uses the Firefox textfield appearance`,
    );
  }
});

test("paper flips inputs, selects, and textareas to color-scheme: light", () => {
  for (const alias of [
    "money-paper",
    "admin-paper",
  ]) {
    const body = ruleBodyAfter(css, `.${alias} input`);
    assert.equal(
      declaredValue(body, "color-scheme"),
      "light",
      `${alias} input color-scheme changed`,
    );
    assert.ok(
      css.includes(`.${alias} select`),
      `${alias} select is missing from the paper control rule`,
    );
    assert.ok(
      css.includes(`.${alias} textarea`),
      `${alias} textarea is missing from the paper control rule`,
    );
  }
});

function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The project accent is an arbitrary hex (`text-[#6DC3D6]`), so the substring
// rules that translate the named palette never reach it, and the raw cyan reads
// 1.59:1 on the ground. Measured against the ground and stock this stylesheet
// actually declares, so a change to either side fails here, not on a screen.
test("the project accent deepens on paper and clears 4.5:1 on ground and stock", () => {
  const paper = ruleBodyAfter(css, ".admin-paper");
  const ground = declaredValue(paper, "background");
  const stock = declaredValue(paper, "--color-card");
  const accent = declaredValue(
    ruleBodyAfter(css, String.raw`.admin-paper .text-\[\#6DC3D6\]`),
    "color",
  );

  for (const [name, surface] of [["ground", ground], ["stock", stock]]) {
    const ratio = contrastRatio(accent, surface);
    assert.ok(
      ratio >= 4.5,
      `project accent ${accent} reads ${ratio.toFixed(2)}:1 on the paper ${name} ${surface}`,
    );
  }
});

// A placeholder is the only text in an empty field, so it owes 4.5:1 too. Every
// ::placeholder rule is measured, not just the shared one, because an unlayered
// rule of equal specificity further down replaces it: the workspace settings
// fields did, at 2.50:1. The value must be an opaque hex, since a translucent
// one blends into whatever it lands on and was how the shared rule read 2.96:1.
test("every placeholder on paper is opaque and clears 4.5:1 on field, stock and ground", () => {
  for (const alias of ["money-paper", "admin-paper"]) {
    for (const element of ["input", "textarea"]) {
      ruleBodyAfter(css, `.${alias} ${element}::placeholder`);
    }
  }

  const paper = ruleBodyAfter(css, ".admin-paper");
  const surfaces = [
    ["field", declaredValue(ruleBodyAfter(css, ".admin-paper input"), "background")],
    ["stock", declaredValue(paper, "--color-card")],
    ["ground", declaredValue(paper, "background")],
  ];

  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...bare.matchAll(/([^{}]*::placeholder[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length > 0, "no ::placeholder rules found in app/globals.css");

  for (const [, selector, body] of rules) {
    const name = selector.trim().split("\n")[0];
    const color = /(?:^|[\s;])color:\s*([^;]+);/.exec(body)?.[1].trim();
    assert.ok(color, `${name} declares no placeholder color`);
    assert.match(color!, /^#[0-9a-f]{6}$/i, `${name} placeholder ${color} is not an opaque hex`);
    for (const [surface, background] of surfaces) {
      const ratio = contrastRatio(color!, background);
      assert.ok(
        ratio >= 4.5,
        `${name} placeholder ${color} reads ${ratio.toFixed(2)}:1 on the paper ${surface} ${background}`,
      );
    }
  }
});

// `bg-white text-black` is a dark-theme primary as much as `bg-steel`, but only
// bg-steel was exempted from the `.admin-paper button` repaint, so Link Existing
// rendered as a borderless cream slab on a cream card. Both primaries share one
// fill, and that fill has to stand off the card it sits on (WCAG 1.4.11, 3:1).
test("bg-white primaries take the paper primary fill and stand off the card", () => {
  const card = declaredValue(
    ruleBodyAfter(css, ".admin-paper .dashboard-card"),
    "background",
  );
  for (const alias of ["money-paper", "admin-paper"]) {
    for (const element of ["button", "a"]) {
      const fill = declaredValue(
        ruleBodyAfter(css, `.${alias} ${element}.bg-white`),
        "background",
      );
      const steel = declaredValue(
        ruleBodyAfter(css, `.${alias} ${element}.bg-steel`),
        "background",
      );
      assert.equal(fill, steel, `${alias} ${element}.bg-white left the primary rule`);
      assert.ok(
        contrastRatio(fill, card) >= 3,
        `${alias} ${element}.bg-white fill ${fill} reads ${contrastRatio(fill, card).toFixed(2)}:1 on the card ${card}`,
      );
      assert.ok(
        css.includes(`.${alias} ${element}.bg-white:hover`),
        `${alias} ${element}.bg-white lost the primary hover`,
      );
    }
  }
});

// What a color utility paints under a paper alias, resolved the way the browser
// resolves it: a rule written for that class under the alias wins, then the
// token the alias re-points, then the @theme value of a token it leaves alone
// (navy is one), then an arbitrary hex exactly as written, which no remap reaches.
function paperColor(alias: string, classes: string, kind: "text" | "bg"): string {
  const tokens = ruleBodyAfter(css, `.${alias}`);
  const theme = ruleBodyAfter(css, "@theme");
  const utility = classes.split(/\s+/).find((name) => {
    const value = name.slice(kind.length + 1);
    return (
      name.startsWith(`${kind}-`) &&
      (/^\[#(?:[0-9a-f]{3}){1,2}\]$/i.test(value) || theme.includes(`--color-${value}:`))
    );
  });
  assert.ok(utility, `no ${kind} color that ${alias} can resolve in "${classes}"`);
  const value = utility!.slice(kind.length + 1);
  const selector = `.${alias} .${utility!.replace(/[[\]#]/g, "\\$&")}`;
  const rule =
    css.includes(`${selector} {`) || css.includes(`${selector},`)
      ? ruleBodyAfter(css, selector)
      : "";
  const property = kind === "text" ? "color" : "background(?:-color)?";
  const color =
    new RegExp(`(?:^|[\\s;])${property}:\\s*([^;]+);`).exec(rule)?.[1].trim() ??
    (value.startsWith("[")
      ? value.slice(1, -1).replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3")
      : declaredValue(tokens.includes(`--color-${value}:`) ? tokens : theme, `--color-${value}`));
  assert.match(color, /^#[0-9a-f]{6}$/i, `${alias} ${utility} resolves to ${color}, not an opaque hex`);
  return color;
}

// DialogShell renders in place, not through a portal, so a dialog opened from a
// paper page inherits the token remaps and its `text-white` title turns to ink.
// The header band and panel painted a literal `bg-[#0d0d0d]` that no remap
// reaches, so "Add gear" on /app/gear read 1.35:1, ink on near-black, over a
// black body full of cream fields. The band and the panel are one sheet of stock.
test("the DialogShell header reads 4.5:1 on its band, and the band matches the panel, on paper", () => {
  const shell = readFileSync("components/admin/DialogShell.tsx", "utf8");
  const classesOf = (source: string, pattern: RegExp, what: string) => {
    const match = pattern.exec(source);
    assert.ok(match, `DialogShell ${what} not found`);
    return match![1];
  };
  const panel = classesOf(shell, /className=\{`([^`]*\$\{modalWidthCap\}[^`]*)`\}/, "modal panel");
  const headerAt = shell.indexOf('className="sticky top-0');
  assert.ok(headerAt !== -1, "DialogShell modal header not found");
  const header = shell.slice(headerAt);
  const band = classesOf(header, /className="([^"]*)"/, "header band");
  const lines = [
    ["title", classesOf(header, /<h2\s+id=\{titleId\}\s+className="([^"]*)"/, "title")],
    ["description", classesOf(header, /<p\s+id=\{descriptionId\}\s+className="([^"]*)"/, "description")],
  ];

  for (const alias of ["admin-paper", "money-paper"]) {
    const stock = paperColor(alias, band, "bg");
    assert.equal(paperColor(alias, panel, "bg"), stock, `${alias} DialogShell panel and header band differ`);
    for (const [name, classes] of lines) {
      const ink = paperColor(alias, classes, "text");
      const ratio = contrastRatio(ink, stock);
      assert.ok(
        ratio >= 4.5,
        `${alias} DialogShell ${name} ${ink} reads ${ratio.toFixed(2)}:1 on its header ${stock}`,
      );
    }
  }
});

// SlideOutPanel is a DialogShell drawer, so the crew and opportunity panels it
// opens on /app/crew and /app/pipeline inherit the paper remaps too, and their
// `text-white` names turn to ink. Its body painted `bg-navy`, a token no alias
// re-points, so a crew member's name read 1.19:1, ink on #1b1c1b. The labels
// were a literal `#999`, which reads 6:1 on navy but 2.80:1 on stock, so the
// body and every text color in the panels have to move together. The named
// palette tones (`text-red-400`) go through their own substring rules instead.
test("the SlideOutPanel body is paper stock and every quick-panel text color reads 4.5:1 on it", () => {
  const theme = ruleBodyAfter(css, "@theme");
  const slideOut = readFileSync("components/admin/SlideOutPanel.tsx", "utf8");
  const shellAt = slideOut.indexOf("<DialogShell");
  assert.ok(shellAt !== -1, "SlideOutPanel no longer renders a DialogShell");
  const body = /<div className="([^"]*)"/.exec(slideOut.slice(shellAt))?.[1];
  assert.ok(body, "SlideOutPanel body not found");

  for (const file of [
    "components/admin/CrewQuickPanel.tsx",
    "components/admin/OpportunityQuickPanel.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    const inks = [
      ...new Set(
        [...source.matchAll(/(?<=["'`\s])text-(\[#[0-9a-f]{3,6}\]|[a-z-]+)(?=["'`\s])/gi)]
          .filter(([, value]) => value.startsWith("[") || theme.includes(`--color-${value}:`))
          .map(([utility]) => utility),
      ),
    ];
    assert.ok(inks.includes("text-white"), `${file} text colors not found`);

    for (const alias of ["admin-paper", "money-paper"]) {
      const stock = paperColor(alias, body!, "bg");
      for (const utility of inks) {
        const ink = paperColor(alias, utility, "text");
        const ratio = contrastRatio(ink, stock);
        assert.ok(
          ratio >= 4.5,
          `${alias} ${file} ${utility} ${ink} reads ${ratio.toFixed(2)}:1 on the SlideOutPanel body ${stock}`,
        );
      }
    }
  }
});

test("paper-chip-colors keeps the slate fallback and the green/maroon mappings", () => {
  assert.match(chipColors, /\?\?\s*"#4a5560"/);
  assert.match(chipColors, /:\s*"#3b654d",/);
  assert.match(chipColors, /:\s*"#7e2f2f",/);
});

test("paper selects and textareas share the light control rule", () => {
  for (const alias of [
    "money-paper",
    "admin-paper",
  ]) {
    for (const element of ["select", "textarea"]) {
      const body = ruleBodyAfter(css, `.${alias} ${element}`);
      assert.equal(
        declaredValue(body, "color-scheme"),
        "light",
        `${alias} ${element} color-scheme changed`,
      );
    }
  }
});

// A role="switch" states its position with aria-checked; a toggle button uses
// aria-pressed. The on state keyed only on aria-pressed, so the gear form's
// Active switch drew off whatever its value. Both attributes paint the same on
// state, track and knob, under every paper alias.
test("the paper switch draws on for aria-checked as well as aria-pressed", () => {
  for (const alias of ["money-paper", "admin-paper"]) {
    for (const [part, property, value] of [
      ["", "background", "#315842"],
      [" > span", "transform", "translateX(1.25rem)"],
    ]) {
      for (const attribute of ["aria-pressed", "aria-checked"]) {
        const body = ruleBodyAfter(
          css,
          `.${alias} .paper-toggle[${attribute}="true"]${part}`,
        );
        assert.equal(
          declaredValue(body, property),
          value,
          `${alias} paper-toggle${part} ${property} changed for ${attribute}`,
        );
      }
    }
  }
});
