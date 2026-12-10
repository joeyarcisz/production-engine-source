/**
 * Server-side fetches of user-supplied URLs (lib/safe-public-fetch.ts): brand
 * import, calendar feeds and the board link preview. The source review found
 * three ways past the old checks, and each one is pinned here:
 * - IPv4-mapped IPv6 written in hex ([::ffff:a9fe:a9fe] is 169.254.169.254),
 *   [::1] and 127.0.0.2 passed the per-file string and regex checks;
 * - a public URL that redirects into a private address;
 * - a name that resolves public at the check and private at the connect
 *   (DNS rebinding), because the old code resolved twice.
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { LookupFunction } from "node:net";
import {
  publicFetchTransport,
  safePublicFetch,
  UnsafeUrlError,
  type PinnedResponse,
} from "../../lib/safe-public-fetch";
import { publicOnlyLookup } from "../../lib/webhook-transport";
import { fetchAndParseIcs } from "../../lib/ics-parser";

const realGet = publicFetchTransport.get;
const realLookup = publicFetchTransport.lookup;

function restore() {
  publicFetchTransport.get = realGet;
  publicFetchTransport.lookup = realLookup;
}

async function refusedAsPrivate(promise: Promise<unknown>) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof UnsafeUrlError, `expected UnsafeUrlError, got ${String(error)}`);
    assert.equal(error.code, "private_host");
    return true;
  });
}

describe("literal private hosts are refused before any connection", () => {
  const calls: string[] = [];
  before(() => {
    publicFetchTransport.get = (async (url: URL) => {
      calls.push(url.toString());
      throw new Error("transport must not be reached");
    }) as typeof publicFetchTransport.get;
  });
  after(restore);

  for (const url of [
    "http://[::ffff:a9fe:a9fe]/latest/meta-data/",
    "http://[::ffff:7f00:1]:8080/",
    "http://[::ffff:ac11:2]:5432/",
    "http://127.0.0.2/",
    "http://[::1]:3000/",
    "http://localhost./",
    "http://metadata.internal/",
    "http://100.100.100.200/",
  ]) {
    it(`refuses ${url}`, async () => {
      await refusedAsPrivate(safePublicFetch(url, { accept: "*/*", maxBytes: 1024 }));
    });
  }

  it("never reached the network", () => {
    assert.deepEqual(calls, []);
  });
});

describe("a redirect into a private address is refused at that hop", () => {
  after(restore);

  it("stops after the first hop without fetching the private one", async () => {
    const calls: string[] = [];
    publicFetchTransport.get = (async (url: URL): Promise<PinnedResponse> => {
      calls.push(url.toString());
      return {
        status: 302,
        statusText: "Found",
        location: "http://[::ffff:a9fe:a9fe]/latest/meta-data/",
        contentType: "",
        body: Buffer.alloc(0),
        truncated: false,
      };
    }) as typeof publicFetchTransport.get;
    await refusedAsPrivate(safePublicFetch("https://attacker.example/r", { accept: "*/*", maxBytes: 1024 }));
    assert.deepEqual(calls, ["https://attacker.example/r"]);
  });
});

describe("a name is resolved once, by the socket, and refused if private", () => {
  after(restore);

  it("refuses a name that resolves to a private address at connect time", async () => {
    // The resolver the socket uses answers with a private address, which is
    // what a rebinding name does on its second answer.
    const rebinding = ((_host: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) =>
      options.all
        ? callback(null, [{ address: "10.0.0.5", family: 4 }])
        : callback(null, "10.0.0.5", 4)) as unknown as Parameters<typeof publicOnlyLookup>[0];
    publicFetchTransport.lookup = publicOnlyLookup(rebinding) as unknown as LookupFunction;
    await refusedAsPrivate(safePublicFetch("http://rebind.example/", { accept: "*/*", maxBytes: 1024 }));
  });
});

describe("a public page still loads", () => {
  let server: http.Server;
  let port = 0;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/start") {
        res.writeHead(302, { location: "/page" });
        res.end();
      } else if (req.url === "/page") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<html><head><title>Call sheet</title></head><body>${"x".repeat(4000)}</body></html>`);
      } else if (req.url === "/encoding") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(String(req.headers["accept-encoding"] ?? ""));
      } else {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("missing");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    // Stand in for DNS: every name answers with the local test server. The
    // public-only check is what the rebinding test above exercises.
    publicFetchTransport.lookup = ((_host: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) =>
      options.all
        ? callback(null, [{ address: "127.0.0.1", family: 4 }])
        : callback(null, "127.0.0.1", 4)) as unknown as LookupFunction;
  });
  after(async () => {
    restore();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("follows a redirect and returns the body", async () => {
    const page = await safePublicFetch(`http://site.example:${port}/start`, { accept: "text/html", maxBytes: 100_000 });
    assert.equal(page.contentType, "text/html");
    assert.match(page.body.toString(), /<title>Call sheet<\/title>/);
    assert.equal(page.truncated, false);
  });

  it("asks for an uncompressed body", async () => {
    const page = await safePublicFetch(`http://site.example:${port}/encoding`, { accept: "*/*", maxBytes: 1024 });
    assert.equal(page.body.toString(), "identity");
  });

  it("can stop at the end of <head> for a link preview", async () => {
    const page = await safePublicFetch(`http://site.example:${port}/page`, {
      accept: "text/html",
      maxBytes: 100_000,
      truncate: true,
      stopAt: "</head>",
    });
    assert.match(page.body.toString(), /<\/head>/);
  });

  it("fails a body over the cap unless truncation was asked for", async () => {
    await assert.rejects(
      safePublicFetch(`http://site.example:${port}/page`, { accept: "*/*", maxBytes: 100 }),
      (error: unknown) => error instanceof UnsafeUrlError && error.code === "too_large",
    );
    const cut = await safePublicFetch(`http://site.example:${port}/page`, { accept: "*/*", maxBytes: 100, truncate: true });
    assert.equal(cut.body.byteLength, 100);
    assert.equal(cut.truncated, true);
  });

  it("reports the status of a failed page", async () => {
    await assert.rejects(
      safePublicFetch(`http://site.example:${port}/nope`, { accept: "*/*", maxBytes: 1024 }),
      (error: unknown) => error instanceof UnsafeUrlError && error.code === "http_status" && error.status === 404,
    );
  });

  it("keeps the calendar feed's own error wording", async () => {
    await assert.rejects(fetchAndParseIcs(`http://site.example:${port}/nope`), /^Error: Feed responded 404 Not Found$/);
    await assert.rejects(fetchAndParseIcs("webcal://[::ffff:a9fe:a9fe]/feed.ics"), /Feed URL host is not allowed/);
  });
});

describe("every server fetch of a typed URL uses the pinned fetcher", () => {
  it("the board link preview no longer fetches on its own", () => {
    const route = readFileSync("app/api/production/projects/[id]/boards/link-preview/route.ts", "utf8");
    assert.match(route, /await safePublicFetch\(url,/);
    assert.doesNotMatch(route, /\bfetch\(url/);
    assert.doesNotMatch(route, /function isPrivateHost/);
  });

  it("no file keeps its own copy of the private-address check", () => {
    for (const file of ["lib/safe-public-fetch.ts", "lib/ics-parser.ts"]) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /function isPrivateIp/, file);
    }
  });
});
