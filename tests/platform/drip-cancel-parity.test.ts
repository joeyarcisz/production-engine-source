import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(path), "utf8");

test("manual drip pause resumes the donor workflow cancel hook", () => {
  const route = read("app/api/people/contacts/[id]/drip-pause/route.ts");
  const cancel = read("lib/workflows/resume-drip-cancel.ts");
  assert.match(route, /await resumeDripCancel\(contact\.id, "manual_reply"\)/);
  assert.match(cancel, /resumeHook\(dripHookToken\(contactId\)/);
  assert.doesNotMatch(route, /CLONE-NOTE/);
});

test("drip cancellation uses the donor deterministic contact token", () => {
  const hooks = read("lib/workflows/drip-hooks.ts");
  assert.match(hooks, /`drip-cancel:\$\{contactId\}`/);
});
