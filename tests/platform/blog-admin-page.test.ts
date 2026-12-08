import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const manager = readFileSync(
  new URL("../../components/admin/BlogManager.tsx", import.meta.url),
  "utf8",
);
const page = readFileSync(
  new URL("../../app/app/blog/page.tsx", import.meta.url),
  "utf8",
);
const actionRoute = readFileSync(
  new URL("../../app/api/blog/posts/[slug]/route.ts", import.meta.url),
  "utf8",
);
const previewRoute = readFileSync(
  new URL("../../app/api/blog/preview/[slug]/route.ts", import.meta.url),
  "utf8",
);

test("blog manager preserves donor operating sections and controls", () => {
  for (const label of [
    "Published",
    "Drafts",
    "Email list",
    "Distribution Channels",
    "Drafts Awaiting Review",
    "Publish to site",
    "Post to X",
    "Post to LinkedIn",
    "Post to Instagram",
    "Copy Kit",
    "Unpublish",
  ]) {
    assert.match(manager, new RegExp(label));
  }
});

test("blog manager data and mutation routes are tenant scoped", () => {
  assert.match(page, /runPageInTenantScope/);
  assert.match(page, /deletedAt: null/);
  assert.match(actionRoute, /withTenantRoute/);
  assert.match(previewRoute, /withTenantRoute/);
  assert.match(actionRoute, /authorizeRequest/);
});

test("publish and delete semantics keep public visibility explicit", () => {
  assert.match(actionRoute, /draft: !publish/);
  assert.match(actionRoute, /publishedViaOverride: publish/);
  assert.match(actionRoute, /publishedAt: publish \? new Date\(\) : null/);
  assert.match(actionRoute, /deletedAt: new Date\(\)/);
});

test("draft preview renders the stored article and interactive companion", () => {
  assert.match(previewRoute, /content: post\.contentHtml/);
  assert.match(previewRoute, /interactiveHeading/);
  assert.match(previewRoute, /interactiveDescription/);
});
