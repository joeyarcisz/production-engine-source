/**
 * A deal memo cannot go out, or be signed, with the producer's terms blank.
 *
 * Production, 2026-09-29: a crew-deal-memo created through POST
 * /api/documents with only employingEntity, crewLegalName and role was
 * shared and signed. The create route validates that slug against the
 * starter library, which requires only those three. The template row the
 * signer reads requires rate and work dates too, owned by the producer
 * (prefilledByAdmin), so the signer saw "Rate *" and "Work dates *" as empty
 * read-only boxes, signed anyway, and the signature booked the crew line on a
 * record reading "RATE Not provided, WORK DATES Not provided".
 *
 *  1. The rule: producerRequiredFieldErrors names exactly the blank required
 *     fields the producer owns, never the signer's, and an untouched date
 *     range ("|") is blank.
 *  2. Share refuses while any are blank, and names them to the producer.
 *  3. The sign route refuses too, before the signature and before the
 *     booking, for a memo shared before this rule or edited after sharing.
 *     A filled memo still signs.
 *  4. The signer page says why and does not offer a button that fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_DOCUMENT_TEMPLATES } from "../../lib/document-templates";
import {
  producerMissingFieldList,
  producerRequiredFieldErrors,
  signerRequiredFieldErrors,
} from "../../lib/document-signer-fields";
import { planDocumentShare } from "../../lib/document-share";
import type { FieldSchema } from "../../lib/document-types";
import { startDatabase } from "./helpers/ephemeral-db";
import { AsyncLocalStorage } from "node:async_hooks";

// Next's request storage is built from this global when its modules load; the
// Next server installs it, a bare test process does not.
(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const memoSeed = DEFAULT_DOCUMENT_TEMPLATES.find((t) => t.slug === "crew-deal-memo")!;
const memo = memoSeed.fieldSchema as unknown as FieldSchema;
// Exactly what the production document carried.
const asCreated = { employingEntity: "Harbor Light Media LLC", crewLegalName: "Rosa Delgado", role: "Gaffer" };
const filled = { ...asCreated, rate: "650", workDates: "2026-10-05|2026-10-06" };

test("the blank producer terms are named, and only those", () => {
  const missing = producerRequiredFieldErrors(memo, asCreated);
  assert.deepEqual(Object.keys(missing).sort(), ["rate", "workDates"]);
  assert.equal(producerMissingFieldList(memo, missing), "Rate and Work dates");
  assert.ok(!("crewName" in missing), "the crew member's own name is the signer's to give");
  assert.deepEqual(producerRequiredFieldErrors(memo, filled), {});
  // Terms is optional; leaving it blank does not block anything.
  assert.ok(!("terms" in producerRequiredFieldErrors(memo, {})));
});

test("an untouched date range is blank, for the producer and the signer alike", () => {
  assert.ok("workDates" in producerRequiredFieldErrors(memo, { ...filled, workDates: "|" }));
  assert.ok(!("workDates" in producerRequiredFieldErrors(memo, { ...filled, workDates: "2026-10-05|" })));
  const release = DEFAULT_DOCUMENT_TEMPLATES.find((t) => t.slug === "location-release")!
    .fieldSchema as unknown as FieldSchema;
  assert.ok("shootDates" in signerRequiredFieldErrors(release, { shootDates: "|" }));
});

test("share refuses while the producer's terms are blank, and says which", () => {
  const refused = planDocumentShare({
    status: "DRAFT",
    isExternal: true,
    recipientEmail: "rosa@example.invalid",
    missingProducerFields: producerMissingFieldList(memo, producerRequiredFieldErrors(memo, asCreated)),
  });
  assert.equal(refused.ok, false);
  assert.ok(!refused.ok && refused.httpStatus === 400);
  assert.match(!refused.ok ? refused.error : "", /^Fill in Rate and Work dates before sharing\./);

  const allowed = planDocumentShare({
    status: "DRAFT",
    isExternal: true,
    recipientEmail: "rosa@example.invalid",
    missingProducerFields: producerMissingFieldList(memo, producerRequiredFieldErrors(memo, filled)),
  });
  assert.equal(allowed.ok, true);
});

test("the share route checks the stored terms before anything goes out", () => {
  const share = read("app/api/documents/[id]/share/route.ts");
  assert.match(share, /fieldSchema: true/, "the route loads the schema it checks against");
  assert.match(share, /missingProducerFields: producerMissingFieldList\(fieldSchema, missingProducer\)/);
  const plan = share.indexOf("planDocumentShare(");
  assert.ok(plan > 0 && plan < share.indexOf("prisma.document.updateMany"), "refused before DRAFT becomes SENT");
  assert.ok(plan < share.indexOf("sendEmail("), "refused before any mail");
});

test("the signer page says why instead of offering a button that fails", () => {
  const form = read("components/documents/PublicDocumentForm.tsx");
  assert.match(form, /producerRequiredFieldErrors\(fieldSchema, initialFormData\)/);
  assert.match(form, /disabled=\{busy \|\| blockedBySender\}/);
  assert.match(form, /from\s+the sender\. Ask them to fill it in/);
});

test("the sign route refuses a memo with blank terms and books nothing; a filled memo signs", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the deal memo sign proof could not start a database; do not skip it in CI.");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { POST } = await import("../../app/api/doc/[token]/sign/route");
    // The route's rate limit reads the client address through next/headers,
    // which throws outside a request. These two stores are the least Next
    // needs to answer headers() without a server around the handler.
    const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external.js");
    const { workUnitAsyncStorage } = await import(
      "next/dist/server/app-render/work-unit-async-storage.external.js"
    );
    const inRequest = <T,>(fn: () => Promise<T>) =>
      workAsyncStorage.run({ route: "/api/doc/[token]/sign" } as never, () =>
        workUnitAsyncStorage.run(
          { type: "private-cache", phase: "action", headers: new Headers({ "x-real-ip": "203.0.113.7" }) } as never,
          fn,
        ),
      );

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "memo-terms", name: "Memo Terms" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Unassigned", isDefault: true } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const template = await prismaUnsafe.documentTemplate.create({
      data: {
        tenantId: tenant.id,
        name: memoSeed.name,
        slug: memoSeed.slug,
        category: memoSeed.category,
        description: memoSeed.description,
        requiresSignature: true,
        isExternal: true,
        fieldSchema: memoSeed.fieldSchema,
      },
    });
    const sentMemo = async (formData: Record<string, string>, name: string) => {
      const line = await prismaUnsafe.projectCrew.create({
        data: { tenantId: tenant.id, projectId: project.id, name, role: "Gaffer", dayRateCents: 65000, bookingStatus: "held" },
      });
      const document = await prismaUnsafe.document.create({
        data: { tenantId: tenant.id, templateId: template.id, projectId: project.id, projectCrewId: line.id, status: "SENT", formData },
      });
      return { line, document };
    };
    const sign = (token: string) => inRequest(() =>
      POST(
        new Request(`http://localhost/api/doc/${token}/sign`, {
          method: "POST",
          headers: { "content-type": "application/json", "user-agent": "deal-memo-test" },
          // A signer trying to supply the terms themselves changes nothing:
          // the producer's fields are not theirs to write.
          body: JSON.stringify({ name: "Rosa Delgado", formData: { crewName: "Rosa Delgado", rate: "1", workDates: "2026-10-05|" } }),
        }),
        { params: Promise.resolve({ token }) },
      ));

    const blank = await sentMemo(asCreated, "Rosa Delgado");
    const refused = await sign(blank.document.token);
    assert.equal(refused.status, 409);
    const body = (await refused.json()) as { error: string; producerFieldErrors: Record<string, string> };
    assert.match(body.error, /missing Rate and Work dates from the sender/);
    assert.deepEqual(Object.keys(body.producerFieldErrors).sort(), ["rate", "workDates"]);
    const after = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: blank.document.id }, include: { signatures: true } });
    assert.equal(after.status, "SENT", "the document stays open for the producer to finish");
    assert.equal(after.signatures.length, 0, "no signature is recorded");
    assert.equal((await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id: blank.line.id } })).bookingStatus, "held", "the crew line is not booked");

    const ready = await sentMemo(filled, "Sam Ortiz");
    const signed = await sign(ready.document.token);
    assert.equal(signed.status, 200);
    const done = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: ready.document.id } });
    assert.equal(done.status, "COMPLETED");
    assert.equal((done.formData as Record<string, unknown>).rate, "650", "the producer's rate stands, not the signer's");
    assert.equal((await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id: ready.line.id } })).bookingStatus, "booked");
  } finally {
    await db.stop();
  }
});
