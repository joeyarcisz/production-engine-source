import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("a bookable person exposes the donor project-booking handoff", () => {
  const page = read("app/app/people/[id]/engagements/page.tsx");
  const strip = read(
    "app/app/people/[id]/sections/BookOnProjectStrip.tsx",
  );

  assert.match(page, /BookOnProjectStrip/);
  assert.match(page, /data\.projections\.crewMembers > 0/);
  assert.match(page, /data\.projections\.castMembers > 0/);
  assert.match(page, /data\.projections\.talent > 0/);
  assert.match(strip, /deletedAt:\s*null/);
  assert.match(strip, /pre_production/);
  assert.match(strip, /production/);
  assert.match(strip, /post_production/);
  assert.match(
    strip,
    /\/app\/production\/projects\/\$\{project\.id\}\?tab=\$\{projection\}/,
  );
});

test("Contacts and People keep module-specific recovery boundaries", () => {
  for (const path of [
    "app/app/contacts/error.tsx",
    "app/app/people/error.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /"use client"/);
    assert.match(source, /reset/);
    assert.match(source, /Try again/);
    assert.doesNotMatch(source, /error\.stack/);
  }
});
