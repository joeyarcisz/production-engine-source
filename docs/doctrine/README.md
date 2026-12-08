# Design and UX doctrine

Read this before generating, modifying, or reviewing any tenant-workspace UI.
These are the written standards the code already cites. Source comments across
`app/app/**` reference the No-Dashboard-Theater rules by number.

## Read in this order

1. [FOUNDATIONAL_PRINCIPLES.md](FOUNDATIONAL_PRINCIPLES.md): why the product
   exists and what "calm operational software" means. Philosophy.
2. [`../architecture/NO-DASHBOARD-THEATER.md`](../architecture/NO-DASHBOARD-THEATER.md):
   Rules 1 to 7, the binary pass/fail mechanics. **This is the enforcement
   layer and it is the one to read if you only read one.**
3. [UX_RULES.md](UX_RULES.md): cognitive load, direct access, anti-dashboard.
4. [NAVIGATION_RULES.md](NAVIGATION_RULES.md): direct access, sidebar, routes,
   tabs, and the absolute no-modals rule.
5. [EMPTY_STATE_RULES.md](EMPTY_STATE_RULES.md): sparse and new-tenant states.
6. [DESIGN_RULES.md](DESIGN_RULES.md): visual restraint, cards, tables,
   density, tenant identity.

## Which surfaces these govern

| Surface | Governed |
| --- | --- |
| `/app/**` tenant workspace, including settings, billing, and onboarding | Yes, in full |
| `/platform` owner-only cross-tenant operations | Yes, with the operator-admin carve-out in NO-DASHBOARD-THEATER |
| `/estimator` working surface | Yes. The produced estimate document is client-facing and follows humanized-design instead |
| `/`, `/pricing`, `/production-resources` | No. Acquisition surfaces with a different job |

## Conflict resolution

The stricter rule wins. Two known conflicts are already resolved in the text:

- **Modals and drawers.** NAVIGATION_RULES ("zero modals or drawers") beats
  DESIGN_RULES ("avoid by default", with a lightweight-confirmation carve-out).
- **Principles vs mechanics.** When a principle could be read either way,
  NO-DASHBOARD-THEATER's binary check decides. Interpretation is how drift gets
  in.

## Provenance

These documents are ported and de-branded from a donor single-company admin
system, then adapted for a multi-tenant product. The port ruling per file is in
[03-PORT-MAP-AND-DE-GLM.md](../build-package-v2/03-PORT-MAP-AND-DE-GLM.md) §8.
Rule numbering in NO-DASHBOARD-THEATER is frozen because code comments cite it.
