import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  AGREEMENT_STATUSES,
  DEFAULT_AGREEMENT_STATUS,
  isAgreementStatus,
} from "../../lib/location-agreement-status";

/**
 * The Locations tab uploads a location release and posts what the upload gave
 * it: fileName, fileUrl, fileType. The route read title, status and notes, so
 * every upload a producer made answered 400 "Title is required" and the table
 * held zero rows in every tenant. The tab meanwhile typed its agreements as
 * { fileName, fileUrl, fileType } locally, so nothing in the build noticed.
 *
 * These tests pin the two halves of that contract to each other.
 */

const TAB = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const CREATE = "app/api/production/locations/[id]/agreements/route.ts";
const UPDATE = "app/api/production/locations/[id]/agreements/[agreementId]/route.ts";
const DETAIL = "app/app/locations/[id]/LocationRecordDetail.tsx";
const SCHEMA = "prisma/schema.prisma";
const MIGRATION =
  "prisma/migrations/20260828000000_location_agreement_stores_the_file/migration.sql";

const read = (path: string) => readFileSync(path, "utf8");
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** The literal keys of the object the tab posts to the create route. */
function uploadPayloadKeys(): string[] {
  const source = stripComments(read(TAB));
  const call = source.slice(source.indexOf("locations/${locationId}/agreements`"));
  const body = call.slice(call.indexOf("JSON.stringify({"));
  const literal = body.slice("JSON.stringify(".length, body.indexOf("})") + 1);
  return literal
    .replace(/[{}]/g, "")
    .split(",")
    .map((entry) => entry.split(":")[0].trim())
    .filter(Boolean);
}

test("every key the tab posts is a key the create route reads", () => {
  const keys = uploadPayloadKeys();
  assert.deepEqual(keys, ["fileName", "fileUrl", "fileType"]);
  const route = stripComments(read(CREATE));
  for (const key of keys) {
    assert.match(
      route,
      new RegExp(`body\\.${key}\\b`),
      `The Locations tab posts ${key} and the create route never reads it, which is how this broke the first time.`,
    );
  }
});

test("the create route no longer demands a title nobody sends", () => {
  const route = stripComments(read(CREATE));
  assert.doesNotMatch(route, /body\.title/);
  assert.doesNotMatch(route, /Title is required/);
});

test("the row stores the uploaded file, not a placeholder", () => {
  const route = stripComments(read(CREATE));
  // Without these three the record cannot be opened again, which was the other
  // half of the break: even a row that saved pointed at no file.
  for (const column of ["fileName", "fileUrl", "fileType"]) {
    assert.match(route, new RegExp(`${column}[,:]`), column);
  }
  assert.match(route, /locationAgreement\.create/);
});

test("a missing file is refused before a row is written", () => {
  const route = stripComments(read(CREATE));
  const guard = route.indexOf("if (!fileName || !fileUrl)");
  const create = route.indexOf("locationAgreement.create");
  assert.ok(guard !== -1, "the create route has no empty-upload guard");
  assert.ok(guard < create, "the guard must run before the write, not after it");
});

test("both routes accept exactly the three statuses and reject the rest", () => {
  assert.deepEqual([...AGREEMENT_STATUSES], ["DRAFT", "SENT", "SIGNED"]);
  for (const status of AGREEMENT_STATUSES) assert.equal(isAgreementStatus(status), true, status);
  for (const status of ["", "signed", "Signed", "SIGNED ", "APPROVED", "SIGNED for real"]) {
    assert.equal(isAgreementStatus(status), false, status);
  }
  // The routes uppercase and trim before asking, so a lowercase status from a
  // human still lands, while a status the readiness check would never count
  // gets a 400 instead of being stored and quietly ignored.
  for (const route of [CREATE, UPDATE]) {
    const source = stripComments(read(route));
    assert.match(source, /isAgreementStatus/, route);
    assert.match(source, /toUpperCase\(\)/, route);
    assert.match(source, /status: 400/, route);
  }
});

test("an upload starts as a draft, because a dropped file is not a signature", () => {
  assert.equal(DEFAULT_AGREEMENT_STATUS, "DRAFT");
  assert.match(stripComments(read(CREATE)), /DEFAULT_AGREEMENT_STATUS/);
  // Readiness counts SIGNED. Defaulting anywhere else would clear the shoot
  // gate the moment a file landed, signed or not.
  assert.notEqual(DEFAULT_AGREEMENT_STATUS, "SIGNED");
});

test("the status dropdown cannot offer a value the route rejects", () => {
  const tab = stripComments(read(TAB));
  assert.match(tab, /AGREEMENT_STATUSES as AGREEMENT_STATUS_VALUES/);
  assert.match(tab, /AGREEMENT_STATUS_VALUES\.map/);
  // Hardcoding the list back into the tab is exactly how the two sides drift.
  assert.doesNotMatch(tab, /value: "SIGNED"/);
});

test("the location record links the file instead of a column that is gone", () => {
  const detail = stripComments(read(DETAIL));
  assert.match(detail, /agreement\.fileName/);
  assert.match(detail, /href=\{agreement\.fileUrl\}/);
  assert.doesNotMatch(detail, /agreement\.title/);
});

test("the model holds the file and nothing that never had a writer", () => {
  const model = read(SCHEMA).match(/model LocationAgreement \{[\s\S]*?\n\}/)?.[0];
  assert.ok(model, "LocationAgreement is missing from the schema");
  for (const column of ["fileName", "fileUrl", "fileType"]) {
    assert.match(model, new RegExp(`\\b${column}\\b`), column);
  }
  for (const dead of ["title", "documentId", "effectiveAt", "expiresAt", "notes"]) {
    assert.doesNotMatch(
      model,
      new RegExp(`^\\s*${dead}\\s`, "m"),
      `${dead} came back. It had no writer and no reader before; give it both or leave it out.`,
    );
  }
  assert.match(model, /status\s+String\s+@default\("DRAFT"\)/);
  // The Document side of the dropped relation has to go with it.
  assert.doesNotMatch(read(SCHEMA), /LocationAgreementDocument/);
});

test("the migration drops the dead columns and adds the file", () => {
  const sql = read(MIGRATION);
  for (const dead of ["title", "documentId", "effectiveAt", "expiresAt", "notes"]) {
    assert.match(sql, new RegExp(`DROP COLUMN IF EXISTS "${dead}"`), dead);
  }
  for (const column of ["fileName", "fileUrl", "fileType"]) {
    assert.match(sql, new RegExp(`ADD COLUMN "${column}" TEXT NOT NULL`), column);
  }
  assert.match(sql, /DROP CONSTRAINT IF EXISTS "LocationAgreement_documentId_fkey"/);
  assert.match(sql, /SET DEFAULT 'DRAFT'/);
});
