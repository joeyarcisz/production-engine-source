import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ONBOARDING_WALKTHROUGHS,
  isVideoFileUrl,
  toEmbedUrl,
} from "../../lib/onboarding-videos";

describe("toEmbedUrl", () => {
  test("rewrites each supported host to its embed form", () => {
    assert.equal(toEmbedUrl("https://www.loom.com/share/abc123"), "https://www.loom.com/embed/abc123");
    assert.equal(toEmbedUrl("https://vimeo.com/76979871"), "https://player.vimeo.com/video/76979871");
    assert.equal(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
    assert.equal(toEmbedUrl("https://youtu.be/dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
    assert.equal(toEmbedUrl("https://stream.mux.com/Abc123.m3u8"), "https://player.mux.com/Abc123");
  });

  test("returns null for anything it does not recognize", () => {
    assert.equal(toEmbedUrl("not a url"), null);
    assert.equal(toEmbedUrl("https://example.com/video.mp4"), null);
    assert.equal(toEmbedUrl("https://www.youtube.com/channel/x"), null);
  });
});

describe("ONBOARDING_WALKTHROUGHS", () => {
  test("ids are unique and every href is an app route", () => {
    const ids = ONBOARDING_WALKTHROUGHS.map((w) => w.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const w of ONBOARDING_WALKTHROUGHS) assert.ok(w.href.startsWith("/app/"), w.id);
  });

  test("every walkthrough has a video the player can play", () => {
    for (const w of ONBOARDING_WALKTHROUGHS) {
      assert.ok(w.videoUrl, w.id);
      assert.ok(isVideoFileUrl(w.videoUrl) || toEmbedUrl(w.videoUrl), w.id);
    }
  });

  test("isVideoFileUrl accepts only https video files", () => {
    assert.equal(isVideoFileUrl("https://x.public.blob.vercel-storage.com/walkthroughs/a.mp4"), true);
    assert.equal(isVideoFileUrl("https://example.com/clip.WEBM"), true);
    assert.equal(isVideoFileUrl("http://example.com/clip.mp4"), false);
    assert.equal(isVideoFileUrl("https://vimeo.com/76979871"), false);
    assert.equal(isVideoFileUrl("not a url"), false);
  });
});
