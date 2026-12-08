import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cleanSiteName,
  extractBrandFromHtml,
  normalizeHex,
} from "../../lib/website-brand-extract";
import { safePublicFetch, UnsafeUrlError } from "../../lib/safe-public-fetch";
import { normalizeWebsiteInput } from "../../lib/website-brand-import";

const PAGE = `<!doctype html><html><head>
<title>Home | ArchesMedia</title>
<meta property="og:site_name" content="ArchesMedia">
<meta name="theme-color" content="#1A8">
<meta property="og:image" content="/og/hero.jpg">
<link rel="icon" href="/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<link rel="manifest" href="/site.webmanifest">
</head><body><img class="site-logo" src="https://cdn.example.com/logo.svg" alt="ArchesMedia"></body></html>`;

describe("website brand extraction", () => {
  it("reads name, theme color, manifest and ranked logo candidates", () => {
    const brand = extractBrandFromHtml(PAGE, "https://archesmedia.com/");
    assert.equal(brand.companyName, "ArchesMedia");
    assert.equal(brand.themeColor, "#11aa88");
    assert.equal(brand.manifestUrl, "https://archesmedia.com/site.webmanifest");
    assert.deepEqual(
      brand.logoCandidates.map((c) => c.source),
      ["apple-touch-icon", "img-logo", "icon", "og-image"],
    );
    assert.equal(brand.logoCandidates[0].url, "https://archesmedia.com/apple-touch-icon.png");
  });

  it("strips marketing tails from titles", () => {
    assert.equal(cleanSiteName("Home - Geared Like A Machine", "gearedlikeamachine.com"), "Geared Like A Machine");
    assert.equal(cleanSiteName("ArchesMedia | Video Production Denver", "archesmedia.com"), "ArchesMedia");
    assert.equal(cleanSiteName("", "x.com"), null);
  });

  it("ignores data: and javascript: logo sources", () => {
    const brand = extractBrandFromHtml(
      `<link rel="icon" href="data:image/png;base64,AAAA"><img alt="logo" src="javascript:alert(1)">`,
      "https://a.com/",
    );
    assert.equal(brand.logoCandidates.length, 0);
  });

  it("normalizes hex colors only", () => {
    assert.equal(normalizeHex("#ABC"), "#aabbcc");
    assert.equal(normalizeHex("red"), null);
  });
});

describe("website input and SSRF guard", () => {
  it("accepts a bare domain", () => {
    assert.equal(normalizeWebsiteInput("archesmedia.com"), "https://archesmedia.com/");
    assert.throws(() => normalizeWebsiteInput("localhost"));
  });

  for (const url of [
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/",
    "http://[::1]/",
    "file:///etc/passwd",
    "https://user:pw@example.com/",
  ]) {
    it(`refuses ${url}`, async () => {
      await assert.rejects(
        safePublicFetch(url, { accept: "*/*", maxBytes: 1024 }),
        UnsafeUrlError,
      );
    });
  }
});

describe("signup website and attribution", () => {
  const base = {
    email: "owner@example.com",
    companyName: "ArchesMedia",
    password: "correct horse battery",
    homeMarket: "Denver",
    ianaTimezone: "America/Denver",
  };

  it("normalizes a bare website and keeps a known answer", async () => {
    const { validateSignup } = await import("../../lib/signup/policy");
    const result = validateSignup(
      { ...base, companyWebsite: "archesmedia.com", heardAboutUs: "podcast" },
      { isBlockedEmail: () => false },
    );
    assert.ok(result.ok);
    assert.equal(result.value.companyWebsite, "https://archesmedia.com/");
    assert.equal(result.value.heardAboutUs, "podcast");
  });

  it("drops an unknown answer and refuses a malformed website", async () => {
    const { validateSignup } = await import("../../lib/signup/policy");
    const ok = validateSignup(
      { ...base, heardAboutUs: "<script>" },
      { isBlockedEmail: () => false },
    );
    assert.ok(ok.ok);
    assert.equal(ok.value.heardAboutUs, null);
    assert.equal(ok.value.companyWebsite, null);
    const bad = validateSignup(
      { ...base, companyWebsite: "not a site" },
      { isBlockedEmail: () => false },
    );
    assert.equal(bad.ok, false);
  });
});

