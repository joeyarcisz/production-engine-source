import assert from "node:assert/strict";
import { test } from "node:test";

import { secureCookies } from "../../lib/cookie-security";

test("production marks cookies Secure on https and with no app URL", () => {
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://production-engine.com" }), true);
  assert.equal(secureCookies({ NODE_ENV: "production" }), true);
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "  " }), true);
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "not a url" }), true);
});

test("production drops Secure only for plain http on this machine", () => {
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://localhost:3000" }), false);
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3401" }), false);
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://[::1]:3000" }), false);
  // Plain http anywhere else keeps the flag: a misconfigured public host must
  // not quietly send session cookies in the clear.
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "http://studio.example.com" }), true);
  assert.equal(secureCookies({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://localhost:3000" }), true);
});

test("development and test builds never mark cookies Secure", () => {
  assert.equal(secureCookies({ NODE_ENV: "development", NEXT_PUBLIC_APP_URL: "https://production-engine.com" }), false);
  assert.equal(secureCookies({ NODE_ENV: "test" }), false);
});
