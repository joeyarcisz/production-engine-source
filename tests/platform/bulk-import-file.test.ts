/**
 * Bulk-import parser: the pure half of tenant onboarding.
 *
 * Covers the three things that decide whether a producer's real spreadsheet
 * imports correctly: header matching against the names they actually use,
 * the dollars-to-cents boundary, and per-row failure isolation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BulkImportParseError,
  deriveImportKey,
  parseLocationCsv,
  parseClientCsv,
  parseGearCsv,
  parseVendorCsv,
} from "../../lib/bulk-import-file";

function okValues<T>(outcome: { rows: Array<{ kind: string }> }): T[] {
  return outcome.rows
    .filter((r): r is { kind: "ok"; line: number; value: T } => r.kind === "ok")
    .map((r) => r.value);
}

test("bulk import parser", async (t) => {
  await t.test("reads a producer's own vendor column names", () => {
    // Nothing here is the donor's schema: this is what a working producer's
    // sheet actually looks like, with a blank line and an extra column.
    const csv = [
      "Company,Service Type,Primary Contact,Email,Phone,Comments,Rating",
      "Cine Rental Co,Equipment Rental,Dana Reyes,dana@example.test,555-0100,net 30,A",
      "Bright Grip,Grip & Electric,,rentals@example.test,,,B",
    ].join("\n");
    const outcome = parseVendorCsv(csv);
    const rows = okValues<{
      name: string;
      category: string | null;
      contactName: string | null;
      email: string | null;
      notes: string | null;
    }>(outcome);

    assert.equal(rows.length, 2);
    assert.equal(rows[0].name, "Cine Rental Co");
    assert.equal(rows[0].category, "Equipment Rental");
    assert.equal(rows[0].contactName, "Dana Reyes");
    assert.equal(rows[0].notes, "net 30");
    // Empty cells become null, not "".
    assert.equal(rows[1].contactName, null);
    // A column the parser does not know is reported, not fatal.
    assert.deepEqual(outcome.ignoredColumns, ["Rating"]);
  });

  await t.test("header matching ignores case, spacing and punctuation", () => {
    const outcome = parseVendorCsv("VENDOR NAME,e-mail\nAcme,a@example.test\n");
    const rows = okValues<{ name: string; email: string | null }>(outcome);
    assert.equal(rows[0].name, "Acme");
    assert.equal(rows[0].email, "a@example.test");
  });

  await t.test("day rate converts dollars to integer cents exactly once", () => {
    const outcome = parseLocationCsv(
      'Name,City,Day Rate\nWarehouse A,Dallas,1250\nLoft B,Austin,"$2,400.50"\nStudio C,Denver,\n',
    );
    const rows = okValues<{ name: string; dayRateCents: number | null }>(outcome);
    assert.equal(rows[0].dayRateCents, 125000);
    // Currency symbol and thousands separator survive; 2400.50 -> 240050.
    assert.equal(rows[1].dayRateCents, 240050);
    // No rate is null, not 0. Zero would claim the location is free.
    assert.equal(rows[2].dayRateCents, null);
  });

  await t.test("half-cent day rate quantizes on the decimal string", () => {
    // 1.005 is the case that separates the two implementations: quantizing on
    // the decimal string gives 101, while Math.round(1.005 * 100) gives 100
    // because the float is really 100.49999999999999.
    const outcome = parseLocationCsv("Name,Day Rate\nX,1.005\nY,2.675\n");
    const rows = okValues<{ dayRateCents: number }>(outcome);
    assert.equal(rows[0].dayRateCents, 101);
    assert.equal(rows[1].dayRateCents, 268);
  });

  await t.test("one bad row does not drop the good rows", () => {
    const outcome = parseLocationCsv(
      [
        "Name,Day Rate",
        "Good One,100",
        "Bad Rate,about a grand",
        ",300",
        "Good Two,200",
        "Negative,-50",
      ].join("\n") + "\n",
    );
    const ok = okValues<{ name: string }>(outcome);
    assert.deepEqual(
      ok.map((r) => r.name),
      ["Good One", "Good Two"],
    );

    const invalid = outcome.rows.filter((r) => r.kind === "invalid");
    assert.equal(invalid.length, 3);
    // Line numbers are the producer's spreadsheet lines (header is line 1).
    assert.deepEqual(
      invalid.map((r) => r.line),
      [3, 4, 6],
    );
    assert.match(invalid[0].kind === "invalid" ? invalid[0].reason : "", /not a dollar amount/);
    assert.match(invalid[1].kind === "invalid" ? invalid[1].reason : "", /No location name/);
    assert.match(invalid[2].kind === "invalid" ? invalid[2].reason : "", /negative/);
  });

  await t.test("import key is stable across re-exports and prefers an explicit id", () => {
    // Same vendor, cosmetically different in a later export.
    assert.equal(
      deriveImportKey(null, "Cine  Rental Co"),
      deriveImportKey(null, "cine rental co"),
    );
    // An id column wins, and can never collide with a name-derived key.
    assert.equal(deriveImportKey("V-77", "Cine Rental Co"), "ext:V-77");
    assert.notEqual(deriveImportKey("V-77", "x"), deriveImportKey(null, "V-77"));
  });

  await t.test("a client list reads Client, Company or Customer as the name", () => {
    const outcome = parseClientCsv("Customer,Notes,Terms\nAcme Films,Net 30,x\n,orphan,\n");
    assert.deepEqual(okValues<{ name: string; notes: string | null }>(outcome).map((v) => [v.name, v.notes]), [
      ["Acme Films", "Net 30"],
    ]);
    assert.equal(outcome.rows.filter((r) => r.kind === "invalid").length, 1);
    assert.deepEqual(outcome.ignoredColumns, ["Terms"]);
    assert.throws(
      () => parseClientCsv("City,Phone\nDallas,555-0100\n"),
      (e: unknown) => e instanceof BulkImportParseError && /"Client"/.test(e.message),
    );
  });

  await t.test("a gear list keys on SKU and converts both dollar columns once", () => {
    const outcome = parseGearCsv(
      "Item,Serial,Qty,Day Rate,Replacement Value\nFX6,SN-1,2,\"$350.50\",\"6,000\"\nC-Stand,,abc,,\nApple Box,,,twenty,\n",
    );
    const ok = okValues<{
      importKey: string; quantity: number | null; dailyRateCents: number | null; replacementValueCents: number | null;
    }>(outcome);
    assert.deepEqual(ok, [
      { ...ok[0], importKey: "ext:SN-1", quantity: 2, dailyRateCents: 35050, replacementValueCents: 600000 },
    ]);
    const reasons = outcome.rows.flatMap((r) => (r.kind === "invalid" ? [r.reason] : []));
    assert.equal(reasons.length, 2);
    assert.match(reasons[0], /Quantity/);
    assert.match(reasons[1], /Daily rate/);
  });

  await t.test("file-level problems throw producer-facing copy", () => {
    assert.throws(() => parseVendorCsv(""), BulkImportParseError);
    assert.throws(() => parseVendorCsv("just some prose with no commas"), BulkImportParseError);
    // ...but a one-column list of names is a valid CSV and must still import.
    const oneColumn = parseVendorCsv("Name\nCine Rental Co\nBright Grip\n");
    assert.equal(okValues<{ name: string }>(oneColumn).length, 2);
    assert.throws(() => parseVendorCsv("Name,City\n"), BulkImportParseError);
    // A CSV with data but no name column cannot be imported at all.
    assert.throws(
      () => parseVendorCsv("City,Phone\nDallas,555-0100\n"),
      (e: unknown) =>
        e instanceof BulkImportParseError && /name column/.test(e.message),
    );
  });
});
