/**
 * Record and replay the AI gateway's HTTP traffic, so the benchmark can
 * re-run everything downstream of the model (budget guard, integrity
 * finalization, scoring) for $0.
 *
 * record: every gateway call still goes to the network (and costs money);
 *   each 2xx response is saved under a hash of method + URL + body.
 * replay: a gateway call is answered from the saved file or refused. It
 *   never reaches the network, so a replay run cannot spend anything. A
 *   refusal means the request changed (prompt, model or pre-model code), and
 *   only a paid run can answer it.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type ReplayMode = "record" | "replay";

export class ReplayMissError extends Error {
  constructor(readonly key: string, readonly url: string) {
    super(
      `replay miss: no recorded response for ${url} (key ${key.slice(0, 12)}). ` +
        "The request changed since recording; replay never calls the network.",
    );
    this.name = "ReplayMissError";
  }
}

type Recorded = { status: number; headers: Record<string, string>; body: string };

const GATEWAY_HOST = "ai-gateway.vercel.sh";

function isGateway(url: string): boolean {
  try {
    return new URL(url).host === GATEWAY_HOST;
  } catch {
    return false;
  }
}

export function requestKey(method: string, url: string, body: string): string {
  return createHash("sha256").update(`${method}\n${url}\n${body}`).digest("hex");
}

function bodyText(body: RequestInit["body"]): string {
  if (body == null) return "";
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString("utf8");
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf8");
  throw new Error("replay-fetch: unsupported request body type for a gateway call");
}

/**
 * Patch globalThis.fetch. Non-gateway traffic passes through untouched.
 * Returns a restore function and live hit/miss/recorded counters.
 */
export function installReplayFetch(opts: {
  mode: ReplayMode;
  dir: string;
  fetchImpl?: typeof fetch;
}) {
  const realFetch = opts.fetchImpl ?? globalThis.fetch;
  const previous = globalThis.fetch;
  mkdirSync(opts.dir, { recursive: true });
  const stats = { hits: 0, misses: 0, recorded: 0, passthrough: 0 };
  const fileFor = (key: string) => path.join(opts.dir, `${key}.json`);

  const patched: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isGateway(url)) {
      stats.passthrough += 1;
      return realFetch(input, init);
    }
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const body =
      init?.body != null
        ? bodyText(init.body)
        : input instanceof Request
          ? await input.clone().text()
          : "";
    const key = requestKey(method, url, body);
    const file = fileFor(key);

    if (opts.mode === "replay") {
      if (!existsSync(file)) {
        stats.misses += 1;
        throw new ReplayMissError(key, url);
      }
      stats.hits += 1;
      const saved = JSON.parse(readFileSync(file, "utf8")) as Recorded;
      return new Response(saved.body, { status: saved.status, headers: saved.headers });
    }

    const response = await realFetch(input, init);
    if (response.ok) {
      const text = await response.clone().text();
      const headers: Record<string, string> = {};
      response.headers.forEach((value, name) => {
        // Hop-by-hop and encoding headers would describe a body we no
        // longer send compressed or chunked.
        if (!/^(content-encoding|content-length|transfer-encoding|connection)$/i.test(name)) {
          headers[name] = value;
        }
      });
      writeFileSync(file, JSON.stringify({ status: response.status, headers, body: text }));
      stats.recorded += 1;
    }
    return response;
  };

  globalThis.fetch = patched;
  return {
    stats,
    restore: () => {
      globalThis.fetch = previous;
    },
  };
}
