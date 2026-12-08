import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppNav } from "../../components/app/AppNav";
import { APP_NAV } from "../../lib/app-nav";
import { APP_SECTION_KEYS } from "../../lib/section-permissions";

const nav = () => createElement(AppNav, { role: "OWNER", sections: APP_SECTION_KEYS });

test("compact navigation rows have names even when their visible labels are hidden", () => {
  const html = renderToStaticMarkup(nav());
  const links = html.match(/<a\b[^>]*>/g) ?? [];
  assert.ok(links.length > 0);
  for (const link of links) {
    assert.match(link, /title="[^"]+"/, "hovering a compact row reveals its name");
  }
});

test("the sidebar has no disclosures left to collide between drawer and rail", () => {
  // Every group is a `tabs` group now, drawn as one link; its pages are tabs
  // on the page. A group without `tabs` would need the open/close machinery
  // that was removed, so it fails here rather than rendering as a dead row.
  for (const item of APP_NAV) {
    if (item.children?.length) {
      assert.ok(item.tabs, `${item.label} has children but is not a tabs group`);
    }
  }
  const html = renderToStaticMarkup(createElement(Fragment, null, nav(), nav()));
  assert.doesNotMatch(html, /<button\b/, "no row opens or closes");
});

test("a visible Menu trigger remains available throughout the compact-rail range", () => {
  const source = readFileSync("components/app/AppTopBar.tsx", "utf8");
  const trigger = source.match(/<button[\s\S]*?aria-label="Open navigation(?: menu)?"[\s\S]*?<\/button>/)?.[0];
  assert.ok(trigger);
  assert.match(trigger, /xl:hidden/);
  assert.doesNotMatch(trigger, /\blg:hidden/);
  assert.match(trigger, />Menu<\/span>/);
});
