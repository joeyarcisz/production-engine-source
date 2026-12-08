import assert from "node:assert/strict";
import test from "node:test";
import { buildFoundingExtendedEmail, buildReferralCreditEmail } from "../../lib/billing/trial-expiry-notice";

test("the extension email names the new date and the one plan's price, with no em dash", () => {
  const { subject, html } = buildFoundingExtendedEmail({
    workspaceName: "Night <Crew>",
    endsOn: "January 22, 2027",
    settingsUrl: "https://production-engine.com/app/settings",
  });
  assert.match(subject, /another month free/);
  assert.match(html, /January 22, 2027/);
  assert.match(html, /the plan is \$49 a month for your whole team/);
  assert.doesNotMatch(html, /\$199/);
  assert.match(html, /Night &lt;Crew&gt;/);
  assert.match(html, /href="https:\/\/production-engine\.com\/app"/);
  assert.ok(!(subject + html).includes(String.fromCharCode(0x2014)));
});

test("the referral email names the new date and the link to share, with no em dash", () => {
  const { subject, html } = buildReferralCreditEmail({
    workspaceName: "Night <Crew>",
    endsOn: "February 21, 2027",
    referralUrl: "https://production-engine.com/signup?ref=night-crew",
  });
  assert.match(subject, /referral link earned another month free/);
  assert.match(html, /February 21, 2027/);
  assert.match(html, /Night &lt;Crew&gt;/);
  assert.match(html, /href="https:\/\/production-engine\.com\/signup\?ref=night-crew"/);
  assert.match(html, /up to a year from your signup/);
  assert.ok(!(subject + html).includes(String.fromCharCode(0x2014)));
});
