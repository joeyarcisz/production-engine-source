import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("new crew restores donor contact conversion and duplicate protection", () => {
  const page = read("app/app/crew/new/page.tsx");
  const form = read("components/admin/CrewMemberForm.tsx");
  assert.match(page, /fromContact/);
  assert.match(page, /runPageInTenantScope/);
  assert.match(page, /duplicateCrewMember/);
  // The conversion used to announce itself on a heading inside the form, which
  // sat directly under the page's own title and repeated it. The title moved
  // to the page masthead; the promise the assertion is protecting, that
  // arriving from a contact says so rather than looking like a blank new
  // record, did not move, so this reads the page instead of the form.
  assert.match(page, /Convert contact/);
  assert.match(page, /prefill/);
  assert.match(form, /\/api\/people\/activities/);
  assert.match(form, /\/app\/crew\//);
});