describe("workspace logo store keys", () => {
  it("only maps well-formed logo files, so the public route reads nothing else", async () => {
    const { workspaceLogoKey } = await import("../../lib/workspace-logo-store");
    assert.equal(
      workspaceLogoKey("cmregowjo00006l8233s3o2v7", "logo-0123456789abcdef01234567.png"),
      "tenants/cmregowjo00006l8233s3o2v7/brand/logo-0123456789abcdef01234567.png",
    );
    assert.equal(workspaceLogoKey("cmregowjo00006l8233s3o2v7", "../intake/x.pdf"), null);
    assert.equal(workspaceLogoKey("../x", "logo-0123456789abcdef01234567.png"), null);
    assert.equal(workspaceLogoKey("cmregowjo00006l8233s3o2v7", "logo-zz.png"), null);
  });
});

describe("logo accent color", () => {
  function pixels(fill: [number, number, number], count: number) {
    const out: number[] = [];
    for (let i = 0; i < count; i += 1) out.push(...fill, 255);
    return out;
  }

  it("picks the brand color over a larger neutral shape", async () => {
    const { vividAccent } = await import("../../lib/website-brand-import");
    const logo = new Uint8Array([
      ...pixels([224, 224, 224], 400), // grey gear
      ...pixels([20, 20, 20], 200), // black ring
      ...pixels([200, 125, 58], 60), // orange play button
    ]);
    assert.equal(vividAccent(logo, 4), "#c87d3a");
  });

  it("returns null for a neutral-only logo", async () => {
    const { vividAccent } = await import("../../lib/website-brand-import");
    assert.equal(vividAccent(new Uint8Array(pixels([128, 128, 128], 500)), 4), null);
  });
});

describe("declared theme color", () => {
  it("ignores neutral theme colors so the logo accent wins", async () => {
    const { chromaticOrNull } = await import("../../lib/website-brand-import");
    assert.equal(chromaticOrNull("#e0e0e0"), null);
    assert.equal(chromaticOrNull("#0a0a0a"), null);
    assert.equal(chromaticOrNull("#ffffff"), null);
    assert.equal(chromaticOrNull("#11aa88"), "#11aa88");
  });
});

describe("muted house colors", () => {
  it("keeps a cream or stone declared color, drops pure white and black", async () => {
    const { notExtreme } = await import("../../lib/website-brand-import");
    assert.equal(notExtreme("#dcd6c8"), "#dcd6c8");
    assert.equal(notExtreme("#ffffff"), null);
    assert.equal(notExtreme("#09090b"), null);
  });
});

describe("brand surfaces helpers", () => {
  it("renders an escaped email header with logo and accent", async () => {
    const { renderEmailBrandHeader } = await import("../../lib/email-brand-header");
    const html = renderEmailBrandHeader({
      companyName: 'A&B "Films"',
      logoUrl: "https://example.com/logo.png",
      accentColor: "#c87c3a",
    });
    assert.match(html, /<img src="https:\/\/example.com\/logo.png" alt="A&amp;B &quot;Films&quot;"/);
    assert.match(html, /background:#c87c3a/);
    const plain = renderEmailBrandHeader({ companyName: "<x>", logoUrl: null, accentColor: null });
    assert.match(plain, /&lt;x&gt;/);
    assert.doesNotMatch(plain, /<img/);
  });

  it("titles a public page with the workspace, not the platform", async () => {
    const { brandPageMetadata } = await import("../../lib/tenant-branding");
    const meta = brandPageMetadata({ companyName: "ArchesMedia", logoUrl: "https://x.com/l.png" }, "Invoice");
    assert.equal(meta.title, "Invoice · ArchesMedia");
    assert.deepEqual(meta.openGraph.images, ["https://x.com/l.png"]);
  });
});
