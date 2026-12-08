# Technical <!-- pragma: allowlist secret -->

Sitemap, robots, canonicals, schema, `/llms.txt`, and host behavior. If two files disagree about a URL, the crawl will believe the contradiction. <!-- pragma: allowlist secret -->

## Sitemap (shipped) <!-- pragma: allowlist secret -->

- [x] `app/sitemap.ts` lists `/`, `/pricing`, `/changelog`, `/request-access`, legal, `/features`, each feature, `/compare/studiobinder`, `/production-resources`, each guide. <!-- pragma: allowlist secret -->
- [x] Tenant `/blog/` and `/rentals/` URLs are appended hourly via `lib/public-sitemap.ts`. Marketing half still serves if that read fails. <!-- pragma: allowlist secret -->
- [x] `/estimator` is **not** in the sitemap (unlisted beta). <!-- pragma: allowlist secret -->
- [x] `tests/platform/sitemap-agrees-with-robots.test.ts` refuses a sitemap URL that robots.txt disallows. <!-- pragma: allowlist secret -->

## Robots (shipped) <!-- pragma: allowlist secret -->

- [x] `app/robots.ts` reads `MARKETING_INDEXABLE` from `lib/seo.ts`, the same switch as page-level robots. <!-- pragma: allowlist secret -->
- [x] Always-disallowed: `/api/`, `/app/`, token share routes (`/cs/`, `/tcs/`, `/sds/`, `/e/`, `/d/`, …), `/estimator`, auth. <!-- pragma: allowlist secret -->
- [x] `/production-resources/`, `/blog/`, `/rentals/` stay allowed even if marketing is gated. <!-- pragma: allowlist secret -->
- [x] Host + sitemap fields point at production-engine.com. <!-- pragma: allowlist secret -->

## Canonicals (shipped) <!-- pragma: allowlist secret -->

- [x] `buildPageMetadata({ path })` emits an absolute canonical. <!-- pragma: allowlist secret -->
- [x] Feature and resource pages use `featureCanonical` / `resourceCanonical`. <!-- pragma: allowlist secret -->
- [x] Homepage sets `alternates.canonical` to the site origin. <!-- pragma: allowlist secret -->

## Schema (shipped) <!-- pragma: allowlist secret -->

- [x] Organization + Person JSON-LD on `/`, with sameAs to gearedlikeamachine.com, joeyarcisz.com, calltimes.app. Builders: `lib/structured-data.ts`. <!-- pragma: allowlist secret -->
- [x] WebSite, SoftwareApplication (+ catalog offers), FAQPage on `/`. <!-- pragma: allowlist secret -->
- [x] FAQ + Breadcrumb on feature and compare pages; ItemList on `/features`. <!-- pragma: allowlist secret -->
- [x] All `<script type="application/ld+json">` blocks go through `serializeJsonLd` (`tests/platform/json-ld.test.ts`). <!-- pragma: allowlist secret -->
- [x] Schema does not invent ratings, review counts, or competitor claims. <!-- pragma: allowlist secret -->

## `/llms.txt` (shipped) <!-- pragma: allowlist secret -->

- [x] `GET /llms.txt` from `app/llms.txt/route.ts`, body from `lib/llms-txt.ts` / `lib/entity.ts`. <!-- pragma: allowlist secret -->
- [x] Names the studio + OS entity, the four products, the CallSheet boundary, and the StudioBinder boundary. <!-- pragma: allowlist secret -->
- [x] Does not invent URLs for GLM Rentals or DP Career Coach. <!-- pragma: allowlist secret -->

`docs/gtm/08-metrics-and-stack.md` previously said skip `llms.txt` as a ranking play. That evidence still stands. This file exists for entity grounding, not because Google ranks it. <!-- pragma: allowlist secret -->

## Host redirects: CallSheet (verified, not configured) <!-- pragma: allowlist secret -->

Verified 2026-08-24 against this repo: <!-- pragma: allowlist secret -->

- [x] `next.config.ts` has no `has: [{ type: "host", … }]` rules and no `callsheet.` host matcher. <!-- pragma: allowlist secret -->
- [x] `vercel.json` has no domain list and no host redirect. <!-- pragma: allowlist secret -->
- [x] `proxy.ts` does not branch on hostname. <!-- pragma: allowlist secret -->
- [x] `callsheet.production-engine.com` appears only as CallSheet's affiliate API origin (`lib/callsheet-affiliate-admin.ts`, `CALLSHEET_AFFILIATE_API_ORIGIN` in the affiliate spec). That is the **other** product calling this one. <!-- pragma: allowlist secret -->

Because the host is not configured on this Next/Vercel app, this repo does **not** add a path-preserving 301 to https://calltimes.app. A PE-side 301 would never fire unless DNS/Vercel pointed that host here, and if it did, it would break the affiliate origin check that requires `https://callsheet.production-engine.com` exactly. <!-- pragma: allowlist secret -->

- [ ] If Vercel later attaches `callsheet.production-engine.com` to **this** project, add a path-preserving 301 (`/:path*` → `https://calltimes.app/:path*`) in `next.config.ts` **and** move the affiliate origin to calltimes.app in the same change. <!-- pragma: allowlist secret -->
- [ ] Until then, the 301 belongs on the project that actually serves that host (CallSheet), not here. <!-- pragma: allowlist secret -->

## Open technical work <!-- pragma: allowlist secret -->

- [ ] Add `/llms.txt` to any operator runbook that already lists sitemap.xml / robots.txt. <!-- pragma: allowlist secret -->
- [ ] If Search Console reports a host mismatch on callsheet.production-engine.com, treat that as a CallSheet-project ticket unless this repo gains the host. <!-- pragma: allowlist secret -->
