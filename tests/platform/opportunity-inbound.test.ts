import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  boundInboundText,
  buildInboundReplyAddress,
  candidateInboundTokens,
  readInboundReplyToken,
  readInboundText,
  verifyResendSignature,
} from "@/lib/opportunity-inbound";

/**
 * OpportunityMessage carried inboundReplyToken, messageIdHeader,
 * inReplyToHeader, a direction column and an index on
 * (tenantId, inboundReplyToken, createdAt). The people detail loader already
 * rendered inbound messages differently. Nothing could write one: outbound
 * mail set no reply-to token and no webhook existed. Live, the table held one
 * outbound row and zero inbound. A producer saw their own outreach and never
 * the answer.
 */

const TOKEN = "a".repeat(64);
const SECRET = "whsec_" + Buffer.from("shared-secret").toString("base64");

function sign(id: string, timestamp: string, body: string, secret = SECRET) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return (
    "v1," +
    createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")
  );
}

function signed(body: string, nowMs: number, overrides: Record<string, unknown> = {}) {
  const timestamp = String(Math.floor(nowMs / 1000));
  return {
    id: "msg_1",
    timestamp,
    signature: sign("msg_1", timestamp, body),
    rawBody: body,
    secret: SECRET,
    now: nowMs,
    ...overrides,
  };
}

const NOW = Date.parse("2026-08-11T12:00:00Z");

test("a missing signing secret rejects, it does not wave the delivery through", () => {
  // The donor returns true here so local development is not blocked. In a
  // multi-tenant product that is an unauthenticated write into a customer's
  // sales history.
  const verdict = verifyResendSignature(signed("{}", NOW, { secret: undefined }));
  assert.deepEqual(verdict, { ok: false, reason: "no_secret" });
});

test("a real Resend signature is accepted", () => {
  assert.deepEqual(verifyResendSignature(signed('{"a":1}', NOW)), { ok: true });
});

test("a tampered body fails even with the right headers", () => {
  const input = signed('{"a":1}', NOW);
  assert.deepEqual(
    verifyResendSignature({ ...input, rawBody: '{"a":2}' }),
    { ok: false, reason: "mismatch" },
  );
});

test("a replayed delivery and a forged future one both fail", () => {
  const body = "{}";
  for (const skewMs of [-10 * 60 * 1000, 10 * 60 * 1000]) {
    const stamped = signed(body, NOW + skewMs);
    assert.deepEqual(
      verifyResendSignature({ ...stamped, now: NOW }),
      { ok: false, reason: "stale" },
      `skew ${skewMs}`,
    );
  }
});

test("missing svix headers are reported as such, not as a mismatch", () => {
  const input = signed("{}", NOW);
  assert.deepEqual(
    verifyResendSignature({ ...input, signature: null }),
    { ok: false, reason: "missing_headers" },
  );
});

test("one matching v1 entry among several is enough", () => {
  const input = signed("{}", NOW);
  assert.deepEqual(
    verifyResendSignature({
      ...input,
      signature: `v1,ZmFrZQ== ${input.signature} v2,other`,
    }),
    { ok: true },
  );
});

test("no inbound domain means no reply-to address, not a broken one", () => {
  const before = process.env.PE_INBOUND_EMAIL_DOMAIN;
  delete process.env.PE_INBOUND_EMAIL_DOMAIN;
  assert.equal(buildInboundReplyAddress(TOKEN), null);
  process.env.PE_INBOUND_EMAIL_DOMAIN = "inbound.example.com";
  assert.equal(
    buildInboundReplyAddress(TOKEN),
    `opp+${TOKEN}@inbound.example.com`,
  );
  if (before === undefined) delete process.env.PE_INBOUND_EMAIL_DOMAIN;
  else process.env.PE_INBOUND_EMAIL_DOMAIN = before;
});

test("a token that is not a public token never becomes an address", () => {
  const before = process.env.PE_INBOUND_EMAIL_DOMAIN;
  process.env.PE_INBOUND_EMAIL_DOMAIN = "inbound.example.com";
  for (const bad of ["", "short", "../etc/passwd", "A".repeat(64), TOKEN + "a"]) {
    assert.equal(buildInboundReplyAddress(bad), null, bad);
  }
  if (before === undefined) delete process.env.PE_INBOUND_EMAIL_DOMAIN;
  else process.env.PE_INBOUND_EMAIL_DOMAIN = before;
});

