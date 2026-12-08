/**
 * Tenant-scoped intake blob storage (Phase 5, R8). Proves the key builder
 * always tenant-prefixes (so one tenant's blobs can't be addressed under
 * another's prefix), rejects a bad sha, and that the in-memory store round-trips
 * and deletes.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  createIntakeBlobStore,
  intakeBlobKey,
  InMemoryIntakeBlobStore,
  IntakeBlobStoreUnavailableError,
  putIntakeBlobAndPersist,
  VercelIntakeBlobStore,
  type VercelIntakeBlobApi,
} from "../../lib/intake/blob-store";

const SHA = "a".repeat(64);

describe("intake blob store", () => {
  test("keys are always tenant-prefixed and retain the content hash", () => {
    const key = intakeBlobKey("tenant_abc", SHA, "Client Brief.pdf");
    assert.ok(key.startsWith("tenants/tenant_abc/intake/"), key);
    assert.ok(key.includes(SHA));
  });

  test("each staged upload receives a distinct object key", () => {
    assert.notEqual(
      intakeBlobKey("tenant_abc", SHA, "Client Brief.pdf"),
      intakeBlobKey("tenant_abc", SHA, "Client Brief.pdf"),
    );
  });

  test("filename path traversal cannot escape the prefix", () => {
    const key = intakeBlobKey("t1", SHA, "../../etc/passwd");
    assert.ok(key.startsWith("tenants/t1/intake/"), key);
    assert.ok(!key.includes(".."), key);
  });

  test("a different tenant yields a different prefix for identical bytes", () => {
    assert.notEqual(intakeBlobKey("t1", SHA, "x"), intakeBlobKey("t2", SHA, "x"));
    assert.ok(intakeBlobKey("t2", SHA, "x").startsWith("tenants/t2/"));
  });

  test("empty tenantId and non-hex sha are rejected", () => {
    assert.throws(() => intakeBlobKey("", SHA));
    assert.throws(() => intakeBlobKey("t1", "not-a-sha"));
  });

  test("a separator or dot-segment tenantId cannot escape the prefix", () => {
    assert.throws(() => intakeBlobKey("../victim", SHA));
    assert.throws(() => intakeBlobKey("t1/evil", SHA));
    assert.throws(() => intakeBlobKey("t1 space", SHA));
    assert.throws(() => intakeBlobKey("t1‥x", SHA));
  });

  test("in-memory store round-trips and deletes", async () => {
    const store = new InMemoryIntakeBlobStore();
    const key = intakeBlobKey("t1", SHA, "b.txt");
    const bytes = new TextEncoder().encode("payload");
    await store.put(key, bytes);
    const got = await store.get(key);
    assert.deepEqual(got ? [...got] : null, [...bytes]);
    await store.del(key);
    assert.equal(await store.get(key), null);
  });

  test("stored bytes are copied (caller mutation cannot corrupt the store)", async () => {
    const store = new InMemoryIntakeBlobStore();
    const key = intakeBlobKey("t1", SHA);
    const bytes = new Uint8Array([1, 2, 3]);
    await store.put(key, bytes);
    bytes[0] = 99;
    const got = await store.get(key);
    assert.equal(got?.[0], 1);
  });

  test("production fails closed without durable blob configuration", () => {
    assert.throws(
      () =>
        createIntakeBlobStore({
          nodeEnv: "production",
          blobToken: undefined,
          nodeTestContext: undefined,
        }),
      IntakeBlobStoreUnavailableError,
    );
    assert.throws(
      () =>
        createIntakeBlobStore({
          nodeEnv: "production",
          blobToken: undefined,
          nodeTestContext: "child-v8",
        }),
      IntakeBlobStoreUnavailableError,
    );
  });

  test("in-memory storage requires an explicit local or test runtime", () => {
    assert.equal(
      createIntakeBlobStore({
        nodeEnv: "development",
        blobToken: undefined,
        nodeTestContext: undefined,
      }).kind,
      "in-memory",
    );
    assert.equal(
      createIntakeBlobStore({
        nodeEnv: "test",
        blobToken: undefined,
        nodeTestContext: undefined,
      }).kind,
      "in-memory",
    );
    assert.throws(
      () =>
        createIntakeBlobStore({
          nodeEnv: undefined,
          blobToken: undefined,
          nodeTestContext: undefined,
        }),
      IntakeBlobStoreUnavailableError,
    );
  });

  test("configured production storage writes and reads as private", async () => {
    const calls: Array<{ operation: string; access?: string; key: string }> = [];
    const stored = new Map<string, Uint8Array>();
    const api: VercelIntakeBlobApi = {
      async put(key, bytes, options) {
        calls.push({ operation: "put", access: options.access, key });
        stored.set(key, bytes.slice());
        return { url: `https://blob.invalid/${key}` };
      },
      async get(key, options) {
        calls.push({ operation: "get", access: options.access, key });
        const bytes = stored.get(key);
        if (!bytes) return null;
        return {
          statusCode: 200,
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes);
              controller.close();
            },
          }),
        };
      },
      async del(key) {
        calls.push({ operation: "del", key });
        stored.delete(key);
      },
    };
    const store = new VercelIntakeBlobStore(api);
    const key = intakeBlobKey("tenant_private", SHA, "brief.pdf");
    const bytes = new Uint8Array([4, 5, 6]);

    const ref = await store.put(key, bytes, { contentType: "application/pdf" });
    assert.deepEqual(ref, { key });
    assert.deepEqual(await store.get(key), bytes);
    await store.del(key);
    assert.equal(await store.get(key), null);
    assert.deepEqual(
      calls.map(({ operation, access }) => ({ operation, access })),
      [
        { operation: "put", access: "private" },
        { operation: "get", access: "private" },
        { operation: "del", access: undefined },
        { operation: "get", access: "private" },
      ],
    );
  });

  test("a failed database persistence deletes the just-written blob", async () => {
    const store = new InMemoryIntakeBlobStore();
    const key = intakeBlobKey("tenant_cleanup", SHA, "brief.txt");

    await assert.rejects(
      putIntakeBlobAndPersist({
        store,
        key,
        bytes: new TextEncoder().encode("confidential"),
        persist: async () => {
          throw new Error("database write failed");
        },
      }),
      /database write failed/,
    );
    assert.equal(await store.get(key), null);
  });
});
