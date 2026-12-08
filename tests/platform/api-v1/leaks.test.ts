/**
 * No money, crew paperwork or personal contact data in any v1 response
 * (FR-005, SC-002).
 *
 * Two layers. The schema layer walks every response schema in the registry,
 * splits each key on `_`, and fails on a denylisted segment; the only
 * exceptions are a contact's email and phone. The runtime layer calls every
 * route against a workspace seeded with private values in every column that
 * must not leave, checks each body against its strict schema (so a serializer
 * cannot add a key the schema does not list), and searches the bodies for the
 * private values themselves. An internal review note is never returned.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";

import { ALL_READ_SCOPES, bootApiV1, concretePath, seedWorkspace } from "./harness";

const DENYLIST = new Set([
  "cents",
  "amount",
  "rate",
  "price",
  "budget",
  "w9",
  "i9",
  "ssn",
  "tax",
  "bank",
  "routing",
  "phone",
  "email",
  "notes",
  "billing",
  "qb",
]);

/** `contact.email` and `contact.phone` are the one allowed exception (FR-005). */
const ALLOWED = new Set(["contact.email", "contact.phone"]);

type JsonSchema = {
  type?: string | string[];
  title?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  $defs?: Record<string, JsonSchema>;
  additionalProperties?: boolean | JsonSchema;
};

/** Every property key in a JSON schema, with the title of the object that holds it. */
function keysOf(schema: JsonSchema, owner: string, out: { owner: string; key: string }[] = []) {
  if (schema.properties) {
    const here = schema.title ?? owner;
    for (const [key, child] of Object.entries(schema.properties)) {
      out.push({ owner: here, key });
      keysOf(child, here, out);
    }
  }
  if (schema.items) keysOf(schema.items, owner, out);
  for (const branch of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]) keysOf(branch, owner, out);
  for (const def of Object.values(schema.$defs ?? {})) keysOf(def, owner, out);
  return out;
}

function deniedKeys(keys: { owner: string; key: string }[]) {
  return keys.filter(({ owner, key }) => key.split("_").some((segment) => DENYLIST.has(segment)) && !ALLOWED.has(`${owner}.${key}`));
}

test("no response schema carries a money or personal-data key", async () => {
  process.env.API_V1_ENABLED = "1";
  const { V1_ROUTES } = await import("../../../lib/api-v1/registry");
  let walked = 0;
  for (const route of V1_ROUTES) {
    if (!route.response) continue;
    const schema = z.toJSONSchema(route.response, { unrepresentable: "any" }) as JsonSchema;
    const keys = keysOf(schema, route.id);
    walked += keys.length;
    assert.deepEqual(deniedKeys(keys), [], `${route.method} ${route.path} exposes a denylisted key`);
    // Every object in a response is closed: unknown keys cannot ride along.
    assert.doesNotMatch(JSON.stringify(schema), /"additionalProperties":true/, `${route.path} has an open object`);
  }
  assert.ok(walked > 60, "the walk found the response keys");

  // The denylist is live: a key it should catch is caught.
  assert.equal(deniedKeys([{ owner: "project", key: "budget_low_cents" }]).length, 1);
  assert.equal(deniedKeys([{ owner: "crew_member", key: "phone" }]).length, 1);
  assert.equal(deniedKeys([{ owner: "contact", key: "phone" }]).length, 0);
});

test("no v1 webhook payload carries a money or personal-data key", async () => {
  const { V1_WEBHOOK_PAYLOADS } = await import("../../../lib/api-v1/webhook-payloads");
  let walked = 0;
  for (const [event, schema] of Object.entries(V1_WEBHOOK_PAYLOADS)) {
    const json = z.toJSONSchema(schema, { unrepresentable: "any" }) as JsonSchema;
    const keys = keysOf(json, event);
    walked += keys.length;
    assert.deepEqual(deniedKeys(keys), [], `the ${event} payload exposes a denylisted key`);
    assert.doesNotMatch(JSON.stringify(json), /"additionalProperties":true/, `the ${event} payload has an open object`);
  }
  assert.equal(Object.keys(V1_WEBHOOK_PAYLOADS).length, 7, "all seven v1 events are walked");
  assert.ok(walked > 50, "the walk found the payload keys");
});

