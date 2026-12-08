/**
 * Extraction orchestrator (Phase 5 wire). Proves the honest-degrade contract:
 * quarantine short-circuits BEFORE any extractor (the AI-reader spy is never
 * invoked), clean text extracts with named+versioned converter provenance,
 * unreadable/empty/model-failed reads degrade to MANUAL_REVIEW (with the
 * model-call diagnostics receipt kept), never a silent success.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { extractContent, type AiDocumentReader } from "../../lib/intake/extract";
import { detectContentType } from "../../lib/intake/content-detector";
import { ModelCallError, type ModelCallDiagnostics } from "../../lib/ai/model-call";

const bytesOf = (s: string) => new TextEncoder().encode(s);

const diagnostics = (overrides: Partial<ModelCallDiagnostics> = {}): ModelCallDiagnostics => ({
  name: "intake.extraction-result",
  model: "test",
  attempts: 1,
  repaired: false,
  ok: true,
  durationMs: 1,
  validationErrors: [],
  ...overrides,
});

const neverCalledReader: AiDocumentReader = async () => {
  throw new Error("AI reader must not run for this case");
};

describe("intake extraction orchestrator", () => {
  test("quarantined bytes never reach a converter", async () => {
    const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0]);
    const manifest = await detectContentType(elf);
    let called = false;
    const spy: AiDocumentReader = async () => {
      called = true;
      throw new Error("no");
    };
    const outcome = await extractContent({ bytes: elf, manifest, aiRead: spy });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.equal(outcome.converter, "none");
    assert.equal(outcome.text, null);
    assert.equal(called, false);
    assert.match(outcome.warnings.join(" "), /quarantined/i);
  });

  test("clean text extracts with versioned converter provenance", async () => {
    const bytes = bytesOf("Two-day brand shoot in Dallas.\nDeliverables: one 60s cut.\n");
    const manifest = await detectContentType(bytes);
    const outcome = await extractContent({ bytes, manifest, aiRead: neverCalledReader });
    assert.equal(outcome.status, "SUCCEEDED");
    assert.equal(outcome.converter, "direct_text");
    assert.match(outcome.converterVersion, /@v\d+$/);
    assert.ok(outcome.text!.includes("brand shoot"));
  });

  test("a pdf routes to the AI reader and succeeds through the contract", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const manifest = await detectContentType(pdf, { filename: "brief.pdf" });
    const reader: AiDocumentReader = async ({ mediaType }) => {
      assert.equal(mediaType, "application/pdf");
      return {
        data: { text: "Extracted brief text.", readable: true, warnings: ["page 3 partial"] },
        diagnostics: diagnostics(),
      };
    };
    const outcome = await extractContent({ bytes: pdf, manifest, filename: "brief.pdf", aiRead: reader });
    assert.equal(outcome.status, "SUCCEEDED");
    assert.equal(outcome.converter, "ai_document_read");
    assert.equal(outcome.text, "Extracted brief text.");
    assert.ok(outcome.warnings.includes("page 3 partial"));
    assert.ok(outcome.diagnostics);
  });

  test("reader-judged-unreadable degrades to MANUAL_REVIEW (text kept for review)", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const manifest = await detectContentType(pdf, { filename: "scan.pdf" });
    const reader: AiDocumentReader = async () => ({
      data: { text: "[unreadable] blur", readable: false, warnings: [] },
      diagnostics: diagnostics(),
    });
    const outcome = await extractContent({ bytes: pdf, manifest, filename: "scan.pdf", aiRead: reader });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.match(outcome.warnings.join(" "), /unreadable/i);
    assert.ok(outcome.diagnostics);
  });

  test("ModelCallError degrades to MANUAL_REVIEW and keeps the receipt", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const manifest = await detectContentType(pdf, { filename: "x.pdf" });
    const failed = diagnostics({ ok: false, attempts: 3, validationErrors: ["text: Required"] });
    const reader: AiDocumentReader = async () => {
      throw new ModelCallError(failed);
    };
    const outcome = await extractContent({ bytes: pdf, manifest, filename: "x.pdf", aiRead: reader });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.equal(outcome.diagnostics?.ok, false);
    assert.equal(outcome.diagnostics?.attempts, 3);
  });

  test("an empty office read degrades instead of silently succeeding", async () => {
    // A minimal valid-but-empty zip (End Of Central Directory record only).
    const emptyZip = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]);
    const manifest = await detectContentType(emptyZip, { filename: "deck.pptx" });
    const outcome = await extractContent({
      bytes: emptyZip,
      manifest,
      filename: "deck.pptx",
      aiRead: neverCalledReader,
    });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.equal(outcome.converter, "office_xml");
    assert.equal(outcome.text, null);
  });

  test("a NON-office zip is never text-decoded into mojibake success", async () => {
    // A real zip (with a stored text entry) that is NOT an Office document.
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file("notes.txt", "hello from inside the zip");
    const bytes = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
    const manifest = await detectContentType(bytes, { filename: "assets.zip" });
    assert.equal(manifest.label, "zip");
    assert.equal(manifest.route, "EXTRACT");
    const outcome = await extractContent({
      bytes,
      manifest,
      filename: "assets.zip",
      aiRead: neverCalledReader,
    });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.equal(outcome.converter, "none");
    assert.equal(outcome.text, null);
  });

  test("truncation warning survives the readable=false degrade path", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const manifest = await detectContentType(pdf, { filename: "huge.pdf" });
    const reader: AiDocumentReader = async () => ({
      data: { text: "y".repeat(200_001), readable: false, warnings: [] },
      diagnostics: diagnostics(),
    });
    const outcome = await extractContent({ bytes: pdf, manifest, filename: "huge.pdf", aiRead: reader });
    assert.equal(outcome.status, "MANUAL_REVIEW");
    assert.match(outcome.warnings.join(" "), /truncated/i);
  });
});
