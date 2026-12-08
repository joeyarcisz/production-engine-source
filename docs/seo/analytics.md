# Analytics <!-- pragma: allowlist secret -->

Measurement for the public site. Product-funnel events stay in `docs/owned-distribution-system.md` and `docs/gtm/08-metrics-and-stack.md`. This file is the SEO-facing list. <!-- pragma: allowlist secret -->

## Shipped <!-- pragma: allowlist secret -->

- [x] PostHog via `/ingest` rewrite (`next.config.ts`). Off unless `NEXT_PUBLIC_POSTHOG_KEY` is set. <!-- pragma: allowlist secret -->
- [x] Growth events: `growth_landing_view`, `growth_cta_click`, estimator / access / demo handoffs. No autocapture, no replay unless separately enabled. <!-- pragma: allowlist secret -->
- [x] Vercel Analytics on the root layout. <!-- pragma: allowlist secret -->
- [x] IndexNow key file at `/63d2115bd689d3b08bddbb05c7794f85.txt`. Production `vercel-build` pings marketing sitemap URLs to api.indexnow.org (`scripts/ping-indexnow-after-build.ts`). `npm run indexnow:submit` remains the manual buyer-intent resource submission. <!-- pragma: allowlist secret -->
- [x] UTM capture into growth attribution (`lib/growth-attribution.ts`). <!-- pragma: allowlist secret -->

## Not invented here <!-- pragma: allowlist secret -->

- Do not add GA4 "for SEO." PostHog is the analytics decision in GTM 08. <!-- pragma: allowlist secret -->
- Do not publish impression, CTR, or AI-citation numbers we do not have in Search Console / PostHog. <!-- pragma: allowlist secret -->
- Do not treat IndexNow submission counts as rankings. <!-- pragma: allowlist secret -->

## Open <!-- pragma: allowlist secret -->

- [ ] Connect Google Search Console to production-engine.com and paste the property home into the operator runbook (do not commit a secret). <!-- pragma: allowlist secret -->
- [ ] Weekly: one Search Console query pass + the GTM 08 Friday scorecard. If a number takes more than a minute to find, fix the dashboard, not the ritual. <!-- pragma: allowlist secret -->
- [ ] When `/llms.txt` or schema changes ship, request indexing for `/` only, not a blast of every URL. <!-- pragma: allowlist secret -->
- [ ] Call-sheet-loop visits (`?from=cs`) in the GTM scorecard should be read as CallSheet → PE handoff, not as PE crew-confirm usage. <!-- pragma: allowlist secret -->
