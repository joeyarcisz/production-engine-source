import {
  InMemoryIntakeBlobStore,
  IntakeBlobStoreUnavailableError,
  VercelIntakeBlobStore,
  type IntakeBlobStore,
} from "@/lib/intake/blob-store";

export interface TreatmentBlobRuntime {
  nodeEnv: string | undefined;
  storeId: string | undefined;
  nodeTestContext: string | undefined;
}

export interface TreatmentBlobApi {
  put(key: string, bytes: Uint8Array, options: {
    storeId: string; access: "private"; addRandomSuffix: false; contentType?: string;
  }): Promise<{ url: string }>;
  get(key: string, options: { storeId: string; access: "private" }): Promise<{
    statusCode: number; stream: ReadableStream<Uint8Array> | null;
  } | null>;
  del(key: string, options: { storeId: string }): Promise<void>;
}

async function freshTreatmentOidcToken(): Promise<string> {
  try {
    const { getVercelOidcToken } = await import("@vercel/oidc");
    const token = (await getVercelOidcToken()).trim();
    if (token) return token;
  } catch {
    // Do not let Blob's automatic auth resolution fall back to another store.
  }
  throw new IntakeBlobStoreUnavailableError();
}

const defaultBlobApi: TreatmentBlobApi = {
  async put(key, bytes, options) {
    const { put } = await import("@vercel/blob");
    return put(key, Buffer.from(bytes), { ...options, oidcToken: await freshTreatmentOidcToken() });
  },
  async get(key, options) {
    const { get } = await import("@vercel/blob");
    return get(key, { ...options, oidcToken: await freshTreatmentOidcToken() });
  },
  async del(key, options) {
    const { del } = await import("@vercel/blob");
    await del(key, { ...options, oidcToken: await freshTreatmentOidcToken() });
  },
};

/** Treatment images have their own private store, separate from public uploads. */
export function createTreatmentBlobStore(
  runtime: TreatmentBlobRuntime,
  api: TreatmentBlobApi = defaultBlobApi,
): IntakeBlobStore {
  if (runtime.nodeEnv !== "production") {
    if (runtime.nodeEnv === "development" || runtime.nodeEnv === "test" || runtime.nodeTestContext) {
      return new InMemoryIntakeBlobStore();
    }
    throw new IntakeBlobStoreUnavailableError();
  }
  const storeId = runtime.storeId?.trim();
  // Functions receive OIDC in request context, not necessarily the environment.
  // Every default operation resolves it afresh before entering the Blob SDK.
  if (!storeId) throw new IntakeBlobStoreUnavailableError();
  return new VercelIntakeBlobStore({
    put: (key, bytes, options) => api.put(key, bytes, { ...options, storeId }),
    get: (key, options) => api.get(key, { ...options, storeId }),
    del: (key) => api.del(key, { storeId }),
  });
}

const cache = globalThis as unknown as {
  __peTreatmentBlobStore?: { runtimeKey: string; store: IntakeBlobStore };
};

export function getTreatmentBlobStore(): IntakeBlobStore {
  const runtime: TreatmentBlobRuntime = {
    nodeEnv: process.env.NODE_ENV,
    nodeTestContext: process.env.NODE_TEST_CONTEXT,
    storeId: process.env.TREATMENT_BLOB_STORE_ID,
  };
  const runtimeKey = JSON.stringify([
    runtime.nodeEnv, Boolean(runtime.nodeTestContext), runtime.storeId,
  ]);
  if (cache.__peTreatmentBlobStore?.runtimeKey !== runtimeKey) {
    cache.__peTreatmentBlobStore = { runtimeKey, store: createTreatmentBlobStore(runtime) };
  }
  return cache.__peTreatmentBlobStore.store;
}
