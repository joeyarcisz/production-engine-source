/**
 * The webhook URL rule against the host spellings that reach a private
 * network, and the send-time check on what a public name resolves to.
 *
 * A URL is checked when an endpoint is saved (lib/webhook-url.ts). That
 * catches literal addresses in every form Node's URL parser normalizes to,
 * including trailing dots, IPv4-compatible and NAT64 IPv6, and the reserved
 * IPv4 ranges. A name is only an address at connect time, so the send pins
 * the connection to an address it has checked (lib/webhook-transport.ts):
 * a public name that resolves to a private address is refused before any
 * byte leaves, and so is a stored URL the save-time rule would now refuse.
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { LookupAddress } from "node:dns";

import { isPrivateAddress, webhookUrlProblem } from "../../lib/webhook-url";
import { publicOnlyLookup } from "../../lib/webhook-transport";
import { sendWebhook } from "../../lib/webhooks";

test("every spelling of a private, loopback, link-local or reserved host is refused", () => {
  for (const bad of [
    // Trailing dots name the same host.
    "https://localhost./hook",
    "https://foo.localhost./hook",
    "https://metadata.internal./hook",
    "https://127.0.0.1./hook",
    // IPv4 forms Node normalizes to 127.0.0.1 and friends.
    "https://0x7f.1/hook",
    "https://2130706433/hook",
    "https://0177.0.0.1/hook",
    "https://127.1/hook",
    // Reserved and special IPv4 ranges.
    "https://0.0.0.0/hook",
    "https://100.64.0.1/hook",
    "https://192.0.0.8/hook",
    "https://192.0.2.10/hook",
    "https://198.18.0.1/hook",
    "https://198.19.255.254/hook",
    "https://198.51.100.7/hook",
    "https://203.0.113.9/hook",
    "https://224.0.0.1/hook",
    "https://239.255.255.250/hook",
    "https://240.0.0.1/hook",
    "https://255.255.255.255/hook",
    // IPv6 loopback, unspecified, IPv4-compatible, mapped and NAT64.
    "https://[::1]/hook",
    "https://[::]/hook",
    "https://[::127.0.0.1]/hook",
    "https://[::7f00:1]/hook",
    "https://[::ffff:127.0.0.1]/hook",
    "https://[::ffff:a00:1]/hook",
    "https://[64:ff9b::7f00:1]/hook",
    "https://[64:ff9b::a9fe:a9fe]/hook",
    "https://[64:ff9b:1::1]/hook",
    // IPv6 unique local, link-local across all of fe80::/10, site-local, multicast.
    "https://[fc00::1]/hook",
    "https://[fd12:3456::1]/hook",
    "https://[fe80::1]/hook",
    "https://[fe90::1]/hook",
    "https://[febf::1]/hook",
    "https://[fec0::1]/hook",
    "https://[ff02::1]/hook",
    // 6to4 and Teredo carry an IPv4 address inside; documentation and discard prefixes.
    "https://[2002:7f00:1::1]/hook",
    "https://[2002:a9fe:a9fe::1]/hook",
    "https://[2001::1]/hook",
    "https://[2001:db8::1]/hook",
    "https://[100::1]/hook",
  ]) {
    assert.ok(webhookUrlProblem("webhook", bad), `${bad} must be refused`);
  }
});

test("public hosts and addresses still pass", () => {
  for (const good of [
    "https://hooks.zapier.com/hooks/catch/1/abc/",
    "https://hooks.example.com./pe",
    "https://93.184.216.34/hook",
    "https://198.20.0.1/hook",
    "https://223.255.255.1/hook",
    "https://[2606:4700:4700::1111]/hook",
    "https://[2002:5db8:d822::1]/hook",
  ]) {
    assert.equal(webhookUrlProblem("webhook", good), null, `${good} must be accepted`);
  }
});

test("isPrivateAddress classifies resolved addresses", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.1", "169.254.169.254", "::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "64:ff9b::a00:1"]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

/** A resolver that answers `addresses` for any name. */
function resolver(addresses: LookupAddress[]) {
  return ((_hostname: string, _options: unknown, callback: (error: Error | null, addresses: LookupAddress[]) => void) => {
    callback(null, addresses);
  }) as unknown as typeof import("node:dns").lookup;
}

function lookupWith(addresses: LookupAddress[], all: boolean) {
  const lookup = publicOnlyLookup(resolver(addresses));
  return new Promise<{ error: NodeJS.ErrnoException | null; result: unknown }>((resolve) => {
    lookup("hooks.example.com", { all }, (error: NodeJS.ErrnoException | null, address: unknown, family?: number) => {
      resolve({ error, result: all ? address : { address, family } });
    });
  });
}

test("the send-time lookup refuses a name that resolves to any private address", async () => {
  const privateOnly = await lookupWith([{ address: "10.0.0.5", family: 4 }], false);
  assert.equal(privateOnly.error?.code, "EWEBHOOKPRIVATE");

  const mixed = await lookupWith([{ address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 }], true);
  assert.equal(mixed.error?.code, "EWEBHOOKPRIVATE", "one private answer is enough to refuse");

  const nat64 = await lookupWith([{ address: "64:ff9b::7f00:1", family: 6 }], false);
  assert.equal(nat64.error?.code, "EWEBHOOKPRIVATE");

  const publicOne = await lookupWith([{ address: "93.184.216.34", family: 4 }], false);
  assert.equal(publicOne.error, null);
  assert.deepEqual(publicOne.result, { address: "93.184.216.34", family: 4 });

  const publicAll = await lookupWith([{ address: "93.184.216.34", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }], true);
  assert.equal(publicAll.error, null);
  assert.equal((publicAll.result as LookupAddress[]).length, 2);
});

test("a send to a URL the rule now refuses fails before any request is made", async () => {
  let called = false;
  const spy = (async () => {
    called = true;
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  for (const url of ["https://localhost./hook", "https://[::7f00:1]/hook", "https://198.18.0.1/hook"]) {
    const outcome = await sendWebhook(url, { headers: {}, body: "{}" }, spy);
    assert.equal(outcome.ok, false, url);
    assert.match(outcome.ok ? "" : outcome.error, /public address/);
  }
  assert.equal(called, false, "nothing was sent");
});
