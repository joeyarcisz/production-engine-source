/**
 * /join is the first page a new teammate ever sees, and it is delivered as a
 * bare link: no invitation email is sent, so the producer pastes the URL into
 * a message themselves and the page is the only context the recipient gets.
 *
 * It printed neither of the two things that context is made of. The heading
 * read "Join workspace" while the resolver was already returning the
 * tenantId, and the role was printed as `invite.role.toLowerCase()`, so a
 * field producer was invited "as field_producer".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

import {
  MEMBERSHIP_ROLE_LABELS,
  type MembershipRoleKey,
} from "../../lib/section-permissions";

const PAGE = "app/join/[token]/page.tsx";

/**
 * Comments stripped before matching. The page explains what it used to print,
 * and quoting the old expression in prose must not read as still doing it --
 * the same reason scripts/check-de-glm.mjs strips them.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

test("the join page names the workspace the invitation is into", () => {
  const source = code(PAGE);

  assert.match(
    source,
    /getWorkspaceBrand/,
    "the join page does not read the workspace name, so the recipient of a bare link cannot tell whose workspace they are joining",
  );
  assert.match(
    source,
    /companyName/,
    "the join page reads the brand but does not render its name",
  );
  // The heading that said nothing. Anchored on the literal so a future edit
  // that drops the name back out fails here rather than in a support ticket.
  assert.doesNotMatch(
    source,
    />\s*Join workspace\s*</,
    'the join page heading is back to the anonymous "Join workspace"',
  );
});

test("the join page prints the role's name, not the persisted enum", () => {
  const source = code(PAGE);

  assert.doesNotMatch(
    source,
    /role\.toLowerCase\(\)/,
    'the join page lowercases the persisted role again, so FIELD_PRODUCER reads "field_producer"',
  );
  assert.match(
    source,
    /MEMBERSHIP_ROLE_LABELS/,
    "the join page no longer uses the shared role label map",
  );
});

test("every persisted role has a label, and there is only one map", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const block = /enum MembershipRole \{([^}]*)\}/.exec(schema);
  assert.ok(block, "MembershipRole enum not found in the schema");

  const values = block[1]
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter((line) => /^[A-Z_]+$/.test(line));
  // Not a vacuous pass: the enum has four values and the parse must find them.
  assert.ok(values.length >= 4, `parsed only ${values.length} roles from the schema`);

  for (const value of values) {
    assert.ok(
      MEMBERSHIP_ROLE_LABELS[value as MembershipRoleKey],
      `MembershipRole.${value} has no label, so it prints as the raw enum wherever a person reads it`,
    );
  }

  // A second copy is how the two screens drifted in the first place: the
  // producer's users page had the map, and the invitee's page did not.
  /* Keyed on the LABEL, not the enum key or the map's name.
     - `ROLE_LABELS` alone also names app/app/people/[id]'s map, which labels a
       person client/crew/talent: a different vocabulary sharing the word.
     - `FIELD_PRODUCER: "` also matches ROLE_DESCRIPTIONS in the users screen,
       which says what the role may do rather than what it is called. That map
       is meant to be separate.
     What must not exist twice is the string a person reads. */
  const declarations = execFileSync(
    "git",
    // `:!tests/` excludes this file from its own search. The searched string
    // is a literal in this test's source, so an unscoped grep matches the
    // guard itself and the assertion can never pass, however clean lib/ is.
    ["grep", "-l", "-F", 'FIELD_PRODUCER: "Field producer"', "--", ":!tests/"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean)
    .sort();
  assert.deepEqual(
    declarations,
    ["lib/section-permissions.ts"],
    "a second membership-role label map exists; the two will drift",
  );
});
