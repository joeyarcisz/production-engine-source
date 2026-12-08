/**
 * A vendor was write-once, and the route that would have fixed that was unsafe
 * to call.
 *
 * /app/vendors/new writes a vendor. /app/vendors/[id] displays it across 469
 * lines. Between them, nothing. PATCH and DELETE on /api/vendors/[id] were
 * complete and had NO CALLER anywhere in the product, so a name typed wrong, an
 * email that bounced, or a vendor who changed hands stayed that way for the
 * life of the workspace, and the only recorded fix was to create a second
 * vendor beside the first.
 *
 * The reason that gap survived is the interesting half: the DELETE route was
 * not safe to reach. It counted `quotes` and `vendorContacts` and stopped,
 * while five more relations point at Vendor and split two ways.
 *
 *   RESTRICT (commitments, invoices): the database refuses and Prisma
 *   raises, so the route answered 500 for a case it means to answer 409.
 *
 *   CASCADE (holds, bookings): the database obeys. Deleting a vendor that had
 *   a booking on a shoot day deleted THE BOOKING, silently, on a route whose
 *   own error message promises that a vendor with linked records cannot be
 *   deleted. A day loses a row and nothing anywhere says why.
 *
 * So this guard is mostly about that classification. Every relation on Vendor
 * has to be either counted by the guard, or listed here as a cascade that is
 * correct because the rows are ABOUT the vendor rather than merely pointing at
 * it. A relation added later lands in neither and fails, which is the only way
 * this stays true: the hole was opened by a schema that grew past a hand-typed
 * list of two.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

const ROUTE = "app/api/vendors/[id]/route.ts";
const PANEL = "components/admin/VendorEditPanel.tsx";
const DETAIL = "app/app/vendors/[id]/page.tsx";

/** Every list-valued relation field declared on `model Vendor`. */
function vendorRelations(): string[] {
  const schema = read("prisma/schema.prisma");
  const start = schema.indexOf("\nmodel Vendor {");
  assert.notEqual(start, -1, "model Vendor must exist");
  const body = schema.slice(start, schema.indexOf("\n}", start));
  // A scalar list (`aliases String[]`) is a column on the Vendor row, not a
  // relation: it goes with the row and there is nothing to cascade or count.
  // Prisma's scalar types are a closed set, so excluding them cannot hide a
  // real relation.
  const SCALAR =
    /^(String|Int|Float|Boolean|DateTime|Json|Decimal|BigInt|Bytes)$/;
  return [...body.matchAll(/^\s{2}(\w+)\s+(\w+)\[\]/gm)]
    .filter((hit) => !SCALAR.test(hit[2]))
    .map((hit) => hit[1]);
}

/**
 * Relations whose rows exist only to describe this vendor, so removing the
 * vendor removing them is the correct outcome rather than data loss. This is a
 * short list on purpose: a row that a PRODUCER put somewhere else in the
 * product and that merely names the vendor does not belong here.
 */
const CASCADES_ON_PURPOSE: Record<string, string> = {
  preferredRateHistory:
    "rate memory derived from this vendor's own invoices; meaningless without it",
};

describe("deleting a vendor cannot quietly take other records with it", () => {
  test("every Vendor relation is either counted or a deliberate cascade", () => {
    const route = read(ROUTE);
    const counted = /_count: \{\s*select: \{([\s\S]*?)\},\s*\},/.exec(route)?.[1] ?? "";
    const guarded = [...counted.matchAll(/(\w+): true/g)].map((hit) => hit[1]);

    const unclassified = vendorRelations().filter(
      (relation) =>
        !guarded.includes(relation) && !(relation in CASCADES_ON_PURPOSE),
    );
    assert.deepEqual(
      unclassified,
      [],
      `these relations point at Vendor and the delete guard has never heard of them, ` +
        `so a vendor delete either 500s (onDelete: Restrict) or silently removes them ` +
        `(onDelete: Cascade): ${unclassified.join(", ")}. Count it in the guard, or ` +
        `add it to CASCADES_ON_PURPOSE with the reason it is derived data.`,
    );
  });

  test("the two schedule relations are counted, because deleting them is data loss", () => {
    // Named individually rather than left to the sweep above: these are the two
    // that CASCADE, so a regression here is silent in the database and silent
    // in TypeScript. holds and bookings are records a producer made on a shoot
    // day, not facts about the vendor.
    const route = read(ROUTE);
    for (const relation of ["holds", "bookings", "commitments", "invoices"]) {
      assert.match(
        route,
        new RegExp(`${relation}: true`),
        `${relation} must be counted before a vendor is deleted`,
      );
    }
  });

  test("the refusal names what is holding the vendor", () => {
    const route = read(ROUTE);
    // "Vendor has linked records and cannot be deleted" told a producer nothing
    // about which record or where to go and clear it.
    assert.match(route, /VENDOR_LINK_LABELS/);
    assert.match(
      route,
      /status: 409/,
      "a vendor that cannot be deleted is a conflict, not an error",
    );
  });
});

describe("a vendor can be corrected after it is created", () => {
  test("the detail page mounts the edit panel", () => {
    const detail = read(DETAIL);
    assert.match(detail, /import VendorEditPanel from "@\/components\/admin\/VendorEditPanel"/);
    assert.match(detail, /<VendorEditPanel/);
  });

  test("the panel calls the routes that had no caller", () => {
    const panel = read(PANEL);
    assert.match(panel, /method: "PATCH"/);
    assert.match(panel, /method: "DELETE"/);
    assert.match(panel, /\/api\/vendors\/\$\{vendor\.id\}/);
  });

  test("every field the PATCH schema accepts is offered", () => {
    // The route's updateSchema is the contract. A field it accepts that the
    // panel never sends is a field that stays wrong forever, which is the
    // defect this panel exists to close.
    const route = read(ROUTE);
    // Tolerates both `z.object({...}).strict()` and the wrapped form
    // Prettier produces once the field list grows past one line.
    const schema =
      /const updateSchema = z\s*\.?\s*object\(\{([\s\S]*?)\}\)\s*\.strict\(\);/.exec(
        route,
      )?.[1];
    assert.ok(schema, "updateSchema must stay a single object literal");
    const fields = [...schema.matchAll(/(\w+): z\./g)].map((hit) => hit[1]);
    assert.ok(fields.length >= 6, `expected the full field set, found ${fields.length}`);

    const panel = read(PANEL);
    const missing = fields.filter(
      (field) => !new RegExp(`\\b${field}:`).test(panel),
    );
    assert.deepEqual(
      missing,
      [],
      `the route accepts these and the panel never sends them: ${missing.join(", ")}`,
    );
  });

  test("clearing the category select clears the id, not just the label", () => {
    // category and categoryId are two columns coalesced by lib/preferred-rate.ts
    // in that order. Sending one without the other leaves a vendor filed under
    // a category the producer just removed.
    const panel = read(PANEL);
    assert.match(panel, /categoryId: categoryId \|\| null,/);
    assert.match(panel, /category: chosen\?\.name \?\? categoryFallback/);
  });
});