test("responses match their strict schemas and carry none of the private values", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, call, makeToken, registry } = env;
  try {
    const a = await seedWorkspace(prisma, "leak-a");
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Partner", [...ALL_READ_SCOPES, "webhooks:manage"]);
    // A webhook endpoint answers only to the token that made it, so this one is made through the API.
    process.env.MCP_CREDENTIAL_KEY ??= Buffer.alloc(32, 7).toString("base64");
    const endpoint = await call("POST", "/api/v1/webhook-endpoints", {
      token,
      body: { name: "Partner hook", url: "https://hooks.partner.example/pe", events: ["deliverable_status_changed"] },
    });
    assert.equal(endpoint.status, 201, JSON.stringify(endpoint.body));
    const extra = { "/api/v1/webhook-endpoints/{id}": endpoint.body.id };

    const PRIVATE = [
      "private",
      "INTERNAL ONLY",
      "blob.test",
      "512-555-0199",
      "512-555-0123",
      "512-555-0111",
      "owner@location.test",
      "9 Home Rd",
      "1Z999",
      "Private Person",
      "@private",
      "qb-1",
    ];
    // Seeded money values. Matched only as a whole number, never inside a
    // longer run of letters or digits, because a random cuid such as
    // "cmunj0e5900002..." can contain "90000" by chance.
    const PRIVATE_NUMBERS = ["1000000", "2000000", "150000", "90000"];

    // Reads here; each write's response is checked against its schema in writes-*.test.ts and links.test.ts.
    for (const route of registry.V1_ROUTES.filter((entry) => entry.method === "GET")) {
      const res = await call(route.method, concretePath(route.path, a, extra), { token });
      assert.equal(res.status, 200, `${route.path}: ${JSON.stringify(res.body)}`);
      if (route.response) {
        const parsed = route.response.safeParse(res.body);
        assert.ok(parsed.success, `${route.path} returned a body its schema rejects: ${parsed.success ? "" : parsed.error.message}`);
      }
      if (route.public) continue;
      const text = JSON.stringify(res.body);
      for (const value of PRIVATE) {
        assert.ok(!text.includes(value), `${route.path} leaks "${value}"`);
      }
      for (const value of PRIVATE_NUMBERS) {
        assert.doesNotMatch(text, new RegExp(`(?<![0-9A-Za-z])${value}(?![0-9A-Za-z])`), `${route.path} leaks ${value}`);
      }
      if (!route.path.startsWith("/api/v1/contacts")) {
        assert.ok(!text.includes("512-555-0100") && !text.includes(`buyer@leak-a.test`), `${route.path} leaks a contact's details`);
      }
    }

    // The contact exception is exactly the FR-005 field list.
    const contact = await call("GET", `/api/v1/contacts/${a.contact.id}`, { token });
    assert.deepEqual(Object.keys(contact.body).sort(), [
      "client_id",
      "company",
      "created_at",
      "email",
      "id",
      "name",
      "phone",
      "role",
      "stage",
      "updated_at",
    ]);
    assert.equal(contact.body.email, "buyer@leak-a.test");

    // Crew: name, role and booking status only.
    const crew = await call("GET", `/api/v1/projects/${a.project.id}/crew`, { token });
    assert.deepEqual(crew.body.data, [{ id: a.crew.id, name: "Dana Gaffer", role: "Gaffer", booking_status: "booked" }]);

    // Internal notes never leave, and neither do replies to them.
    await prisma.reviewNote.create({
      data: { tenantId: a.tenant.id, deliverableVersionId: a.version.id, parentId: a.internalNote.id, body: "INTERNAL ONLY reply", authorKind: "TEAM", authorName: "Producer", internal: true },
    });
    const notes = await call("GET", `/api/v1/versions/${a.version.id}/notes`, { token });
    assert.deepEqual(notes.body.data.map((row: { id: string }) => row.id), [a.clientNote.id]);
    const deliverable = await call("GET", `/api/v1/deliverables/${a.deliverable.id}`, { token });
    assert.equal(deliverable.body.open_note_count, 1, "the open count does not count internal notes");

    // An uploaded cut's private blob address never leaves; a link cut's URL does.
    const versions = await call("GET", `/api/v1/deliverables/${a.deliverable.id}/versions`, { token });
    assert.equal(versions.body.data[0].kind, "upload");
    assert.equal(versions.body.data[0].external_url, null);
  } finally {
    await db.stop();
  }
});
