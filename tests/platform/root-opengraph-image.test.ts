import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import {
  DEFAULT_OG_IMAGE,
  OG_IMAGE_ALT,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  SITE_URL,
  buildPageMetadata,
  defaultShareImages,
} from "../../lib/seo";

// Owner requested the PE brand mark as the sitewide share image (2026-10-14);
// revised 2026-12-01 (top and footer labels removed).
// The previous lock was the 1402x1122 cinema-camera cutaway. Change this only
// when Joey explicitly requests a new root OG image.
const brandMarkArtworkSha256 =
  "080a2fa59b136e1a44058a5eb6dadc96f5157ca25528a763f3ffb4d788533640";

test("root share image is the 1200x630 PE brand mark", async () => {
  const image = await readFile(new URL("../../app/opengraph-image.png", import.meta.url));
  const alt = await readFile(
    new URL("../../app/opengraph-image.alt.txt", import.meta.url),
    "utf8",
  );
  const rootLayout = await readFile(
    new URL("../../app/layout.tsx", import.meta.url),
    "utf8",
  );

  assert.deepEqual(Array.from(image.subarray(0, 8)), [
    137, 80, 78, 71, 13, 10, 26, 10,
  ]);
  assert.equal(image.readUInt32BE(16), OG_IMAGE_WIDTH);
  assert.equal(image.readUInt32BE(20), OG_IMAGE_HEIGHT);
  assert.equal(createHash("sha256").update(image).digest("hex"), brandMarkArtworkSha256);
  // Exact, not trimmed: Next puts the file's bytes into og:image:alt and
  // twitter:image:alt as they are, so a final newline reaches the tags.
  assert.equal(alt, OG_IMAGE_ALT);
  assert.doesNotMatch(alt, /camera|cutaway|blueprint/i);
  assert.match(rootLayout, /metadataBase: new URL\("https:\/\/production-engine\.com"\)/); // pragma: allowlist secret
  assert.doesNotMatch(rootLayout, /\bimages\s*:/);
  assert.match(rootLayout, /card:\s*"summary_large_image"/);
  await assert.rejects(
    readFile(new URL("../../app/opengraph-image.tsx", import.meta.url)),
    { code: "ENOENT" },
  );
});

// A DEFAULT_OG_IMAGE that names a missing file 404s, so every page that
// falls back to it would lose its link-preview image without warning.
test("DEFAULT_OG_IMAGE points at a file that actually exists in app/", async () => {
  assert.equal(DEFAULT_OG_IMAGE.startsWith(SITE_URL), true);
  const pathname = new URL(DEFAULT_OG_IMAGE).pathname;
  await readFile(new URL(`../../app${pathname}`, import.meta.url));
});

test("buildPageMetadata advertises the 1200x630 PE mark and a large Twitter card", () => {
  const meta = buildPageMetadata({
    title: "Pricing",
    description: "Plans.",
    path: "/pricing",
  });
  const images = defaultShareImages();
  assert.equal(images[0]?.width, 1200);
  assert.equal(images[0]?.height, 630);
  assert.equal(images[0]?.alt, OG_IMAGE_ALT);
  assert.deepEqual(meta.openGraph?.images, images);
  assert.ok(meta.twitter);
  assert.equal((meta.twitter as { card?: string }).card, "summary_large_image");
  assert.deepEqual(meta.twitter.images, images);
});

// A blog post's social image is any URL its author linked, so the page must
// not advertise the PE card's 1200x630 size or alt for it.
test("buildPageMetadata passes a custom share image through without claiming its size", () => {
  const custom = "https://cdn.example.com/post-cover.jpg";
  const meta = buildPageMetadata({
    title: "Post",
    description: "A post.",
    path: "/blog/acme/post",
    ogImage: custom,
  });
  assert.deepEqual(meta.openGraph?.images, [{ url: custom }]);
  assert.ok(meta.twitter);
  assert.deepEqual(meta.twitter.images, [{ url: custom }]);
});

test("marketing pages that set their own Open Graph card reuse the PE share image helper", async () => {
  const files = [
    "app/features/[slug]/page.tsx",
    "app/production-resources/page.tsx", // pragma: allowlist secret
    "app/production-resources/[slug]/page.tsx", // pragma: allowlist secret
  ];
  for (const file of files) {
    const source = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.match(source, /defaultShareImages/, `${file} must use defaultShareImages()`);
    assert.doesNotMatch(source, /camera|cutaway|blueprint/i, file);
    assert.match(source, /card:\s*"summary_large_image"/, file);
  }
});

test("no public metadata file still names the retired camera cutaway", async () => {
  async function walk(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    const files = await Promise.all(
      entries.map((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? walk(path) : path;
      }),
    );
    return files.flat();
  }

  const pages = (await walk("app")).filter(
    (file) => file.endsWith("page.tsx") || file.endsWith("layout.tsx") || file.endsWith(".alt.txt"),
  );
  for (const file of pages) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(
      source,
      /cinema camera cutaway blueprint/i,
      `${file} still names the retired camera share image`,
    );
  }
});