test("the token is read back out of the address it arrived on", () => {
  assert.equal(readInboundReplyToken(`opp+${TOKEN}@inbound.example.com`), TOKEN);
  assert.equal(readInboundReplyToken(`OPP+${TOKEN.toUpperCase()}@X.COM`), TOKEN);
  for (const bad of [
    "someone@example.com",
    `opp+${TOKEN}extra@example.com`,
    "opp+@example.com",
    `opp${TOKEN}@example.com`,
  ]) {
    assert.equal(readInboundReplyToken(bad), null, bad);
  }
});

test("a threaded reply carries the token wherever the client put it", () => {
  const other = "b".repeat(64);
  assert.deepEqual(
    candidateInboundTokens({
      to: [`Sales <opp+${TOKEN}@inbound.example.com>`, "cc@example.com"],
      cc: `opp+${other}@inbound.example.com, someone@example.com`,
    }),
    [TOKEN, other],
  );
  assert.deepEqual(candidateInboundTokens({ to: "nobody@example.com" }), []);
  assert.deepEqual(candidateInboundTokens({}), []);
});

test("junk in the address fields does not throw", () => {
  for (const junk of [null, 42, [null, 7, {}], { address: 1 }]) {
    assert.deepEqual(candidateInboundTokens({ to: junk, cc: junk }), []);
  }
});

test("a duplicated token is offered once", () => {
  assert.deepEqual(
    candidateInboundTokens({
      to: `opp+${TOKEN}@a.com`,
      cc: [`opp+${TOKEN}@a.com`],
    }),
    [TOKEN],
  );
});

test("an HTML-only reply is still readable", () => {
  assert.equal(readInboundText({ text: "  ", html: "<p>Yes</p><p>Send it</p>" }), "Yes\n\nSend it");
  assert.equal(readInboundText({ text: "Plain", html: "<p>ignored</p>" }), "Plain");
  assert.equal(readInboundText({}), "");
  // Script content is dropped rather than flattened into the stored text.
  assert.doesNotMatch(
    readInboundText({ html: "<script>alert(1)</script><p>Hi</p>" }),
    /alert/,
  );
});

test("a huge reply is capped and says so", () => {
  const short = "a".repeat(100);
  assert.equal(boundInboundText(short), short);
  const long = boundInboundText("a".repeat(200_000));
  assert.ok(long.length < 200_000);
  assert.match(long, /Truncated/);
});

test("the webhook rejects before it reads anything", () => {
  const route = readFileSync("app/api/webhooks/resend/inbound/route.ts", "utf8");
  const body = route.slice(route.indexOf("export async function POST"));
  const verifyAt = body.indexOf("verifyResendSignature");
  const parseAt = body.indexOf("JSON.parse");
  assert.ok(verifyAt > 0 && parseAt > verifyAt, "signature check must precede parsing");
  assert.match(body, /status: 401/);
});

test("the token lookup is the only unscoped read, and it is in the sanctioned module", () => {
  const route = readFileSync("app/api/webhooks/resend/inbound/route.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(route, /prismaUnsafe/);
  assert.match(route, /resolveInboundReplyTokens/);
  const resolver = readFileSync("lib/public-tokens.ts", "utf8");
  assert.match(resolver, /export async function resolveInboundReplyTokens/);
  // Shape-checked before it reaches the database, same as every resolver there.
  assert.match(resolver, /tokens\.filter\(\(token\) => isPublicToken\(token\)\)/);
});

test("sending stores the token only when it went out on the mail", () => {
  const send = readFileSync(
    "app/api/people/opportunities/[id]/messages/[messageId]/send/route.ts",
    "utf8",
  );
  assert.match(send, /buildInboundReplyAddress\(/);
  assert.match(
    send,
    /inboundReplyTo \? \{ inboundReplyToken: inboundToken \} : \{\}/,
    "a stored token whose message never carried it would match a reply that cannot exist",
  );
});

test("a redelivered webhook does not file the reply twice", () => {
  const route = readFileSync("app/api/webhooks/resend/inbound/route.ts", "utf8");
  assert.match(route, /messageIdHeader: headerId/);
  assert.match(route, /direction: "inbound"/);
  assert.match(route, /if \(seen\) return;/);
});
