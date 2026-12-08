import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { IntakeBlobStore } from "@/lib/intake/blob-store";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { reserveStoredBytes } from "@/lib/billing/usage-caps";
import { TreatmentAgentError, type TreatmentImage } from "@/lib/treatment-agent-contract";

export const TREATMENT_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const segment = /^[A-Za-z0-9_-]+$/;
const filename = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp)$/;

export function treatmentAssetKey(tenantId: string, projectId: string, extension: string): string {
  if (!segment.test(tenantId) || !segment.test(projectId) || !["png", "jpg", "webp"].includes(extension)) throw new TreatmentAgentError("Invalid treatment image location.");
  return `tenants/${tenantId}/treatment/${projectId}/${randomUUID()}.${extension}`;
}

export function isTreatmentAssetKey(key: string, tenantId: string, projectId: string): boolean {
  if (!segment.test(tenantId) || !segment.test(projectId)) return false;
  const prefix = `tenants/${tenantId}/treatment/${projectId}/`;
  return key.startsWith(prefix) && filename.test(key.slice(prefix.length));
}

export function treatmentAssetUrl(projectId: string, key: string): string {
  return `/api/production/projects/${encodeURIComponent(projectId)}/treatment/assets?key=${encodeURIComponent(key)}`;
}

/** Absolute URLs are accepted only against an explicitly supplied app origin. */
export function treatmentAssetKeyFromUrl(value: string | null, tenantId: string, projectId: string, origin?: string): string | null {
  if (!value) return null;
  try {
    const base = origin ?? "https://treatment.internal.invalid";
    if (!value.startsWith("/") && !origin) return null;
    const url = new URL(value, base);
    if (url.origin !== new URL(base).origin || url.hash || url.username || url.password) return null;
    if (url.pathname !== `/api/production/projects/${encodeURIComponent(projectId)}/treatment/assets`) return null;
    if ([...url.searchParams.keys()].some((key) => key !== "key") || url.searchParams.getAll("key").length !== 1) return null;
    const key = url.searchParams.get("key") ?? "";
    return isTreatmentAssetKey(key, tenantId, projectId) ? key : null;
  } catch { return null; }
}

/** Preserve legacy web images while requiring exact ownership for private images. */
export function normalizeTreatmentBackgroundUrl(value: string, tenantId: string, projectId: string, origin: string): string {
  const key = treatmentAssetKeyFromUrl(value, tenantId, projectId, origin);
  if (key) return treatmentAssetUrl(projectId, key);
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.pathname.includes("/api/production/projects/")) throw new Error("Invalid image location");
    return url.toString();
  } catch { throw new TreatmentAgentError("Use an image uploaded to this project or a valid web image URL."); }
}

export async function validateTreatmentImageBytes(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > TREATMENT_IMAGE_MAX_BYTES) throw new TreatmentAgentError("Use a JPEG, PNG, or WebP image no larger than 3 MB.");
  try {
    const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: "error" });
    const metadata = await image.metadata();
    if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format) || !metadata.width || !metadata.height || metadata.width > 8192 || metadata.height > 8192 || (metadata.pages ?? 1) !== 1) throw new Error("Unsupported image");
    await image.stats(); // Decode the pixels, not only a potentially forged header.
    return { contentType: `image/${metadata.format}`, extension: metadata.format === "jpeg" ? "jpg" : metadata.format, width: metadata.width, height: metadata.height };
  } catch { throw new TreatmentAgentError("This image could not be read. Use a single JPEG, PNG, or WebP image up to 8192 pixels per side."); }
}

export async function storeTreatmentImage(input: { tenantId: string; projectId: string; name: string; bytes: Uint8Array; store?: IntakeBlobStore }): Promise<TreatmentImage> {
  const details = await validateTreatmentImageBytes(input.bytes);
  const key = treatmentAssetKey(input.tenantId, input.projectId, details.extension);
  await reserveStoredBytes(input.tenantId, input.bytes.length);
  await (input.store ?? getTreatmentBlobStore()).put(key, new Uint8Array(input.bytes), { contentType: details.contentType });
  return { id: key.slice(key.lastIndexOf("/") + 1).split(".")[0], name: input.name.slice(0, 240) || "Reference image", key };
}

export function isPublicTreatmentAssetAllowed(treatment: {
  tenantId: string; projectId: string; status: string; viewToken: string | null;
  viewTokenExpiresAt: Date | null; slides: { enabled: boolean; backgroundImageUrl: string | null }[];
}, key: string): boolean {
  return Boolean(treatment.viewToken) && treatment.status !== "SUPERSEDED"
    && (!treatment.viewTokenExpiresAt || treatment.viewTokenExpiresAt.getTime() > Date.now())
    && isTreatmentAssetKey(key, treatment.tenantId, treatment.projectId)
    && treatment.slides.some((slide) => slide.enabled && treatmentAssetKeyFromUrl(slide.backgroundImageUrl, treatment.tenantId, treatment.projectId) === key);
}

/** Bound streams before JSON or multipart parsing, including chunked requests. */
export async function readTreatmentBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new TreatmentAgentError("The upload is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxBytes) { await reader.cancel(); throw new TreatmentAgentError("The upload is too large.", 413); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
