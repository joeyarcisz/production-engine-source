# Clone-note closeout ledger

This is the executable accounting ledger for residual donor seams after Modules 1–10. `npm run check:clone-notes` fails if a file containing `CLONE-NOTE` is absent from this table or if a stale table entry remains. Categories are deliberately narrow:

- `GATED_EXTERNAL`: needs credentials, a provider, an external tenant connection, or an explicitly authorized send/export. The local product degrades safely.
- `OUT_OF_SCOPE`: excluded by the V1 master spec, including assistant/model calls, traffic, portals, sales automation, approval chains, and desktop-only behavior.
- `INTENTIONAL_SEAM`: documented donor-to-twin compatibility mapping or historical explanation; the current local path is implemented and tested.

No item below authorizes an external call, deploy, send, or provider activation.

| File | Category | Disposition |
| --- | --- | --- |
| `app/estimate/[token]/page.tsx` | OUT_OF_SCOPE | The donor's legal-copy module is absent, so the page omits it rather than inventing it. The shoot-window half of this entry was withdrawn on 2026-07-31: it claimed the Estimate model carried neither `shootStartDate` nor `shootEndDate`, and the Prisma schema declares both, populated by the scope-engine handoff and by duplicate. The window now renders, and check:clone-notes now fails any note that denies a column the schema declares. |
| `lib/document-share.ts` | INTENTIONAL_SEAM | Share decisions, kept pure so the DRAFT to SENT rule is testable without a database. The gate this row used to carry was withdrawn on 2026-08-13: it said outbound tenant email was disabled pending provider configuration, and `TenantConfig.resendSenderEmail` / `bccEmail` had existed for months with roughly twenty routes sending through them. Sharing a document for signature was the one external thing the product would not do, on the strength of a reason that had stopped being true. It sends now, and the route no longer carries a CLONE-NOTE. The DRAFT to SENT transition stays ungated on the email so a copied link is live either way. |
| `lib/project-file-share.ts` | INTENTIONAL_SEAM | Lifecycle rules for the no-login project-file link, kept pure so expiry and revocation are testable without a database or a blob store. The donor's link is the file's own cuid, which appears in admin URLs, cannot expire, and cannot be revoked; the twin mints a token instead and mirrors `CompanyDocumentShare`. This row replaces the one on `.../files/[fileId]/content/route.ts`, withdrawn on 2026-08-13: that note said the twin had no sanctioned tenant-resolution crossing for `ProjectFile`, which was true when written and then stayed on the file as the reason nobody built one. `resolveProjectFileShareToken` is the crossing, `app/f/[token]` is the surface, and the proxy route stays session-gated because in-app preview and download is all it was ever for. |
| `app/api/blog/social/[platform]/route.ts` | GATED_EXTERNAL | Social publishing requires tenant-owned provider credentials. |
| `app/api/blog/social/twitter/bulk/route.ts` | GATED_EXTERNAL | Bulk X publishing requires tenant-owned provider credentials. |
| `app/api/production/calendar/events/route.ts` | GATED_EXTERNAL | Google Calendar federation is provider-gated; native calendar remains live. |
| `app/api/production/callsheets/[id]/hospital/route.ts` | GATED_EXTERNAL | Places lookup requires a tenant/provider key. |
| `app/api/production/projects/[id]/files/[fileId]/route.ts` | INTENTIONAL_SEAM | Donor DELETE (blob plus row) and donor PATCH (proposal source/asset directives). Recategorised on 2026-08-13: the row said "blob mutation requires storage credentials", and the note it was accounting for said something else entirely, that PATCH was trimmed and Next returned 405 until module 6 landed. Module 6 landed. `PATCH` is exported, the Files tab calls it, and the proposal route renders from it. `check:clone-notes` now fails any note that says a handler is trimmed while the file exports it. |
| `app/api/screenshot/[slug]/route.ts` | GATED_EXTERNAL | Interactive social-image rendering requires the external Chromium pack. |
| `components/admin/LocalResourceLink.tsx` | OUT_OF_SCOPE | Desktop reveal-in-Finder behavior is not a web SaaS feature. |
