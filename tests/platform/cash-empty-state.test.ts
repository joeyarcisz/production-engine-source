import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CashPositionSnapshot from "../../components/admin/finance/CashPositionSnapshot";

test("empty Cash explains recording a balance and names the amount input", () => {
  const html = renderToStaticMarkup(createElement(CashPositionSnapshot, { latest: null }));
  assert.match(html, /No cash balance recorded yet/);
  assert.doesNotMatch(html, /12-week forecast|assumes \$0/);
  assert.match(html, /aria-label="Current bank balance \(\$\)"/);
});
