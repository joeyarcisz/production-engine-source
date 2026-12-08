import assert from "node:assert/strict";
import test from "node:test";
import {
  readUtmAttribution,
  withUtmAttribution,
} from "../lib/growth-attribution.ts";

const SOURCE =
  "?utm_source=linkedin&utm_medium=founder_post&utm_campaign=estimate_control&utm_content=version_control";

test("reads only bounded standard UTM parameters", () => {
  assert.deepEqual(readUtmAttribution(`${SOURCE}&email=private@example.com`), {
    utm_source: "linkedin",
    utm_medium: "founder_post",
    utm_campaign: "estimate_control",
    utm_content: "version_control",
  });

  assert.equal(
    readUtmAttribution(`?utm_term=${"x".repeat(300)}`).utm_term.length,
    200
  );
});

test("preserves attribution across internal routes without overwriting destination values", () => {
  assert.equal(
    withUtmAttribution(
      "/estimator?utm_content=hero#brief",
      SOURCE
    ),
    "/estimator?utm_content=hero&utm_source=linkedin&utm_medium=founder_post&utm_campaign=estimate_control#brief"
  );

  assert.equal(
    withUtmAttribution("#scorecard", SOURCE),
    "#scorecard"
  );
});

// The email draft the buyer sees is not an attribution channel. Campaign data
// reaches PostHog through the CTA click event instead.
test("hands the email draft to the mail client byte-for-byte unchanged", () => {
  const FIT_CALL =
    "mailto:intake@production-engine.com?subject=Production%20Engine%20fit%20call&body=Company%3A%0ATeam%20size%3A%0ACurrent%20estimating%20and%20approval%20tools%3A%0A";

  assert.equal(withUtmAttribution(FIT_CALL, SOURCE), FIT_CALL);
  assert.equal(withUtmAttribution(FIT_CALL, "?ref=home"), FIT_CALL);
});

// Regression: building the href through URL/URLSearchParams re-serializes the
// query as form data, so every %20 reaches the mail client as a literal "+"
// and the buyer reads "Production+Engine+fit+call". Assert on the raw string,
// not on searchParams.get, which decodes "+" back to a space and hides it.
test("never emits form-encoded spaces or internal campaign slugs to a mail client", () => {
  const href = withUtmAttribution(
    "mailto:intake@production-engine.com?subject=Production%20Engine%20fit%20call&body=Team%20size%3A",
    "?utm_source=codex_launch&utm_medium=qa&utm_campaign=product_inbox_fix"
  );

  assert.match(href, /subject=Production%20Engine%20fit%20call/);
  assert.doesNotMatch(href, /\+/);
  assert.doesNotMatch(href, /codex_launch/);
  assert.doesNotMatch(href, /Campaign attribution/);
});

test("leaves destinations unchanged when there is no campaign attribution", () => {
  assert.equal(
    withUtmAttribution("/production-resources/production-estimating-software", "?ref=home"),
    "/production-resources/production-estimating-software"
  );
});
