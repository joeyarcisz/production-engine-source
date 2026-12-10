/**
 * Fetch a user-supplied public URL from the server without opening an SSRF
 * hole. Every server-side fetch of a URL a user typed goes through here: brand
 * import (lib/website-brand-import.ts), calendar feeds (lib/ics-parser.ts) and
 * the board link preview.
 *
 * Three rules, each closing a way past the old per-file checks:
 * - A literal host is judged by lib/webhook-url.ts, which reads every IPv6
 *   spelling, so `[::ffff:a9fe:a9fe]` (169.254.169.254 written in hex) and
 *   `[::1]` are refused like `127.0.0.1`.
 * - A name is resolved once, by the socket's own lookup, and refused if any
 *   address it returns is private (publicOnlyLookup in
 *   lib/webhook-transport.ts). The address checked is the address connected
 *   to, so a name that answers public and then private (DNS rebinding) has no
 *   second resolution to win.
 * - Redirects are followed by hand, at most four, and every hop is checked
 *   again from the top.
 *
 * The body is capped so a hostile host cannot exhaust memory. The request asks
 * for an uncompressed body, because node:http does not decompress the way
 * fetch did.
 */
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { PRIVATE_ADDRESS_CODE, publicOnlyLookup } from "@/lib/webhook-transport";
import { isPrivateHost } from "@/lib/webhook-url";

export type UnsafeUrlCode =
  | "invalid_url"
  | "bad_protocol"
  | "credentials"
  | "private_host"
  | "not_found"
  | "too_many_redirects"
  | "too_large"
  | "http_status"
  | "network";

export class UnsafeUrlError extends Error {
  readonly code: UnsafeUrlCode;
  /** The HTTP status, for code "http_status". */
  readonly status?: number;
  readonly statusText?: string;
  constructor(message: string, code: UnsafeUrlCode = "network", status?: number, statusText?: string) {
    super(message);
    this.name = "UnsafeUrlError";
    this.code = code;
    this.status = status;
    this.statusText = statusText;
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 4;

/** What one pinned GET hands back. */
export type PinnedResponse = {
  status: number;
  statusText: string;
  location: string | null;
  contentType: string;
  body: Buffer;
  truncated: boolean;
};

type GetOptions = {
  headers: Record<string, string>;
  maxBytes: number;
  timeoutMs: number;
  /** Keep the first maxBytes and stop, instead of failing on a larger body. */
  truncate: boolean;
  /** Stop reading once the body contains this text (link preview: "</head>"). */
  stopAt?: string;
};

/** One GET over node:http(s), its connection pinned by `lookup`. */
function getPinned(url: URL, options: GetOptions): Promise<PinnedResponse> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const request = client.request(url, {
      method: "GET",
      headers: { ...options.headers, "Accept-Encoding": "identity" },
      lookup: publicFetchTransport.lookup,
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      request.destroy(new UnsafeUrlError("The website did not answer in time.", "network"));
    }, options.timeoutMs);
    request.on("error", (error: NodeJS.ErrnoException) => finish(() => reject(error)));
    request.on("response", (response) => {
      const status = response.statusCode ?? 0;
      const base = {
        status,
        statusText: response.statusMessage ?? "",
        location: typeof response.headers.location === "string" ? response.headers.location : null,
        contentType: String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(),
      };
      if (REDIRECT_STATUSES.has(status) || status < 200 || status >= 300) {
        response.resume();
        finish(() => resolve({ ...base, body: Buffer.alloc(0), truncated: false }));
        request.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const done = (truncated: boolean) => {
        finish(() => resolve({ ...base, body: Buffer.concat(chunks), truncated }));
        request.destroy();
      };
      response.on("data", (chunk: Buffer) => {
        if (settled) return;
        if (total + chunk.byteLength > options.maxBytes) {
          if (!options.truncate) {
            finish(() => reject(new UnsafeUrlError("The file is too large.", "too_large")));
            request.destroy();
            return;
          }
          chunks.push(chunk.subarray(0, options.maxBytes - total));
          total = options.maxBytes;
          done(true);
          return;
        }
        chunks.push(chunk);
        total += chunk.byteLength;
        if (options.stopAt && Buffer.concat(chunks).includes(options.stopAt)) done(true);
      });
      response.on("end", () => done(false));
      response.on("error", (error) => finish(() => reject(error)));
    });
    request.end();
  });
}

/**
 * The network edge, as a property so a suite can stand in for it without the
 * pinning being bypassed anywhere else (the shape lib/webhook-transport.ts uses).
 */
export const publicFetchTransport: { get: typeof getPinned; lookup: LookupFunction } = {
  get: getPinned,
  lookup: publicOnlyLookup() as unknown as LookupFunction,
};

/** Parse and check one hop. Names are checked again at connect time. */
function assertPublicUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That address is not a valid URL.", "invalid_url");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeUrlError("The address must start with http or https.", "bad_protocol");
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("The address cannot include a username or password.", "credentials");
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new UnsafeUrlError("That host is not allowed.", "private_host");
  }
  return parsed;
}

/** Turn a socket or lookup failure into the error callers already show. */
function connectionError(error: unknown): UnsafeUrlError {
  if (error instanceof UnsafeUrlError) return error;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === PRIVATE_ADDRESS_CODE) return new UnsafeUrlError("That host is not allowed.", "private_host");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA") {
    return new UnsafeUrlError("That website could not be found.", "not_found");
  }
  return new UnsafeUrlError("The website could not be reached.", "network");
}

export type SafeFetchResult = {
  finalUrl: string;
  contentType: string;
  body: Buffer;
  /** True when the body stopped at maxBytes or at `stopAt`. */
  truncated: boolean;
};

export async function safePublicFetch(
  url: string,
  options: {
    accept: string;
    maxBytes: number;
    timeoutMs?: number;
    userAgent?: string;
    /** Keep the first maxBytes of a larger body instead of failing. */
    truncate?: boolean;
    stopAt?: string;
  },
): Promise<SafeFetchResult> {
  let current = url;
  for (let redirects = 0; ; redirects += 1) {
    const parsed = assertPublicUrl(current);
    let res: PinnedResponse;
    try {
      res = await publicFetchTransport.get(parsed, {
        headers: {
          Accept: options.accept,
          "User-Agent": options.userAgent ?? "ProductionEngine-BrandImport/1.0",
        },
        maxBytes: options.maxBytes,
        timeoutMs: options.timeoutMs ?? 8_000,
        truncate: options.truncate ?? false,
        stopAt: options.stopAt,
      });
    } catch (error) {
      throw connectionError(error);
    }
    if (REDIRECT_STATUSES.has(res.status)) {
      if (!res.location || redirects >= MAX_REDIRECTS) {
        throw new UnsafeUrlError("The website redirected too many times.", "too_many_redirects");
      }
      current = new URL(res.location, parsed).toString();
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new UnsafeUrlError(`The website answered with ${res.status}.`, "http_status", res.status, res.statusText);
    }
    return {
      finalUrl: parsed.toString(),
      contentType: res.contentType,
      body: res.body,
      truncated: res.truncated,
    };
  }
}
