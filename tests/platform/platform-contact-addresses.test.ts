import assert from "node:assert/strict";
import { FOUNDER_CONTACT_EMAIL } from "@/lib/entity";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLATFORM_INTAKE_EMAIL, PLATFORM_SECURITY_EMAIL, PLATFORM_SUPPORT_EMAIL } from "@/lib/platform/mail";

// support@, security@, legal@ and privacy@production-engine.com bounce: none
// exists on the domain's mail host. They were printed on the status, security,
// terms, privacy and DPA pages and the account menu. Contact addresses
// come from lib/platform/mail.ts, where they are checked before they change.
const BOUNCING = /\b(support|security|legal|privacy)@production-engine\.com\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx|js|mjs|md|txt)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

test("no page prints a contact address outside lib/platform/mail.ts", () => {
  const offenders = ["app", "components", "lib", "public"]
    .flatMap(sourceFiles)
    .filter((file) => file !== join("lib", "platform", "mail.ts"))
    .filter((file) => BOUNCING.test(readFileSync(file, "utf8")));
  assert.deepEqual(offenders, []);
});

test("support and security reports go to a mailbox that receives mail", () => {
  assert.equal(PLATFORM_SUPPORT_EMAIL, PLATFORM_INTAKE_EMAIL);
  assert.equal(PLATFORM_SECURITY_EMAIL, PLATFORM_INTAKE_EMAIL);
});


test("privacy requests use the owner-selected public contact", () => {
  assert.equal(FOUNDER_CONTACT_EMAIL, "joey@gearedlikeamachine.com");
  const privacy = readFileSync("app/privacy/page.tsx", "utf8");
  assert.match(privacy, /mailto:\$\{FOUNDER_CONTACT_EMAIL\}/);
  assert.match(privacy, /Google API Services User Data Policy/);
  assert.match(privacy, /including the Limited Use requirements/);
  assert.match(privacy, /https:\/\/developers.google.com\/terms\/api-services-user-data-policy/);
});
