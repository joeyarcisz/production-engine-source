import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("contact and crew email routes fail closed before recording a send", () => {
  for (const path of [
    "app/api/people/contacts/[id]/email/route.ts",
    "app/api/people/crew/[id]/email/route.ts",
  ]) {
    const source = read(path);
    assert.match(source, /if \(!process\.env\.RESEND_API_KEY\)/);
    assert.match(source, /Email service not configured/);
    assert.match(source, /status: 503/);
    assert.ok(
      source.indexOf("if (!process.env.RESEND_API_KEY)") <
        source.indexOf("await sendEmail("),
      `${path} must check configuration before sending`,
    );
    assert.ok(
      source.indexOf("await sendEmail(") < source.indexOf("await logActivity("),
      `${path} must record activity only after sending`,
    );
    assert.match(source, /isEmailAccepted\(sent\)/);
    assert.match(source, /withTenantRoute/);
  }
});

test("non-transaction send routes require an accepted provider id before success state", () => {
  const requirements: Array<[string, RegExp]> = [
    ["app/api/blog/notify/route.ts", /filter\(isEmailAccepted\)/],
    ["app/api/estimates/[id]/send/route.ts", /isEmailAccepted\(sent\)/],
    ["app/api/estimator/email/route.ts", /isEmailAccepted\(sent\)/],
    ["app/api/people/[id]/w9-request/route.ts", /isEmailAccepted\(sentResult\)/],
    ["app/api/production/callsheets/[id]/send/route.ts", /isEmailAccepted\(result\)/],
    ["app/api/production/projects/[id]/equipment/send/route.ts", /isEmailAccepted\(result\)/],
    ["app/api/production/projects/[id]/treatment/[treatmentId]/send/route.ts", /isEmailAccepted\(sent\)/],
    ["app/api/production/shoot-day-schedules/[id]/send/route.ts", /isEmailAccepted\(result\)/],
    ["app/api/production/talent-callsheets/[id]/send/route.ts", /isEmailAccepted\(result\)/],
    ["lib/assistant-approval-executors.ts", /isEmailAccepted\(result\)/],
  ];

  for (const [path, acceptedCheck] of requirements) {
    assert.match(read(path), acceptedCheck, `${path} must check provider acceptance`);
  }

  const treatmentSend = read(
    "app/api/production/projects/[id]/treatment/[treatmentId]/send/route.ts",
  );
  assert.ok(
    treatmentSend.indexOf("const sent = await sendEmail(") <
      treatmentSend.lastIndexOf('status: "SUBMITTED"'),
    "treatment status must become SUBMITTED only after provider acceptance",
  );
});

test("provider-gated social controls return explicit configuration states", () => {
  const ledger = read("docs/build-package-v2/CLONE-NOTE-CLOSEOUT-LEDGER.md");
  for (const path of [
    "app/api/blog/social/[platform]/route.ts",
    "app/api/blog/social/twitter/bulk/route.ts",
    "app/api/screenshot/[slug]/route.ts",
  ]) {
    const source = read(path);
    assert.match(source, /CLONE-NOTE/);
    assert.match(source, /status: 503/);
    assert.match(source, /withTenantRoute/);
    assert.ok(ledger.includes(`\`${path}\``), `${path} must be parked in ledger`);
  }
});

test("tenant email seams contain no founder or donor identity", () => {
  for (const path of [
    "lib/resend-client.ts",
    "lib/crew-intake-email.ts",
    "app/api/marketing/request-access/route.ts",
  ]) {
    assert.doesNotMatch(read(path), /\bJoey\b|\bGLM\b|GLMFromAddress/);
  }
});

test("both public decision adapters run the same post-commit effects", () => {
  for (const path of [
    "app/api/estimates/public/[token]/respond/route.ts",
    "app/estimate/options/[token]/respond/route.ts",
  ]) {
    assert.match(read(path), /emitEstimateResponseEffects\(result,/);
  }
  for (const path of [
    "app/api/scope-engine/briefs/[id]/send-options/route.ts",
    "app/api/estimates/[id]/send/route.ts",
  ]) {
    const sender = read(path);
    assert.match(sender, /mailConfig\?\.bccEmail \? \{ bcc: mailConfig\.bccEmail \}/);
    assert.doesNotMatch(sender, /mailConfig\?\.bccEmail \? \{ cc:/);
  }
});
