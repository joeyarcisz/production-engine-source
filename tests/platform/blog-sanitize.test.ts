import assert from "node:assert/strict";
import test from "node:test";
import {
  blogIndexPath,
  blogPostPath,
  blogPostUrl,
} from "../../lib/blog-links";
import { sanitizePostHtml } from "../../lib/blog";

/**
 * BlogPost.contentHtml is written by a customer and rendered to the public web
 * on the platform's own origin, so these cases are the second layer of a
 * two-layer defense. The first is the nonce CSP that proxy.ts applies to /blog
 * (see isWorkspaceDocumentRequest), which is what actually stops an inline
 * script from executing. These assertions hold the hygiene pass honest, and
 * they are deliberately written as "the dangerous construct is gone" rather
 * than "the output equals this exact string", so a stricter implementation
 * still passes.
 */

const scriptBearing: Array<[string, string]> = [
  ["inline script", `<p>ok</p><script>alert(1)</script>`],
  ["script with attributes", `<script type="text/javascript" src="//evil">x</script>`],
  ["unterminated script", `<p>ok</p><script>alert(1)`],
  ["uppercase script", `<SCRIPT>alert(1)</SCRIPT>`],
  ["nested inside a stripped element", `<noscript><script>alert(1)</script></noscript>`],
  ["iframe", `<iframe src="https://evil.example"></iframe>`],
  ["object", `<object data="evil.swf"></object>`],
  ["embed", `<embed src="evil.swf">`],
  ["style element", `<style>body{background:url(javascript:alert(1))}</style>`],
  ["base tag", `<base href="https://evil.example/">`],
  ["form", `<form action="https://evil.example"><input name="a"></form>`],
];

for (const [name, input] of scriptBearing) {
  test(`sanitizePostHtml removes ${name}`, () => {
    const out = sanitizePostHtml(input).toLowerCase();
    for (const tag of [
      "<script",
      "<iframe",
      "<object",
      "<embed",
      "<style",
      "<base",
      "<form",
      "<noscript",
    ]) {
      assert.ok(!out.includes(tag), `${tag} survived in: ${out}`);
    }
  });
}

const eventHandlers: Array<[string, string]> = [
  ["double-quoted", `<img src="a.png" onerror="alert(1)">`],
  ["single-quoted", `<img src='a.png' onerror='alert(1)'>`],
  ["unquoted", `<img src=a.png onerror=alert(1)>`],
  ["spaced around equals", `<div onclick = "alert(1)">x</div>`],
  ["uppercase", `<div ONCLICK="alert(1)">x</div>`],
  ["on a link", `<a href="/x" onmouseover="alert(1)">x</a>`],
];

for (const [name, input] of eventHandlers) {
  test(`sanitizePostHtml removes an ${name} event handler`, () => {
    const out = sanitizePostHtml(input);
    assert.ok(!/\son[a-z]+\s*=/i.test(out), `handler survived in: ${out}`);
  });
}

const scriptUrls: Array<[string, string]> = [
  ["javascript: href", `<a href="javascript:alert(1)">x</a>`],
  ["javascript: href, single quotes", `<a href='javascript:alert(1)'>x</a>`],
  ["javascript: href, unquoted", `<a href=javascript:alert(1)>x</a>`],
  ["leading whitespace", `<a href=" javascript:alert(1)">x</a>`],
  ["uppercase scheme", `<a href="JAVASCRIPT:alert(1)">x</a>`],
  ["vbscript:", `<a href="vbscript:msgbox(1)">x</a>`],
  ["data: document", `<a href="data:text/html,<script>alert(1)</script>">x</a>`],
  ["data: image src", `<img src="data:image/svg+xml,<svg onload=alert(1)>">`],
  ["formaction", `<button formaction="javascript:alert(1)">x</button>`],
];

for (const [name, input] of scriptUrls) {
  test(`sanitizePostHtml removes a ${name}`, () => {
    const out = sanitizePostHtml(input);
    assert.ok(
      !/(javascript|vbscript|data)\s*:/i.test(out),
      `scheme survived in: ${out}`,
    );
  });
}

test("sanitizePostHtml keeps ordinary article markup intact", () => {
  const input = [
    "<h2>Budgeting a two-day shoot</h2>",
    "<p>The <strong>day rate</strong> is not the whole cost.</p>",
    '<ul><li>Crew</li><li>Gear</li></ul>',
    '<p><a href="/blog/glm/rates" title="rates">See the rate card</a></p>',
    '<figure><img src="https://cdn.example/a.jpg" alt="On set"></figure>',
    "<blockquote>Overtime is where margin goes.</blockquote>",
    "<table><tr><th>Role</th><td>1st AC</td></tr></table>",
  ].join("");
  assert.equal(sanitizePostHtml(input), input);
});

test("sanitizePostHtml leaves an empty body empty", () => {
  assert.equal(sanitizePostHtml(""), "");
});

test("blog paths carry the workspace and encode both segments", () => {
  assert.equal(blogIndexPath("glm"), "/blog/glm");
  assert.equal(blogPostPath("glm", "day-rates"), "/blog/glm/day-rates");
  assert.equal(
    blogPostPath("a b", "c/d"),
    "/blog/a%20b/c%2Fd",
    "a slug with a slash must not open a new path segment",
  );
});

test("blogPostUrl does not double the slash after the origin", () => {
  assert.equal(
    blogPostUrl("https://production-engine.com/", "glm", "day-rates"),
    "https://production-engine.com/blog/glm/day-rates",
  );
  assert.equal(
    blogPostUrl("https://production-engine.com", "glm", "day-rates"),
    "https://production-engine.com/blog/glm/day-rates",
  );
  assert.equal(
    blogPostUrl("", "glm", "day-rates"),
    "/blog/glm/day-rates",
    "an unconfigured site URL still yields a working in-app path",
  );
});
