# Strategy <!-- pragma: allowlist secret -->

Entity and positioning for the crawlable site. Positioning essays live in `docs/gtm/01-thesis-and-positioning.md`. This file is the SEO checklist those essays have to survive. <!-- pragma: allowlist secret -->

## Entity (shipped) <!-- pragma: allowlist secret -->

- [x] Production Engine is the software studio **and** the bid-to-invoice OS built by Joey Arcisz / Geared Like A Machine. <!-- pragma: allowlist secret -->
- [x] That sentence is on `/` (provenance), in Organization JSON-LD, and in `/llms.txt`. Source: `lib/entity.ts`. <!-- pragma: allowlist secret -->
- [x] Products named without invented URLs: PE OS (this site), CallSheet (https://calltimes.app/), GLM Rentals, DP Career Coach. <!-- pragma: allowlist secret -->
- [x] sameAs cluster: gearedlikeamachine.com, joeyarcisz.com, calltimes.app. <!-- pragma: allowlist secret -->
- [x] Visible homepage link to CallSheet. No visible marketing link to gearedlikeamachine.com (runtime brands stay separate; sameAs is identity, not a CTA). <!-- pragma: allowlist secret -->

## PE / CallSheet story split (shipped) <!-- pragma: allowlist secret -->

- [x] PE OS keeps the producer-side shoot-day record on the job so rates and costs are the same rows. <!-- pragma: allowlist secret -->
- [x] Call sheets the crew confirms, including Sun Path, are CallSheet. <!-- pragma: allowlist secret -->
- [x] Homepage no longer says PE "sends the call sheet" or "Call sheets that build themselves." <!-- pragma: allowlist secret -->
- [x] `/features/call-sheet-software` states the same boundary in dek, capabilities, comparison, and FAQ. <!-- pragma: allowlist secret -->

## What we never claim <!-- pragma: allowlist secret -->

- [x] We do not claim PE is StudioBinder, or that PE has breakdown, stripboard, or sides. `/compare/studiobinder` opens with their ground. <!-- pragma: allowlist secret -->
- [x] We do not invent ratings, customer counts, "cited by N AI answers," or competitor weaknesses we have not verified first-party. <!-- pragma: allowlist secret -->
- [x] We do not treat `/llms.txt` or JSON-LD as a traffic forecast. <!-- pragma: allowlist secret -->
- [ ] Do not reintroduce "Sent with Production Engine" as a crew-confirm claim. That loop, if it returns, has to name CallSheet. <!-- pragma: allowlist secret -->

## Open strategy work <!-- pragma: allowlist secret -->

- [ ] Decide whether GLM Rentals and DP Career Coach get official URLs. Until they do, name them and stop. <!-- pragma: allowlist secret -->
- [ ] When CallSheet's own marketing site publishes a comparison or docs URL, add it to `lib/entity.ts` rather than hard-coding a second story on this site. <!-- pragma: allowlist secret -->
- [ ] Re-read `docs/gtm/DECISIONS.md` #4 (GLM-lineage voice) if a public page ever needs a visible gearedlikeamachine.com link. sameAs already covers identity. <!-- pragma: allowlist secret -->
