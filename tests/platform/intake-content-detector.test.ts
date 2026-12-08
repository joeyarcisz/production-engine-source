/**
 * Magika-on-bytes seam (Phase 5, R8). Proves the manifest carries every field
 * (sha256, label, mime, score, route, detector), that detection is from BYTES,
 * that unsafe/low-confidence content QUARANTINEs (→ manual review, not silent
 * extraction), and that a real Magika model can be injected behind the same
 * interface.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  detectContentType,
  routeFor,
  sha256Hex,
  signatureContentDetector,
  SIGNATURE_DETECTOR_VERSION,
  type ContentDetector,
} from "../../lib/intake/content-detector";

const bytesOf = (s: string) => new TextEncoder().encode(s);

describe("content detector (Magika-on-bytes)", () => {
  test("manifest carries every required field", async () => {
    const m = await detectContentType(bytesOf("Two-day brand shoot in Dallas, $40k budget.\n"));
    for (const key of ["sha256", "label", "mime", "score", "route", "detector"] as const) {
      assert.ok(m[key] !== undefined && m[key] !== null, `manifest missing ${key}`);
    }
    assert.equal(m.detector, SIGNATURE_DETECTOR_VERSION);
    assert.match(m.sha256, /^[0-9a-f]{64}$/);
    assert.equal(m.route, "EXTRACT");
  });

  test("sha256 is the sha256 of the raw bytes", async () => {
    const bytes = bytesOf("hello");
    const m = await detectContentType(bytes);
    assert.equal(m.sha256, sha256Hex(bytes));
  });

  test("PDF magic bytes classify as pdf and route to extraction", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const m = await detectContentType(pdf);
    assert.equal(m.label, "pdf");
    assert.equal(m.mime, "application/pdf");
    assert.equal(m.route, "EXTRACT");
  });

  test("an ELF executable quarantines even at high score", async () => {
    const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0]);
    const m = await detectContentType(elf);
    assert.equal(m.label, "elf");
    assert.equal(m.route, "QUARANTINE");
  });

  test("binary noise quarantines (low confidence → manual review)", async () => {
    const noise = new Uint8Array(64).map((_, i) => (i % 2 === 0 ? 0x00 : 0x01));
    const m = await detectContentType(noise);
    assert.equal(m.route, "QUARANTINE");
  });

  test("empty content quarantines", async () => {
    const m = await detectContentType(new Uint8Array(0));
    assert.equal(m.label, "empty");
    assert.equal(m.route, "QUARANTINE");
  });

  test("routeFor holds unsafe labels regardless of score", () => {
    assert.equal(routeFor({ label: "executable", mime: "x", score: 0.99 }), "QUARANTINE");
    assert.equal(routeFor({ label: "pdf", mime: "application/pdf", score: 0.99 }), "EXTRACT");
    assert.equal(routeFor({ label: "txt", mime: "text/plain", score: 0.2 }), "QUARANTINE");
  });

  test("the signature detector is deterministic (same bytes → same result)", () => {
    const bytes = bytesOf("call sheet: crew call 7am, wrap 6pm\n");
    const a = signatureContentDetector.classify(bytes);
    const b = signatureContentDetector.classify(bytes);
    assert.deepEqual(a, b);
  });

  test("a real Magika-style detector can be injected behind the interface", async () => {
    const fakeMagika: ContentDetector = {
      name: "magika@1.0.0:standard_v3_3",
      classify: () => ({ label: "pdf", mime: "application/pdf", score: 0.999 }),
    };
    const m = await detectContentType(bytesOf("anything"), { detector: fakeMagika });
    assert.equal(m.detector, "magika@1.0.0:standard_v3_3");
    assert.equal(m.route, "EXTRACT");
  });
});
