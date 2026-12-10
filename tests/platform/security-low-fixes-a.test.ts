/**
 * Low-severity findings from the source review, group A. Each test here fails
 * on the code before its fix.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timecardsCsv } from "../../lib/timecards";
import { hashReviewPassphrase, verifyReviewPassphrase } from "../../lib/review-space";

const read = (path: string) => readFileSync(path, "utf8");

function card(name: string, totalCents = 125500) {
  return {
    workDate: new Date("2026-10-01T00:00:00Z"),
    callTime: "07:00",
    mealOutTime: null,
    mealInTime: null,
    wrapTime: "19:00",
    workedTenths: 120,
    straightTenths: 100,
    overtimeTenths: 20,
    doubleTimeTenths: 0,
    guaranteeApplied: false,
    laborCents: 110500,
    kitCents: 15000,
    perDiemCents: 0,
    mileageCents: 0,
    mealPenaltyCents: 0,
    totalCents,
    approvedAt: null,
    projectCrew: { name, role: "Gaffer" },
  };
}

describe("timecards CSV neutralizes formulas", () => {
  it("prefixes a quote on a crew name that starts with a formula character", () => {
    const csv = timecardsCsv([card('=HYPERLINK("https://x.example","x")')]);
    const row = csv.trim().split("\n")[1];
    assert.ok(row.startsWith(`"'=HYPERLINK(`), row);
    for (const lead of ["+1", "-cmd|x", "@SUM(A1)"]) {
      assert.ok(timecardsCsv([card(lead)]).split("\n")[1].startsWith(`'${lead}`));
    }
  });

  it("leaves a negative number numeric", () => {
    const row = timecardsCsv([card("Rosa", -500)]).split("\n")[1];
    assert.match(row, /,-5\.00,/);
    assert.doesNotMatch(row, /'-5\.00/);
  });
});

describe("review passphrase check is async and rate limited", () => {
  it("verifyReviewPassphrase returns a promise that resolves true or false", async () => {
    const stored = hashReviewPassphrase("open sesame");
    const right = verifyReviewPassphrase("open sesame", stored);
    assert.ok(right instanceof Promise);
    assert.equal(await right, true);
    assert.equal(await verifyReviewPassphrase("open sesam", stored), false);
  });

  const source = read("app/api/review/public/[token]/route.ts");
  const post = source.slice(source.indexOf("export async function POST"));

  it("limits per IP and per link before verifying, and records wrong guesses", () => {
    const verify = post.indexOf("verifyReviewPassphrase(");
    const ip = post.indexOf("rateLimitGuard(RATE_LIMITS.reviewPassphrase)");
    const link = post.indexOf("rateLimitCheckForKey(");
    const record = post.indexOf("recordRateLimit(");
    assert.ok(ip >= 0 && ip < verify, "per-IP guard before verify");
    assert.ok(link >= 0 && link < verify, "per-link check before verify");
    assert.ok(record > verify, "failure is recorded after verify");
    assert.match(post, /RATE_LIMITS\.reviewPassphraseLink/);
    assert.match(post, /review_link:/);
    assert.match(post, /await verifyReviewPassphrase\(/);
  });
});

describe("estimator email", () => {
  const source = read("app/api/estimator/email/route.ts");

  it("never puts the user-supplied title in the subject or body", () => {
    const send = source.slice(source.indexOf("sendEmail("));
    assert.doesNotMatch(send, /share\.title/);
    assert.match(send, /subject: "Your Production Engine estimate"/);
    assert.match(send, /Your estimate is ready\./);
  });

  it("limits sends per recipient after the share lookup and before the lead is stored", () => {
    const lookup = source.indexOf("estimatorShare.findUnique");
    const guard = source.indexOf("rateLimitGuardForKey(");
    const create = source.indexOf("marketingLead.create");
    assert.ok(lookup < guard && guard < create);
    assert.match(source, /RATE_LIMITS\.estimatorEmailRecipient/);
    assert.match(source, /estimator_email:/);
  });
});

describe("forgot-password timing", () => {
  const source = read("app/api/auth/forgot-password/route.ts");

  it("issues the token and sends the mail inside after()", () => {
    const afterAt = source.indexOf("after(");
    const send = source.indexOf("sendPasswordResetEmail({");
    assert.ok(afterAt >= 0 && send > afterAt, "send is inside after(");
    assert.ok(source.lastIndexOf("after(", send) === afterAt, "no other call site before the send");
    assert.ok(source.indexOf("await issuePasswordResetToken") > afterAt, "token issue is inside after()");
  });
});
