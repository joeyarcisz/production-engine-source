import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("person header actions keep semantic contrast states on paper", () => {
  const tier = readFileSync(
    "app/app/people/[id]/PreferredTierToggle.tsx",
    "utf8",
  );
  const archive = readFileSync(
    "app/app/people/[id]/PersonArchiveAction.tsx",
    "utf8",
  );
  const css = readFileSync("app/globals.css", "utf8");

  assert.match(tier, /person-tier-button--\$\{tier\}/);

  for (const marker of [
    "person-archive-action--archive",
    "person-archive-action--restore",
    "person-archive-confirm--archive",
    "person-archive-confirm--restore",
  ]) {
    assert.match(archive, new RegExp(marker));
  }

  for (const marker of [
    ".admin-paper .person-tier-button--top",
    ".admin-paper .person-archive-action--archive",
    ".admin-paper .person-archive-confirm--archive",
    ".admin-paper .person-archive-confirm--restore",
  ]) {
    assert.ok(css.includes(marker), `missing paper contrast rule: ${marker}`);
  }

  assert.match(
    css,
    /\.admin-paper \.person-tier-button--top \{[\s\S]*?background: rgba\(138, 98, 40, 0\.1\);[\s\S]*?color: #6f4918;/,
  );
  assert.match(
    css,
    /\.admin-paper \.person-archive-action--archive \{[\s\S]*?background: rgba\(126, 47, 47, 0\.05\);[\s\S]*?color: #7e2f2f;/,
  );
});
