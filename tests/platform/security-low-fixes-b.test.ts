/**
 * Low-severity findings from the source review, batch B. Each test here fails
 * on the code before its fix.
 */
import { describe, it, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientIpFromHeaders } from "../../lib/client-ip";

const read = (path: string) => readFileSync(path, "utf8");

describe("clientIpFromHeaders trusts forwarding headers only behind a known proxy", () => {
  let savedVercel: string | undefined;
  let savedTrust: string | undefined;
  beforeEach(() => {
    savedVercel = process.env.VERCEL;
    savedTrust = process.env.TRUST_PROXY_HEADERS;
    delete process.env.VERCEL;
    delete process.env.TRUST_PROXY_HEADERS;
  });
  afterEach(() => {
    if (savedVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = savedVercel;
    if (savedTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = savedTrust;
  });

  it("returns unknown for spoofed headers when neither flag is set", () => {
    const h = new Headers({ "x-forwarded-for": "9.9.9.9", "x-real-ip": "8.8.8.8" });
    assert.equal(clientIpFromHeaders(h), "unknown");
  });

  it("returns x-real-ip on Vercel", () => {
    process.env.VERCEL = "1";
    const h = new Headers({ "x-forwarded-for": "9.9.9.9", "x-real-ip": "8.8.8.8" });
    assert.equal(clientIpFromHeaders(h), "8.8.8.8");
  });

  it("returns the first forwarded value with TRUST_PROXY_HEADERS=1", () => {
    process.env.TRUST_PROXY_HEADERS = "1";
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    assert.equal(clientIpFromHeaders(h), "1.2.3.4");
  });
});

describe("every per-IP limit reader goes through clientIpFromHeaders", () => {
  const readers = [
    "lib/rate-limit.ts",
    "app/api/portal/access/route.ts",
    "app/api/portal/login/route.ts",
    "app/api/auth/login/route.ts",
    "lib/marketing-rate-limit.ts",
  ];
  for (const file of readers) {
    it(`${file} uses the shared resolver and never reads x-forwarded-for`, () => {
      const source = read(file);
      assert.match(source, /import \{ clientIpFromHeaders \} from "@\/lib\/client-ip"/);
      assert.match(source, /clientIpFromHeaders\(/);
      assert.doesNotMatch(source, /x-forwarded-for/i);
    });
  }
});

describe("portal login checks every client row for the email", () => {
  const source = read("lib/client-auth.ts");
  const start = source.indexOf("export async function authenticateClient");
  const body = source.slice(start, source.indexOf("export async function", start + 10));

  it("uses findMany with a cap and not findFirst", () => {
    assert.match(body, /clientUser\.findMany\(/);
    assert.match(body, /take: 10/);
    assert.doesNotMatch(body, /findFirst/);
  });

  it("compares the password against each row's hash", () => {
    assert.match(body, /for \(const user of users\)/);
    assert.match(body, /bcrypt\.compare\(password, user\.passwordHash\)/);
  });
});
