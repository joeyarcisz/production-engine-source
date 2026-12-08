# Audit <!-- pragma: allowlist secret -->

Recurring pass. Run this before a marketing rewrite, after a feature page is added or deleted, and when Search Console reports a contradiction. <!-- pragma: allowlist secret -->

## Every pass <!-- pragma: allowlist secret -->

- [ ] `npm run test -- tests/platform/seo-program.test.ts tests/platform/structured-data-entity.test.ts tests/platform/llms-txt.test.ts tests/platform/homepage-callsheet-story.test.ts tests/platform/sitemap-agrees-with-robots.test.ts tests/platform/json-ld.test.ts tests/platform/public-page-metadata.test.ts` <!-- pragma: allowlist secret -->
- [ ] Homepage, layout, and `/features/call-sheet-software` still respect the CallSheet boundary. <!-- pragma: allowlist secret -->
- [ ] `/llms.txt` (local `GET`) matches `buildLlmsTxt()`. <!-- pragma: allowlist secret -->
- [ ] Organization + Person JSON-LD still carry the sameAs trio and no ratings. <!-- pragma: allowlist secret -->
- [ ] Sitemap URLs are still allowed by robots.txt. <!-- pragma: allowlist secret -->
- [ ] No new `<script type="application/ld+json">` skipped `serializeJsonLd`. <!-- pragma: allowlist secret -->
- [ ] `docs/seo/` topic files still exist and are not empty folders. <!-- pragma: allowlist secret -->
- [ ] No new competitor metric landed without a first-party citation in the page or this folder. <!-- pragma: allowlist secret -->

## Quarterly <!-- pragma: allowlist secret -->

- [ ] Re-read `/compare/studiobinder` against StudioBinder's current marketing. Update only what you can see. Concede anything they now own. <!-- pragma: allowlist secret -->
- [ ] Re-walk feature `proof` arrays against the tree. Delete or rewrite a page whose surfaces are gone. <!-- pragma: allowlist secret -->
- [ ] Confirm `callsheet.production-engine.com` still is not a host of this app (see [technical.md](technical.md)). If it becomes one, the 301 and the affiliate origin move together. <!-- pragma: allowlist secret -->
- [ ] Confirm GLM Rentals and DP Career Coach still have no official URL we forgot to add to `lib/entity.ts`. <!-- pragma: allowlist secret -->

## Do not "fix" by skipping <!-- pragma: allowlist secret -->

A test that needs a real multi-connection Postgres must fail loudly locally when that database is missing (`AGENTS.md`). Do not mark SEO tests skipped to go green. <!-- pragma: allowlist secret -->
