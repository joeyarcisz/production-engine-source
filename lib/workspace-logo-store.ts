/**
 * Where an imported workspace logo lives. Production has no public Blob store
 * and no BLOB_READ_WRITE_TOKEN (see app/api/w9/[token]/upload/route.ts), so a
 * bare `put(..., { access: "public" })` fails with "No blob credentials".
 * Logos go into the project's private store (the treatment store, reached by
 * storeId and OIDC) and are served by GET /api/brand-logo/[tenantId]/[file].
 *
 * A logo is public by nature: it prints on client documents and portal pages.
 * The key carries a random id, so the route cannot be used to enumerate.
 */
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";
import { reserveStoredBytes } from "@/lib/billing/usage-caps";

export const LOGO_FILE_PATTERN = /^logo-[a-f0-9]{24}\.png$/;
const TENANT_PATTERN = /^[a-z0-9]{8,40}$/i;

export function workspaceLogoKey(tenantId: string, file: string): string | null {
  if (!TENANT_PATTERN.test(tenantId) || !LOGO_FILE_PATTERN.test(file)) return null;
  return `tenants/${tenantId}/brand/${file}`;
}

export async function storeWorkspaceLogo(
  png: Buffer,
  context: { tenantId: string; origin: string },
): Promise<string> {
  const file = `logo-${randomBytes(12).toString("hex")}.png`;
  const key = workspaceLogoKey(context.tenantId, file);
  if (!key) throw new Error("Workspace logo key is invalid.");
  await reserveStoredBytes(context.tenantId, png.length);
  await getTreatmentBlobStore().put(key, png, { contentType: "image/png" });
  return new URL(`/api/brand-logo/${context.tenantId}/${file}`, context.origin).toString();
}

export async function readWorkspaceLogo(
  tenantId: string,
  file: string,
): Promise<Uint8Array | null> {
  const key = workspaceLogoKey(tenantId, file);
  if (!key) return null;
  return getTreatmentBlobStore().get(key);
}

/**
 * A manually uploaded raster logo, normalized the way the website import
 * normalizes one: PNG, at most 512px on the long edge, borders trimmed.
 * Returns null for anything sharp cannot read as a PNG, JPEG or WebP.
 */
export async function normalizeWorkspaceLogo(input: Buffer): Promise<Buffer | null> {
  try {
    const image = sharp(input, { animated: false });
    const meta = await image.metadata();
    if (!meta.format || !["png", "jpeg", "webp"].includes(meta.format)) return null;
    return await image
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .trim({ threshold: 10 })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}
