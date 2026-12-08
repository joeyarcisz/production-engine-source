/**
 * Magika-on-bytes seam (Phase 5, R8 + runtime-fit rule C10).
 *
 * Content type is detected FROM BYTES, BEFORE any extractor runs, and a
 * manifest (sha256, label, mime, score, route, detector) is stamped. Low-
 * confidence or unsafe content is QUARANTINEd, held for manual review, never
 * silently extracted.
 *
 * Two detectors sit behind one `ContentDetector` interface:
 *   - `signatureContentDetector` (SHIPPED): a deterministic magic-byte +
 *     text-heuristic classifier. No native deps, no cold-start, deterministic
 *     in CI. This is the running default.
 *   - A real Magika model (WASM/ONNX, pinned to standard_v3_3) is a DROP-IN
 *     behind the same interface once the doc's label-parity verification is
 *     done. The manifest's `detector` field records which one ran, so
 *     provenance stays honest either way. This mirrors the blessed
 *     SemanticChunker→deterministic-fallback pattern (04 §6.1).
 *
 * The runtime-fit note (C10): Magika is Python-native; rather than bundle
 * @tensorflow/tfjs (heavy, cold-start-hostile) into the serverless runtime or
 * shell to a Python subprocess (no Python on Vercel), we lead with the
 * deterministic detector and keep the model a swap-in. See docs 04 §6.2.
 */
import { createHash } from "node:crypto";

/** The persisted detection manifest, identical shape for either detector. */
export interface MagikaManifest {
  /** sha256 of the raw bytes, hex. */
  sha256: string;
  /** Content-type label (e.g. "pdf", "txt", "zip", "png", "binary"). */
  label: string;
  mime: string;
  /** Detection confidence, 0..1. */
  score: number;
  /** Routing decision computed from label + score. */
  route: "EXTRACT" | "QUARANTINE";
  /** Which classifier produced this (label@version). */
  detector: string;
}

export interface ContentClassification {
  label: string;
  mime: string;
  score: number;
}

/** The swap-in surface. A real Magika model implements the same method. */
export interface ContentDetector {
  readonly name: string;
  classify(
    bytes: Uint8Array,
    hint?: { filename?: string }
  ): ContentClassification | Promise<ContentClassification>;
}

/** Below this confidence, content is quarantined regardless of label. */
export const QUARANTINE_SCORE_THRESHOLD = 0.5;

/** Labels that are never estimator content, quarantined even at high score. */
const UNSAFE_LABELS: ReadonlySet<string> = new Set([
  "empty",
  "unknown",
  "binary",
  "executable",
  "elf",
  "macho",
  "pe",
]);

export const SIGNATURE_DETECTOR_VERSION = "signature-fallback@1";

function startsWith(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
  return true;
}

/** Fraction of a sample that is control/binary noise (excludes \t \n \r). */
export function binaryNoiseRatio(bytes: Uint8Array): number {
  const sample = bytes.subarray(0, 8192);
  if (sample.length === 0) return 1;
  let suspicious = 0;
  for (const b of sample) {
    if (b === 9 || b === 10 || b === 13) continue; // tab/newline/return
    if (b === 0 || b < 9 || (b >= 14 && b <= 31) || b === 127) suspicious++;
  }
  return suspicious / sample.length;
}

function sniffTextLabel(bytes: Uint8Array): ContentClassification {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 4096))
    .trimStart();
  if (head.startsWith("{") || head.startsWith("[")) {
    return { label: "json", mime: "application/json", score: 0.85 };
  }
  if (head.startsWith("<?xml")) return { label: "xml", mime: "text/xml", score: 0.9 };
  if (/^<(?:!doctype html|html)\b/i.test(head)) {
    return { label: "html", mime: "text/html", score: 0.85 };
  }
  if (/^#{1,6}\s|\n#{1,6}\s|^[-*]\s/.test(head)) {
    return { label: "markdown", mime: "text/markdown", score: 0.75 };
  }
  const firstLine = head.split("\n", 1)[0] ?? "";
  if (firstLine.includes(",") && head.includes("\n")) {
    return { label: "csv", mime: "text/csv", score: 0.7 };
  }
  return { label: "txt", mime: "text/plain", score: 0.8 };
}

/** The shipped deterministic detector. Pure; no I/O, no native deps. */
export const signatureContentDetector: ContentDetector = {
  name: SIGNATURE_DETECTOR_VERSION,
  classify(bytes) {
    if (bytes.length === 0) return { label: "empty", mime: "application/x-empty", score: 1 };

    // Documents / images by magic bytes.
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) {
      return { label: "pdf", mime: "application/pdf", score: 0.99 };
    }
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
      // ZIP container: Office XML (docx/pptx/xlsx) is a zip; the extractor
      // resolves the exact kind by extension. Honest label: "zip".
      return { label: "zip", mime: "application/zip", score: 0.9 };
    }
    if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) {
      return { label: "png", mime: "image/png", score: 0.99 };
    }
    if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
      return { label: "jpeg", mime: "image/jpeg", score: 0.99 };
    }
    if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
      return { label: "gif", mime: "image/gif", score: 0.99 };
    }

    // Executable / unsafe, never estimator content.
    if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return { label: "elf", mime: "application/x-elf", score: 0.99 };
    if (startsWith(bytes, [0x4d, 0x5a])) return { label: "pe", mime: "application/x-dosexec", score: 0.95 };
    if (
      startsWith(bytes, [0xfe, 0xed, 0xfa, 0xce]) ||
      startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) ||
      startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe])
    ) {
      return { label: "macho", mime: "application/x-mach-binary", score: 0.95 };
    }

    // Text vs binary by control-noise ratio.
    if (binaryNoiseRatio(bytes) > 0.1) {
      return { label: "binary", mime: "application/octet-stream", score: 0.2 };
    }
    return sniffTextLabel(bytes);
  },
};

/** Compute the route from a classification (unsafe label OR low score → hold). */
export function routeFor(c: ContentClassification): "EXTRACT" | "QUARANTINE" {
  if (UNSAFE_LABELS.has(c.label)) return "QUARANTINE";
  if (c.score < QUARANTINE_SCORE_THRESHOLD) return "QUARANTINE";
  return "EXTRACT";
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Detect content type FROM BYTES and produce the manifest. This is the single
 * function the intake pipeline calls before any extractor touches the bytes.
 */
export async function detectContentType(
  bytes: Uint8Array,
  opts: { filename?: string; detector?: ContentDetector } = {}
): Promise<MagikaManifest> {
  const detector = opts.detector ?? signatureContentDetector;
  const classification = await detector.classify(bytes, { filename: opts.filename });
  return {
    sha256: sha256Hex(bytes),
    label: classification.label,
    mime: classification.mime,
    score: classification.score,
    route: routeFor(classification),
    detector: detector.name,
  };
}
