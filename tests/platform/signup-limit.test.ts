/**
 * Per-person signup limits: the mailbox rule and the network rule, in the pure
 * helpers and against a real database through the functions the routes call.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import {
  NETWORK_LIMIT_MESSAGE,
  normalizeSignupEmail,
  signupNetworkKey,
} from "../../lib/signup/limits";

test("signupNetworkKey", () => {
  assert.equal(signupNetworkKey("unknown"), null);
  assert.equal(signupNetworkKey(""), null);
  assert.equal(signupNetworkKey(undefined), null);
  assert.equal(signupNetworkKey("203.0.113.10"), "203.0.113.10");
  assert.equal(signupNetworkKey("::ffff:203.0.113.10"), "203.0.113.10");
  assert.equal(signupNetworkKey("::FFFF:cb00:710a"), "203.0.113.10");
  const a = signupNetworkKey("2001:db8:1:2:aaaa::1");
  const b = signupNetworkKey("2001:0DB8:1:2:bbbb:cccc:dddd:eeee");
  assert.equal(a, "2001:db8:1:2");
  assert.equal(a, b, "two addresses in one /64 are one network");
  assert.notEqual(a, signupNetworkKey("2001:db8:1:3::1"));
  assert.equal(signupNetworkKey("::1"), "0:0:0:0");
});

test("normalizeSignupEmail", () => {
  assert.equal(normalizeSignupEmail(" Dana+Films@Northstar.co "), "dana@northstar.co");
  assert.equal(normalizeSignupEmail("d.a.na+x@gmail.com"), "dana@gmail.com");
  assert.equal(normalizeSignupEmail("d.ana@googlemail.com"), "dana@gmail.com");
  assert.equal(normalizeSignupEmail("d.ana@northstar.co"), "d.ana@northstar.co");
});

test("the limit message names the intake address", () => {
  assert.match(NETWORK_LIMIT_MESSAGE, /intake@production-engine\.com/);
});

function signupFor(company: string, email: string) {
  return {
    email,
    companyName: company,
    fullName: "Dana Reyes",
    password: "a-long-enough-password",
    homeMarket: "Dallas",
    ianaTimezone: "America/New_York",
  };
}

test("self-serve signup limits", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { createSignupRequest, consumeSignupRequest, hashIp } = await import(
      "../../lib/signup/service"
    );

    async function open(company: string, email: string, ip: string) {
      const requested = await createSignupRequest(signupFor(company, email), { ip });
      assert.equal(requested.status, "pending");
      if (requested.status !== "pending") throw new Error("not pending");
      const created = await consumeSignupRequest(requested.rawToken);
      assert.equal(created.status, "created");
    }

    await t.test("an alias of an existing account is an existing account", async () => {
      await open("Alias Films", "dana@aliasfilms.co", "198.51.100.1");
      const plus = await createSignupRequest(signupFor("Alias Two", "dana+two@aliasfilms.co"));
      assert.equal(plus.status, "existing_account");
      await open("Gmail Films", "dana.reyes@gmail.com", "198.51.100.2");
      const gmail = await createSignupRequest(
        signupFor("Gmail Two", "danareyes+x@googlemail.com"),
      );
      assert.equal(gmail.status, "existing_account");
      // Dots are only ignored on Gmail.
      const other = await createSignupRequest(signupFor("Dots Co", "da.na@aliasfilms.co"));
      assert.equal(other.status, "pending");
    });

    await t.test("two aliases requested before either is consumed make one workspace", async () => {
      const first = await createSignupRequest(signupFor("Twin One", "twin@twinfilms.co"));
      const second = await createSignupRequest(signupFor("Twin Two", "twin+2@twinfilms.co"));
      assert.equal(first.status, "pending");
      assert.equal(second.status, "pending");
      if (first.status !== "pending" || second.status !== "pending") return;
      assert.equal((await consumeSignupRequest(first.rawToken)).status, "created");
      assert.equal((await consumeSignupRequest(second.rawToken)).status, "account_exists");
    });

    const net = "192.0.2.50";
    await t.test("a network that opened 3 workspaces is refused a 4th", async () => {
      await open("Net One", "one@netone.co", net);
      await open("Net Two", "two@nettwo.co", net);
      await open("Net Three", "three@netthree.co", net);
      const before = await prismaUnsafe.signupRequest.count();
      const fourth = await createSignupRequest(signupFor("Net Four", "four@netfour.co"), {
        ip: net,
      });
      assert.equal(fourth.status, "network_limit");
      assert.equal(await prismaUnsafe.signupRequest.count(), before, "no row is written");
      const other = await createSignupRequest(signupFor("Net Five", "five@netfive.co"), {
        ip: "192.0.2.51",
      });
      assert.equal(other.status, "pending");
    });

    await t.test("a stockpiled link is refused at consume and stays unused", async () => {
      const stock = "192.0.2.60";
      const links = [];
      for (const [i, name] of ["Stock A", "Stock B", "Stock C", "Stock D"].entries()) {
        const r = await createSignupRequest(
          signupFor(name, `owner${i}@stockpile${i}.co`),
          { ip: stock },
        );
        assert.equal(r.status, "pending");
        if (r.status === "pending") links.push(r.rawToken);
      }
      for (const token of links.slice(0, 3)) {
        assert.equal((await consumeSignupRequest(token)).status, "created");
      }
      assert.equal((await consumeSignupRequest(links[3])).status, "network_limit");
      const row = await prismaUnsafe.signupRequest.findFirst({
        where: { email: "owner3@stockpile3.co" },
      });
      assert.equal(row?.consumedAt, null, "the refused token is not consumed");
      assert.equal(row?.createdTenantId, null);
      assert.equal(await prismaUnsafe.authUser.count({ where: { email: "owner3@stockpile3.co" } }), 0);
    });

    await t.test("a request with no network is never limited", async () => {
      for (let i = 0; i < 4; i++) {
        const r = await createSignupRequest(signupFor(`Nowhere ${i}`, `n${i}@nowhere${i}.co`), {
          ip: "unknown",
        });
        assert.equal(r.status, "pending");
        if (r.status === "pending") {
          assert.equal((await consumeSignupRequest(r.rawToken)).status, "created");
        }
      }
      const rows = await prismaUnsafe.signupRequest.findMany({
        where: { email: { endsWith: ".co" }, companyName: { startsWith: "Nowhere" } },
      });
      assert.ok(rows.every((row) => row.ipHash === null));
    });

    await t.test("workspaces older than 30 days do not count", async () => {
      const old = "192.0.2.70";
      const hash = hashIp(old);
      for (let i = 0; i < 3; i++) {
        await prismaUnsafe.signupRequest.create({
          data: {
            email: `old${i}@oldnet.co`,
            companyName: `Old ${i}`,
            passwordHash: "x",
            tokenHash: `old-token-${i}`,
            homeMarket: "Dallas",
            ianaTimezone: "America/New_York",
            ipHash: hash,
            createdTenantId: `old-tenant-${i}`,
            consumedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
            expiresAt: new Date(Date.now() + 1000 * 60 * 60),
          },
        });
      }
      const next = await createSignupRequest(signupFor("Fresh Start", "fresh@oldnet.co"), {
        ip: old,
      });
      assert.equal(next.status, "pending");
    });
  } finally {
    await db.stop();
  }
});
