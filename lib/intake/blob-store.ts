/**
 * Tenant-scoped intake blob storage (Phase 5, R8).
 *
 * Raw uploaded bytes live under a tenant-prefixed key so one tenant's blobs can
 * never be addressed with another tenant's prefix. `intakeBlobKey` is the ONE
 * key builder: every stored object goes through it, and its output always
 * begins `tenants/<tenantId>/intake/`.
 *
 * Production must use a durable private backend. In-memory storage is limited
 * to an explicit development/test runtime and is never a production fallback.
 */

import crypto from "node:crypto";

export interface IntakeBlobRef {
  key: string;
}

export interface IntakeBlobStore {
  readonly kind: string;
  put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<IntakeBlobRef>;
  get(key: string): Promise<Uint8Array | null>;
  del(key: string): Promise<void>;
}

export class IntakeBlobStoreUnavailableError extends Error {
  readonly httpStatus = 503;

  constructor() {
    super("Confidential intake storage is not configured");
    this.name = "IntakeBlobStoreUnavailableError";
  }
}

/** Strip path separators / traversal so a filename can't escape the prefix. */
function safeSegment(name: string): string {
  const cleaned = name.replace(/[^\w.\- ]+/g, "_").replace(/\.{2,}/g, "_").trim();
  return cleaned.slice(0, 120) || "content";
}

/**
 * The single intake blob-key builder. Output is ALWAYS
 * `tenants/<tenantId>/intake/<sha256>/<uploadId>-<safeName>`. The content hash
 * remains available for integrity/dedup decisions in the database, while the
 * unique upload id makes compensating deletion safe when persistence fails.
 */
export function intakeBlobKey(tenantId: string, sha256: string, filename?: string): string {
  // tenantId is a server-minted cuid, but validate anyway: a separator or
  // dot-segment here would logically escape the tenant prefix.
  if (!/^[A-Za-z0-9_-]+$/.test(tenantId)) {
    throw new Error("intakeBlobKey requires a plain [A-Za-z0-9_-] tenantId");
  }
  if (!/^[0-9a-f]{64}$/i.test(sha256)) throw new Error("intakeBlobKey requires a hex sha256");
  const uploadId = crypto.randomUUID();
  return `tenants/${tenantId}/intake/${sha256}/${uploadId}-${safeSegment(filename ?? "content")}`;
}

/** In-memory store, explicit development/test execution only. */
export class InMemoryIntakeBlobStore implements IntakeBlobStore {
  readonly kind = "in-memory";
  private readonly objects = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<IntakeBlobRef> {
    this.objects.set(key, bytes.slice());
    return { key };
  }
  async get(key: string): Promise<Uint8Array | null> {
    const found = this.objects.get(key);
    return found ? found.slice() : null;
  }
  async del(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

export interface VercelIntakeBlobApi {
  put(
    key: string,
    bytes: Uint8Array,
    options: {
      access: "private";
      addRandomSuffix: false;
      contentType?: string;
    },
  ): Promise<{ url: string }>;
  get(
    key: string,
    options: { access: "private" },
  ): Promise<{
    statusCode: number;
    stream: ReadableStream<Uint8Array> | null;
  } | null>;
  del(key: string): Promise<void>;
}

const defaultVercelBlobApi: VercelIntakeBlobApi = {
  async put(key, bytes, options) {
    const { put } = await import("@vercel/blob");
    return put(key, Buffer.from(bytes), options);
  },
  async get(key, options) {
    const { get } = await import("@vercel/blob");
    const result = await get(key, options);
    if (!result) return null;
    return { statusCode: result.statusCode, stream: result.stream };
  },
  async del(key) {
    const { del } = await import("@vercel/blob");
    await del(key);
  },
};

/** Durable private Vercel Blob implementation for confidential intake. */
export class VercelIntakeBlobStore implements IntakeBlobStore {
  readonly kind = "vercel-blob";

  constructor(private readonly api: VercelIntakeBlobApi = defaultVercelBlobApi) {}

  async put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<IntakeBlobRef> {
    await this.api.put(key, bytes, {
      access: "private",
      addRandomSuffix: false,
      contentType: opts?.contentType,
    });
    // Persist only the tenant-addressed key. A private provider URL is not an
    // application capability and must never become tenant-facing state.
    return { key };
  }

  async get(key: string): Promise<Uint8Array | null> {
    const result = await this.api.get(key, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return new Uint8Array(await new Response(result.stream).arrayBuffer());
  }

  async del(key: string): Promise<void> {
    await this.api.del(key);
  }
}

export async function putIntakeBlobAndPersist<T>(args: {
  store: IntakeBlobStore;
  key: string;
  bytes: Uint8Array;
  contentType?: string;
  persist: () => Promise<T>;
}): Promise<T> {
  await args.store.put(args.key, args.bytes, { contentType: args.contentType });
  try {
    return await args.persist();
  } catch (persistenceError) {
    try {
      await args.store.del(args.key);
    } catch (cleanupError) {
      const message =
        persistenceError instanceof Error
          ? persistenceError.message
          : "unknown persistence error";
      throw new AggregateError(
        [persistenceError, cleanupError],
        `Intake persistence failed and orphan cleanup failed: ${message}`,
      );
    }
    throw persistenceError;
  }
}

export interface IntakeBlobRuntime {
  nodeEnv: string | undefined;
  blobToken: string | undefined;
  nodeTestContext: string | undefined;
}

export function createIntakeBlobStore(runtime: IntakeBlobRuntime): IntakeBlobStore {
  if (runtime.blobToken) return new VercelIntakeBlobStore();
  if (runtime.nodeEnv === "production") {
    throw new IntakeBlobStoreUnavailableError();
  }
  if (
    runtime.nodeEnv === "development" ||
    runtime.nodeEnv === "test" ||
    Boolean(runtime.nodeTestContext)
  ) {
    return new InMemoryIntakeBlobStore();
  }
  throw new IntakeBlobStoreUnavailableError();
}

type GlobalBlobCache = {
  __peIntakeBlobStore?: IntakeBlobStore;
  __peIntakeBlobStoreRuntime?: string;
};
const globalBlobCache = globalThis as unknown as GlobalBlobCache;

/**
 * The process-wide intake blob store. Production fails closed without the
 * durable provider; development/tests must be explicit.
 */
export function getIntakeBlobStore(): IntakeBlobStore {
  const runtime: IntakeBlobRuntime = {
    nodeEnv: process.env.NODE_ENV,
    blobToken: process.env.BLOB_READ_WRITE_TOKEN,
    nodeTestContext: process.env.NODE_TEST_CONTEXT,
  };
  const runtimeKey = runtime.blobToken
    ? "durable"
    : `memory:${runtime.nodeEnv ?? "unset"}:${runtime.nodeTestContext ?? "none"}`;
  if (
    !globalBlobCache.__peIntakeBlobStore ||
    globalBlobCache.__peIntakeBlobStoreRuntime !== runtimeKey
  ) {
    globalBlobCache.__peIntakeBlobStore = createIntakeBlobStore(runtime);
    globalBlobCache.__peIntakeBlobStoreRuntime = runtimeKey;
  }
  return globalBlobCache.__peIntakeBlobStore;
}
