import assert from "node:assert/strict";
import test from "node:test";

import { parseReviewExternalLink, REVIEW_LINK_CONTENT_TYPE } from "../../lib/review-space";
import { startDatabase } from "./helpers/ephemeral-db";

// The parser decides what the page puts in an iframe, so it reads the host,
// never a substring, and only frames the two hosts the CSP allows.
test("parseReviewExternalLink embeds Vimeo and YouTube by host and links the rest", () => {
  assert.deepEqual(parseReviewExternalLink("https://vimeo.com/123456"), {
    kind: "vimeo",
    url: "https://vimeo.com/123456",
    embedUrl: "https://player.vimeo.com/video/123456",
  });
  assert.equal(
    (parseReviewExternalLink("https://vimeo.com/123456/abc123def") as { embedUrl: string }).embedUrl,
    "https://player.vimeo.com/video/123456?h=abc123def",
  );
  assert.equal(
    (parseReviewExternalLink("https://player.vimeo.com/video/99?h=ff00aa") as { embedUrl: string }).embedUrl,
    "https://player.vimeo.com/video/99?h=ff00aa",
  );
  for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ"]) {
    assert.equal(
      (parseReviewExternalLink(url) as { embedUrl: string }).embedUrl,
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    );
  }
  assert.equal(parseReviewExternalLink("https://evil.example/?vimeo.com/1")?.kind, "link");
  assert.equal(parseReviewExternalLink("https://vimeo.com.evil.example/1")?.kind, "link");
  assert.equal(parseReviewExternalLink("https://frame.io/x")?.kind, "link");
});

test("parseReviewExternalLink refuses anything that is not a plain https link", () => {
  for (const raw of ["http://vimeo.com/1", "javascript:alert(1)", "data:text/html,x", "vimeo.com/1", "", "  ", 42, null]) {
    assert.equal(parseReviewExternalLink(raw), null, String(raw));
  }
  assert.equal(parseReviewExternalLink("https://user:pw@vimeo.com/1"), null);
});

test("a link cut: loadReview describes it, no upload's blob address leaves the server, notes lose timecodes", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("CI must provide a database for this test");
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { createVersion, createLinkVersion, loadReview, addNote, ReviewSpaceError } = await import(
      "../../lib/review-space-server"
    );

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "review-link-cut", name: "Link Cut" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Project" },
    });
    const deliverable = await prismaUnsafe.deliverable.create({
      data: { tenantId: tenant.id, projectId: project.id, title: "Hero :60" },
    });
    const asTenant = <T>(fn: () => Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

    await asTenant(() =>
      createVersion({
        deliverableId: deliverable.id,
        fileName: "hero_v1.mp4",
        blobUrl: "https://private.blob.example/secret-v1.mp4",
        contentType: "video/mp4",
        sizeBytes: 1000,
        durationMs: 60000,
        frameRate: 24,
        width: 1920,
        height: 1080,
        uploadedByUserId: null,
        uploadedByName: "Joey",
      }),
    );
    const link = await asTenant(() =>
      createLinkVersion({
        deliverableId: deliverable.id,
        url: "https://vimeo.com/123456/abc123",
        uploadedByUserId: null,
        uploadedByName: "Joey",
      }),
    );
    assert.equal(link.versionNumber, 2);
    assert.equal(link.contentType, REVIEW_LINK_CONTENT_TYPE);

    await assert.rejects(
      asTenant(() =>
        createLinkVersion({ deliverableId: deliverable.id, url: "http://vimeo.com/1", uploadedByUserId: null, uploadedByName: "Joey" }),
      ),
      (err: unknown) => err instanceof ReviewSpaceError && err.code === "bad_link",
    );

    const review = await asTenant(() => loadReview(deliverable.id, { includeInternal: false }));
    const serialized = JSON.stringify(review);
    assert.ok(!serialized.includes("secret-v1"), "an uploaded cut's blob address must never be in the payload");
    for (const version of review.versions) assert.ok(!("blobUrl" in version));
    const [newest, first] = review.versions;
    assert.equal(first.external, null);
    assert.deepEqual(newest.external, {
      kind: "vimeo",
      url: "https://vimeo.com/123456/abc123",
      embedUrl: "https://player.vimeo.com/video/123456?h=abc123",
    });

    // A client could send a timecode and a drawing; on a link cut both drop.
    const note = await asTenant(() =>
      addNote(
        link.id,
        {
          body: "Logo is late",
          timeMs: 4000,
          endTimeMs: 6000,
          annotation: [{ kind: "arrow", x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2, color: "#ff0000" }] as never,
          parentId: null,
          internal: false,
        },
        { kind: "CLIENT", name: "Client" },
      ),
    );
    assert.equal(note.timeMs, null);
    assert.equal(note.endTimeMs, null);
    assert.equal(note.annotation, null);
  } finally {
    await db.stop();
  }
});
