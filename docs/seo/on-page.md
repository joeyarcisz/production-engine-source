# On-page <!-- pragma: allowlist secret -->

Titles, H1s, descriptions, and canonicals. Every public page should be able to answer "what is this URL for" in the first screen. <!-- pragma: allowlist secret -->

## Shared plumbing (shipped) <!-- pragma: allowlist secret -->

- [x] `lib/seo.ts` holds `SITE_URL`, `SITE_NAME`, `MARKETING_INDEXABLE`, `buildPageMetadata()`, and `marketingRobots()`. <!-- pragma: allowlist secret -->
- [x] Marketing/legal pages that use `buildPageMetadata()` get title, description, canonical, robots, Open Graph, and Twitter together. <!-- pragma: allowlist secret -->
- [x] `tests/platform/public-page-metadata.test.ts` fails a public page that inherits the homepage card by accident. <!-- pragma: allowlist secret -->

## Surface checklist <!-- pragma: allowlist secret -->

| URL | Title / H1 owned | Canonical | Notes | <!-- pragma: allowlist secret -->
|---|---|---|---| <!-- pragma: allowlist secret -->
| `/` | [x] Bid-to-invoice H1 + category line | [x] `https://production-engine.com` | Softened 2026-08-24 so it does not claim crew-confirm | <!-- pragma: allowlist secret -->
| `/features` | [x] Hub | [x] `/features` | ItemList JSON-LD | <!-- pragma: allowlist secret -->
| `/features/[slug]` | [x] Per capability | [x] `featureCanonical()` | Proof list is the honesty gate | <!-- pragma: allowlist secret -->
| `/compare/studiobinder` | [x] Honest comparison | [x] page metadata | StudioBinder owns breakdown / stripboard / sides | <!-- pragma: allowlist secret -->
| `/pricing` | [x] Catalog-backed | [x] `/pricing` | Offer schema mirrors `PUBLIC_PLANS` | <!-- pragma: allowlist secret -->
| `/production-resources` + 16 guides | [x] | [x] `resourceCanonical()` | Indexed even if marketing gate flips | <!-- pragma: allowlist secret -->
| `/changelog`, `/request-access`, legal | [x] | [x] via `buildPageMetadata` | Legal placeholders are a launch guard | <!-- pragma: allowlist secret -->
| `/estimator` | [x] | n/a for search | Unlisted `noindex` on purpose | <!-- pragma: allowlist secret -->
| `/blog/[tenant]/[slug]`, `/rentals/[tenant]/[slug]` | [x] tenant-owned | [x] | Not the marketing gate's business | <!-- pragma: allowlist secret -->

## On-page rules <!-- pragma: allowlist secret -->

- [x] One H1 per marketing page. Homepage H1 is the wordmark plus the category term, not the brand name alone. <!-- pragma: allowlist secret -->
- [x] Feature pages cite implementing routes. If a citation dies, rewrite or delete the page. <!-- pragma: allowlist secret -->
- [x] Homepage and root layout no longer say "send call sheets." <!-- pragma: allowlist secret -->
- [ ] Audit `/production-resources/*` intros for leftover "PE sends the call sheet" language if any guide is rewritten. <!-- pragma: allowlist secret -->
- [ ] Keep compare/alternative pages free of invented competitor metrics. Quote first-party pages or omit the number. <!-- pragma: allowlist secret -->

## Copy that is not allowed back onto `/` <!-- pragma: allowlist secret -->

- "sends the call sheet" <!-- pragma: allowlist secret -->
- "Call sheets that build themselves" <!-- pragma: allowlist secret -->
- "the sheet the crew shows up on" as a PE claim <!-- pragma: allowlist secret -->
