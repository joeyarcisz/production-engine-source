# Production Engine SEO program <!-- pragma: allowlist secret -->

Living checklist for [production-engine.com](https://production-engine.com). This folder is the working program, not a strategy essay. Each topic file inventories what the repo already ships, what is still open, and the honesty rules that keep the public site from inventing claims. <!-- pragma: allowlist secret -->

GTM research in `docs/gtm/` remains the source for launch sequencing and channel tactics. This pack owns the crawlable surface: entity, on-page, technical plumbing, SaaS page types, AI/AEO grounding, measurement, audit cadence, and growth loops that SEO can actually use. <!-- pragma: allowlist secret -->

## Topic tree <!-- pragma: allowlist secret -->

| Topic | File | What it holds | <!-- pragma: allowlist secret -->
|---|---|---| <!-- pragma: allowlist secret -->
| Strategy | [strategy.md](strategy.md) | Entity, PE / CallSheet split, what we never claim | <!-- pragma: allowlist secret -->
| On-page | [on-page.md](on-page.md) | Titles, H1s, meta, canonicals per public surface | <!-- pragma: allowlist secret -->
| Content | [content.md](content.md) | Clusters already shipped; question-shaped twins still open | <!-- pragma: allowlist secret -->
| Technical | [technical.md](technical.md) | Sitemap, robots, canonicals, schema, `/llms.txt`, host redirects | <!-- pragma: allowlist secret -->
| SaaS SEO | [saas-seo.md](saas-seo.md) | Feature / use-case / compare / alternative inventory | <!-- pragma: allowlist secret -->
| AI SEO / AEO / GEO | [ai-seo.md](ai-seo.md) | Entity file, schema, page-shape for answer engines | <!-- pragma: allowlist secret -->
| Analytics | [analytics.md](analytics.md) | PostHog, IndexNow, Search Console, scorecard | <!-- pragma: allowlist secret -->
| Audit | [audit.md](audit.md) | Recurring pass against this tree | <!-- pragma: allowlist secret -->
| Growth | [growth.md](growth.md) | Internal links, loops, directories, no invented lift | <!-- pragma: allowlist secret -->

## How to keep it living <!-- pragma: allowlist secret -->

1. When a public URL ships, is rewritten, or is removed, tick or untick the matching row in the topic file that owns it. <!-- pragma: allowlist secret -->
2. When a claim cannot be cited to a route or a named product URL, delete the claim. Do not park it as "roadmap SEO." <!-- pragma: allowlist secret -->
3. Do not add empty folders. A topic without work still needs its checklist file so the tree stays complete. <!-- pragma: allowlist secret -->
4. `lib/entity.ts` is the single mutable surface for identity facts used by `/llms.txt` and Organization + Person JSON-LD. Edit that file, then the consumers. <!-- pragma: allowlist secret -->

## Honesty rules (every topic inherits these) <!-- pragma: allowlist secret -->

- Do not invent competitor claims or metrics. <!-- pragma: allowlist secret -->
- Call sheets the crew confirms are CallSheet at https://calltimes.app/, not Production Engine. <!-- pragma: allowlist secret -->
- Production Engine is not StudioBinder. They own breakdown, stripboard, and sides. <!-- pragma: allowlist secret -->
- Schema describes what the page already says. It is not a second channel for claims. <!-- pragma: allowlist secret -->
- `/llms.txt` is entity grounding. It is not a ranking lever, and it does not get miracle-citation language. <!-- pragma: allowlist secret -->
