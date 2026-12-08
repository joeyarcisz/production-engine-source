/**
 * The AI spend ceiling only holds while EVERY model call resolves through the
 * SDK's default provider. Two ways that can quietly stop being true:
 *
 *   1. instrumentation.ts stops installing the metered provider, so nothing
 *      wraps anything and every call bills the owner unmetered;
 *   2. a call site constructs its own provider instance and passes the model
 *      object directly, bypassing the default provider entirely.
 *
 * Neither would fail a type check, a lint, or any behavioural test. Both would
 * be invisible until an invoice arrived. This file is the tripwire.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

describe("the metered provider is installed at boot", () => {
  test("instrumentation.ts registers it on the Node runtime", async () => {
    const source = readFileSync(path.join(root, "instrumentation.ts"), "utf8");
    assert.match(
      source,
      /installMeteredAiProvider/,
      "instrumentation.ts is the only thing that installs the AI spend meter",
    );

    const { installMeteredAiProvider, resetMeteredAiProviderForTests } = await import(
      "../../lib/ai/provider"
    );
    resetMeteredAiProviderForTests();
    assert.equal(globalThis.AI_SDK_DEFAULT_PROVIDER, undefined);

    const { register } = await import("../../instrumentation");
    const previous = process.env.NEXT_RUNTIME;
    try {
      process.env.NEXT_RUNTIME = "nodejs";
      await register();
      assert.ok(
        globalThis.AI_SDK_DEFAULT_PROVIDER,
        "register() must leave a default provider behind, or nothing is metered",
      );
    } finally {
      process.env.NEXT_RUNTIME = previous;
      resetMeteredAiProviderForTests();
      installMeteredAiProvider.length; // keep the import meaningful
    }
  });

  // register() is shared with error monitoring (PR #179), and that half
  // returns early when there is no SENTRY_DSN, which is CI's configuration
  // and the owner's current state. If the spend meter is ever installed below
  // those gates, the ceiling would be armed only on a monitored deployment and
  // an unmonitored one would bill the owner with no limit at all. This test
  // states that requirement instead of depending on the ambient environment.
  test("the spend meter is installed with monitoring OFF and with it ON", async () => {
    const { resetMeteredAiProviderForTests } = await import("../../lib/ai/provider");
    const { register } = await import("../../instrumentation");
    const before = {
      runtime: process.env.NEXT_RUNTIME,
      dsn: process.env.SENTRY_DSN,
      publicDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    };

    try {
      process.env.NEXT_RUNTIME = "nodejs";

      // Monitoring off: the Sentry half returns early, the meter must not.
      delete process.env.SENTRY_DSN;
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      resetMeteredAiProviderForTests();
      assert.equal(globalThis.AI_SDK_DEFAULT_PROVIDER, undefined);
      await register();
      assert.ok(
        globalThis.AI_SDK_DEFAULT_PROVIDER,
        "with no SENTRY_DSN the AI spend ceiling must still be armed",
      );

      // Monitoring on: the meter must survive the Sentry path too.
      process.env.SENTRY_DSN = "https://public@example.ingest.sentry.io/1";
      resetMeteredAiProviderForTests();
      assert.equal(globalThis.AI_SDK_DEFAULT_PROVIDER, undefined);
      await register();
      assert.ok(
        globalThis.AI_SDK_DEFAULT_PROVIDER,
        "with SENTRY_DSN set the AI spend ceiling must still be armed",
      );
    } finally {
      process.env.NEXT_RUNTIME = before.runtime;
      if (before.dsn === undefined) delete process.env.SENTRY_DSN;
      else process.env.SENTRY_DSN = before.dsn;
      if (before.publicDsn === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      else process.env.NEXT_PUBLIC_SENTRY_DSN = before.publicDsn;
      resetMeteredAiProviderForTests();
    }
  });

  test("installing twice does not double wrap", async () => {
    const { installMeteredAiProvider, resetMeteredAiProviderForTests } = await import(
      "../../lib/ai/provider"
    );
    resetMeteredAiProviderForTests();
    installMeteredAiProvider();
    const first = globalThis.AI_SDK_DEFAULT_PROVIDER;
    installMeteredAiProvider();
    assert.equal(
      globalThis.AI_SDK_DEFAULT_PROVIDER,
      first,
      "a second install would meter every call twice",
    );
    resetMeteredAiProviderForTests();
  });

  test("the provider wraps language and embedding models, not just language", async () => {
    const { buildMeteredProvider } = await import("../../lib/ai/provider");
    const baseLanguage = { modelId: "m", specificationVersion: "v3" };
    const baseEmbedding = { modelId: "e", specificationVersion: "v3" };
    const provider = buildMeteredProvider({
      specificationVersion: "v3",
      languageModel: () => baseLanguage as never,
      embeddingModel: () => baseEmbedding as never,
      imageModel: () => ({}) as never,
    } as never);

    assert.notEqual(
      provider.languageModel("m"),
      baseLanguage,
      "an unwrapped language model would spend unmetered",
    );
    assert.notEqual(
      provider.embeddingModel("e"),
      baseEmbedding,
      "an unwrapped embedding model would spend unmetered",
    );
  });

  test("model kinds the meter cannot see are refused, not passed through", async () => {
    const { buildMeteredProvider } = await import("../../lib/ai/provider");
    const called: string[] = [];
    const record = (kind: string) => () => {
      called.push(kind);
      return {} as never;
    };
    const provider = buildMeteredProvider({
      specificationVersion: "v3",
      languageModel: record("language"),
      embeddingModel: record("embedding"),
      imageModel: record("image"),
      transcriptionModel: record("transcription"),
      speechModel: record("speech"),
      rerankingModel: record("reranking"),
    } as never);

    assert.throws(() => provider.imageModel("i"), /not metered/);
    assert.throws(() => provider.transcriptionModel?.("t"), /not metered/);
    assert.throws(() => provider.speechModel?.("s"), /not metered/);
    assert.throws(() => provider.rerankingModel?.("r"), /not metered/);
    assert.deepEqual(called, [], "an unmetered model must never reach the gateway");
  });
});

describe("nothing bypasses the default provider", () => {
  const SCAN_DIRS = ["app", "lib", "components"];
  const SCAN_EXT = /\.(ts|tsx)$/;
  const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "generated"]);

  /**
   * Constructing a provider yourself hands the SDK a model OBJECT, which skips
   * globalThis.AI_SDK_DEFAULT_PROVIDER and therefore skips the meter. The one
   * sanctioned place to do it is the module that builds the metered provider.
   */
  const BYPASS = [
    /\bcreateGateway\b/,
    /\bcreateGatewayProvider\b/,
    /\bcreateAnthropic\b/,
    /\bcreateOpenAI\b/,
    /\bcustomProvider\b/,
    /\bcreateProviderRegistry\b/,
    /from ["']@ai-sdk\/gateway["']/,
    /AI_SDK_DEFAULT_PROVIDER/,
  ];

  const ALLOWED = new Set(["lib/ai/provider.ts"]);

  function* walk(dir: string): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name));
      } else if (SCAN_EXT.test(entry.name)) {
        yield path.join(dir, entry.name);
      }
    }
  }

  test("no runtime file builds its own AI provider", () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      const abs = path.join(root, dir);
      if (!existsSync(abs)) continue;
      for (const file of walk(abs)) {
        const rel = path.relative(root, file).split(path.sep).join("/");
        if (ALLOWED.has(rel)) continue;
        const source = readFileSync(file, "utf8");
        source.split("\n").forEach((line, index) => {
          for (const pattern of BYPASS) {
            if (pattern.test(line)) offenders.push(`${rel}:${index + 1}  ${pattern}`);
          }
        });
      }
    }
    assert.deepEqual(
      offenders,
      [],
      "these files bypass the AI spend meter by constructing their own provider; " +
        "pass a bare model-id string instead so the default provider resolves it",
    );
  });
});
