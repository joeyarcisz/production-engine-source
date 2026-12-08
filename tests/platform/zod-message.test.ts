import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { zodMessage } from "../../lib/zod-message";

function messageFor(schema: z.ZodType, value: unknown, fallback?: string) {
  const parsed = schema.safeParse(value);
  assert.equal(parsed.success, false, "fixture should fail to parse");
  if (parsed.success) throw new Error("unreachable");
  return zodMessage(parsed.error, fallback);
}

describe("validation messages written for the person filling the form", () => {
  test("names the field instead of quoting Zod at the user", () => {
    // The exact defect: /app/gear/items/new answered a producer with
    // "Too small: expected string to have >=1 characters".
    assert.equal(
      messageFor(z.object({ category: z.string().min(1) }), { category: "" }),
      "Category is required",
    );
    assert.equal(
      messageFor(z.object({ category: z.string().min(1) }), {}),
      "Category is required",
    );
  });

  test("turns a field name into words and drops a trailing Id", () => {
    assert.equal(
      messageFor(z.object({ customerEmail: z.string().email() }), { customerEmail: "nope" }),
      "Customer email must be a valid email address",
    );
    assert.equal(
      messageFor(z.object({ gearItemId: z.string() }), {}),
      "Gear item is required",
    );
  });

  test("reports the leaf field of a nested path", () => {
    assert.equal(
      messageFor(z.object({ items: z.array(z.object({ unitCents: z.number() })) }),
                 { items: [{ unitCents: "x" }] }),
      "Unit cents must be a number",
    );
  });

  test("covers the other shapes a form can produce", () => {
    assert.equal(
      messageFor(z.object({ items: z.array(z.string()).min(1) }), { items: [] }),
      "Items needs at least one entry",
    );
    assert.equal(
      messageFor(z.object({ note: z.string().max(3) }), { note: "abcdef" }),
      "Note must be 3 characters or fewer",
    );
    assert.equal(
      messageFor(z.object({ status: z.enum(["DRAFT", "SENT"]) }), { status: "Z" }),
      "Status must be one of: DRAFT, SENT",
    );
    assert.equal(
      messageFor(z.object({ dayRate: z.number().min(50) }), { dayRate: 10 }),
      "Day rate must be at least 50",
    );
  });

  test("keeps a hand-written refine message, which already reads as English", () => {
    const schema = z.object({ returnDate: z.string() })
      .refine((v) => v.returnDate !== "", { message: "Return date must be after pickup date" });
    assert.equal(
      messageFor(schema, { returnDate: "" }),
      "Return date must be after pickup date",
    );
  });

  test("falls back only when there is no issue to describe", () => {
    const empty = new z.ZodError([]);
    assert.equal(zodMessage(empty, "Invalid item"), "Invalid item");
    assert.equal(zodMessage(empty), "Invalid request");
  });
});
