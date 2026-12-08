import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  countAuthoredFaqs,
  countInternalBlogLinks,
  derivedPostCounts,
  normalizeFaqs,
  postInputSchema,
  slugifyTitle,
} from "@/lib/blog-authoring";

/**
 * The blog had no front door. The manager listed posts, scored readiness, and
 * offered publish, unpublish, preview and delete over a BlogPost table that
 * nothing in the repository could write to: no create route, no script, no
 * seed. The table was empty in every tenant and could not stop being empty.
 * The donor authors posts as files under content/blog, which is fine when the
 * only author owns the repository and impossible for a paying workspace.
 */

test("a title becomes a URL", () => {
  assert.equal(slugifyTitle("Lighting a Night Exterior"), "lighting-a-night-exterior");
  assert.equal(slugifyTitle("  Trailing and   spaced  "), "trailing-and-spaced");
  assert.equal(slugifyTitle("What's in my 4-ton?"), "what-s-in-my-4-ton");
  assert.equal(slugifyTitle("Café Sessions"), "cafe-sessions");
});

test("a title with nothing usable in it produces no slug, rather than a bad one", () => {
  assert.equal(slugifyTitle("!!! ???"), "");
  assert.equal(slugifyTitle(""), "");
});

test("an unanswered question is not an FAQ", () => {
  const faqs = [
    { question: "How long is a shoot day?", answer: "Ten hours plus lunch." },
    { question: "What about overtime?", answer: "   " },
    { question: "", answer: "An answer with no question." },
  ];
  assert.equal(countAuthoredFaqs(faqs), 1);
  assert.deepEqual(normalizeFaqs(faqs), [
    { question: "How long is a shoot day?", answer: "Ten hours plus lunch." },
  ]);
});

test("junk in the FAQ field counts as zero rather than throwing", () => {
  for (const junk of [null, undefined, "not an array", 42, [null, 7, {}]]) {
    assert.equal(countAuthoredFaqs(junk), 0);
    assert.deepEqual(normalizeFaqs(junk), []);
  }
});

test("internal links are counted from hrefs, and a post does not link to itself", () => {
  const html = `
    <p>See <a href="/blog/geared-like-a-machine/lighting-a-night-exterior">this</a>
    and <a href="/blog/geared-like-a-machine/grip-truck-tour#gear">that</a>.</p>
    <p>Also <a href="/blog/geared-like-a-machine/this-post">this very post</a>
    and <a href="https://example.com/blog/geared-like-a-machine/elsewhere">offsite</a>.</p>
  `;
  assert.equal(countInternalBlogLinks(html, "this-post"), 2);
});

test("the same post linked twice counts once", () => {
  const html =
    '<a href="/blog/w/one">a</a><a href="/blog/w/one">b</a><a href="/blog/w/two">c</a>';
  assert.equal(countInternalBlogLinks(html, "self"), 2);
});

test("both readiness counts are derived from the post, not typed by the author", () => {
  const counts = derivedPostCounts({
    contentHtml: '<a href="/blog/w/other-post">other</a>',
    faqs: [{ question: "Q", answer: "A" }],
    slug: "this-post",
  });
  assert.deepEqual(counts, { faqCount: 1, internalLinkCount: 1 });
});

test("a post needs a title, an excerpt, a category and a body", () => {
  const complete = {
    title: "Lighting a Night Exterior",
    excerpt: "What it takes.",
    category: "Production",
    contentHtml: "<p>Body.</p>",
  };
  assert.equal(postInputSchema.safeParse(complete).success, true);
  for (const missing of Object.keys(complete)) {
    const partial = { ...complete, [missing]: "" };
    assert.equal(
      postInputSchema.safeParse(partial).success,
      false,
      `${missing} should be required`,
    );
  }
});

test("a slug the router cannot carry is rejected", () => {
  const base = {
    title: "T",
    excerpt: "E",
    category: "C",
    contentHtml: "<p>B</p>",
  };
  for (const slug of ["Has Spaces", "UPPER", "slash/es", "punc!"]) {
    assert.equal(
      postInputSchema.safeParse({ ...base, slug }).success,
      false,
      `${slug} should be rejected`,
    );
  }
  assert.equal(
    postInputSchema.safeParse({ ...base, slug: "fine-slug-9" }).success,
    true,
  );
});

test("a created post is a draft, and publishing stays on the action route", () => {
  const create = readFileSync("app/api/blog/posts/route.ts", "utf8");
  assert.match(create, /draft: true/, "a new post must not go straight to the public");
  assert.doesNotMatch(
    create,
    /publishedAt:/,
    "publishedAt has one writer, the publish action",
  );
});

test("editing cannot change the slug out from under a link already sent", () => {
  const edit = readFileSync("app/api/blog/posts/[slug]/route.ts", "utf8");
  assert.match(
    edit,
    /\.omit\(\{\s*slug:\s*true\s*\}\)/,
    "the edit shape must drop slug",
  );
});

test("an authored FAQ reaches a reader, and is marked up for search", () => {
  const page = readFileSync("app/blog/[tenant]/[slug]/page.tsx", "utf8");
  assert.match(page, /post\.faqs\.map/, "the FAQs must render on the page");
  assert.match(page, /"@type": "FAQPage"/, "and be marked up as FAQPage");
  assert.match(
    page,
    /post\.faqs\.length > 0/,
    "a post with no authored FAQs gets no section and no empty FAQPage",
  );
  const loader = readFileSync("lib/blog.ts", "utf8");
  assert.match(
    loader,
    /faqs: normalizeFaqs\(row\.faqJson\)/,
    "the public loader must carry FAQs through, or the page has nothing to render",
  );
});

test("FAQ text is rendered as text, not as HTML", () => {
  const page = readFileSync("app/blog/[tenant]/[slug]/page.tsx", "utf8");
  // The body is HTML on purpose and goes through sanitizePostHtml. The FAQ
  // fields are plain strings from the editor; rendering them as HTML would
  // hand an author an unsanitized second path onto a public page.
  const faqSection = page.slice(page.indexOf("blog-faq-heading"));
  const code = faqSection
    .slice(0, faqSection.indexOf("</section>"))
    // Drop JSX and block comments first. A comment explaining why the rendering
    // is safe is not the rendering, and matching it would fail the test on its
    // own explanation.
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /dangerouslySetInnerHTML/);
});

test("the editor offers every field the readiness meter scores", () => {
  const editor = readFileSync("components/admin/BlogPostEditor.tsx", "utf8");
  // readiness() in app/app/blog/page.tsx scores these five.
  for (const field of [
    "socialImage",
    "faqs",
    "distributionLinkedIn",
    "distributionTwitter",
    "distributionInstagram",
  ]) {
    assert.match(
      editor,
      new RegExp(field),
      `${field} is scored but cannot be set, so the score cannot be moved`,
    );
  }
});
