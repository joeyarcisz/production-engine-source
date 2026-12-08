import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryIntakeBlobStore } from "../../lib/intake/blob-store";
import { startDatabase } from "./helpers/ephemeral-db";
import { redactPath, redactUrl, REDACTED } from "../../lib/observability/redact";
import { resolveSection } from "../../lib/section-permissions";
import {
  treatmentAssetKey,
  isTreatmentAssetKey,
  treatmentAssetUrl,
  treatmentAssetKeyFromUrl,
  normalizeTreatmentBackgroundUrl,
  validateTreatmentImageBytes,
  storeTreatmentImage,
  isPublicTreatmentAssetAllowed,
} from "../../lib/treatment-assets";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

test("public asset URLs redact the bearer while private asset routes retain their production section", () => {
  assert.equal(redactPath("/api/treatment/fictional-token/assets"), `/api/treatment/${REDACTED}/assets`);
  assert.equal(redactUrl("https://app.invalid/api/treatment/fictional-token/assets?key=private-image-key"), `/api/treatment/${REDACTED}/assets`);
  assert.equal(resolveSection("/api/treatment/fictional-token/assets").kind, "ungated");
  const privateRoute = resolveSection("/api/production/projects/fictional-project/treatment/assets");
  assert.equal(privateRoute.kind, "gated");
  assert.ok(privateRoute.kind === "gated" && privateRoute.section === "production");
});

test("private treatment keys and URLs cannot cross projects, tenants, or origins", () => {
  const key = treatmentAssetKey("tenant_a", "project_a", "png");
  assert.equal(isTreatmentAssetKey(key, "tenant_a", "project_a"), true);
  assert.equal(isTreatmentAssetKey(key, "tenant_b", "project_a"), false);
  assert.equal(isTreatmentAssetKey(key, "tenant_a", "project_b"), false);
  assert.equal(isTreatmentAssetKey(`${key}/../other.png`, "tenant_a", "project_a"), false);
  assert.throws(() => treatmentAssetKey("../tenant", "project_a", "png"));
  const url = treatmentAssetUrl("project_a", key);
  assert.equal(treatmentAssetKeyFromUrl(url, "tenant_a", "project_a"), key);
  assert.equal(treatmentAssetKeyFromUrl(url, "tenant_b", "project_a"), null);
  assert.equal(treatmentAssetKeyFromUrl(url.replace("project_a/treatment", "project_b/treatment"), "tenant_a", "project_a"), null);
  assert.equal(treatmentAssetKeyFromUrl(`https://evil.invalid${url}`, "tenant_a", "project_a"), null);
  assert.equal(treatmentAssetKeyFromUrl(`https://app.invalid${url}`, "tenant_a", "project_a", "https://app.invalid"), key);
  assert.equal(normalizeTreatmentBackgroundUrl(`https://app.invalid${url}`, "tenant_a", "project_a", "https://app.invalid"), url);
  assert.equal(normalizeTreatmentBackgroundUrl("https://legacy.invalid/image.jpg", "tenant_a", "project_a", "https://app.invalid"), "https://legacy.invalid/image.jpg");
  for (const invalid of [`https://evil.invalid${url}`, `${url}&key=another`, "javascript:alert(1)", "/relative-file.png", "https://user:secret@legacy.invalid/image.jpg"]) {
    assert.throws(() => normalizeTreatmentBackgroundUrl(invalid, "tenant_a", "project_a", "https://app.invalid"));
  }
});

test("image upload validates decoded bytes and limits before private storage", async () => {
  // Storing an image reserves its size against the workspace's storage cap,
  // so this runs against a real database with a capped (Free) workspace.
  const db = await startDatabase();
  assert.ok(db, "the storage reservation needs a database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "treatment-free", name: "Treatment", status: "FREE" } });
    const store = new InMemoryIntakeBlobStore();
    const actual = await validateTreatmentImageBytes(PNG);
    assert.equal(actual.contentType, "image/png");
    assert.equal(actual.width, 1);
    const image = await storeTreatmentImage({ tenantId: tenant.id, projectId: "p1", name: "reference.png", bytes: PNG, store });
    assert.equal(isTreatmentAssetKey(image.key, tenant.id, "p1"), true);
    assert.deepEqual(await store.get(image.key), new Uint8Array(PNG));
    const after = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
    assert.equal(after.storageKibUsed, Math.ceil(PNG.length / 1024), "the stored image counts against the cap, in whole KiB");
  } finally {
    await db.stop();
  }
  await assert.rejects(validateTreatmentImageBytes(Buffer.from("<svg>not a PNG</svg>")));
  await assert.rejects(validateTreatmentImageBytes(Buffer.alloc(3 * 1024 * 1024 + 1)));
  await assert.rejects(validateTreatmentImageBytes(PNG.subarray(0, 24)));
});

test("public image capability covers only enabled pages of the current nonexpired treatment", () => {
  const key = treatmentAssetKey("t1", "p1", "png");
  const other = treatmentAssetKey("t1", "p1", "png");
  const treatment = {
    tenantId: "t1", projectId: "p1", status: "SUBMITTED", viewToken: "a".repeat(64),
    viewTokenExpiresAt: new Date(Date.now() + 60_000),
    slides: [{ enabled: true, backgroundImageUrl: treatmentAssetUrl("p1", key) }],
  };
  assert.equal(isPublicTreatmentAssetAllowed(treatment, key), true);
  assert.equal(isPublicTreatmentAssetAllowed(treatment, other), false);
  assert.equal(isPublicTreatmentAssetAllowed({ ...treatment, slides: [{ ...treatment.slides[0], enabled: false }] }, key), false);
  assert.equal(isPublicTreatmentAssetAllowed({ ...treatment, viewToken: null }, key), false);
  assert.equal(isPublicTreatmentAssetAllowed({ ...treatment, status: "SUPERSEDED" }, key), false);
  assert.equal(isPublicTreatmentAssetAllowed({ ...treatment, viewTokenExpiresAt: new Date(0) }, key), false);
});
