import assert from "node:assert/strict";
import test from "node:test";
import { featurePages } from "@/lib/feature-content";

const estimating = featurePages.find((page) => page.navLabel === "Estimating");

function publicCopy(page: NonNullable<typeof estimating>): string {
  return [
    page.metaTitle,
    page.title,
    page.description,
    page.dek,
    page.problem,
    ...page.capabilities.flatMap((item) => [item.title, item.body]),
    ...page.comparison.flatMap((row) => [row.dimension, row.planningTool, row.engine]),
    ...page.faqs.flatMap((faq) => [faq.question, faq.answer]),
  ].join("\n");
}

test("estimating feature page is present", () => {
  assert.ok(estimating, "expected an Estimating feature page");
});

test("estimating page title names estimate software, not AI line items", () => {
  assert.ok(estimating);
  assert.equal(
    estimating.metaTitle,
    "Production Estimate Software for Commercial Production | Production Engine", // pragma: allowlist secret
  );
  assert.match(estimating.metaTitle, /Production Estimate Software/i); // pragma: allowlist secret
  assert.doesNotMatch(estimating.metaTitle, /\bAI\b/);
  assert.doesNotMatch(estimating.title, /\bAI\b/);
  assert.doesNotMatch(estimating.description, /\bAI\b/);
});

test("estimating page public copy has no AI wording and no em dashes", () => {
  assert.ok(estimating);
  const copy = publicCopy(estimating);
  assert.doesNotMatch(copy, /\bAI\b/);
  assert.doesNotMatch(copy, /\u2014/);
  assert.ok(
    estimating.faqs.some((faq) => faq.question === "Does the software set our prices?"),
  );
});
