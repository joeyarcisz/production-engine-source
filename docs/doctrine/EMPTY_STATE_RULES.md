# Empty State Rules

> **Enforcement layer:** [`docs/architecture/NO-DASHBOARD-THEATER.md`](../architecture/NO-DASHBOARD-THEATER.md)
> Rules 1 to 7 are the binary pass/fail mechanics that enforce the philosophy
> below. Read it before generating any tenant-workspace UI.

## Empty State Philosophy

Empty states should not be visible.

---

## Empty State Constraints

Do not create:
- oversized onboarding sections
- giant illustrations
- decorative empty dashboards
- fake analytics
- clutter

---

## Interface Weight

When no real data exists:
- reduce interface weight
- reduce visual noise
- reduce placeholder content
- reduce unnecessary structure

Prefer:
- direct creation actions
- direct operational entry points

Avoid:
- giant cards
- giant banners
- giant callout sections
- excessive empty widgets
- fake future-state previews

---

## Real Functionality Priority

Even in empty states, real functionality should remain accessible.

Users should still be able to:
- create records
- access tools
- navigate workflows
- reach operational systems directly

Do not hide functionality behind onboarding flows.

---

## New Tenants Are The Common Case

A freshly provisioned workspace is empty across every surface at once. That is
the normal first experience of this product, not a defect to paper over.

A getting-started or setup surface may exist, and it may be the one surface whose
whole job is the empty state. It earns that only by being a list of real actions
the operator can take right now (create the first project, add a person, connect
a provider, set the workspace timezone). It does not earn it by narrating what
the product will do later, by showing progress theater, or by blocking access to
the rest of the workspace.

Everywhere else, a new tenant sees the same calm collapsed surfaces an
established tenant sees when a section happens to be empty.

---

## Database-Oriented Sections

Large database sections may naturally contain:
- sparse states
- low-data states
- partially populated systems

Do not compensate for sparse data with:
- dashboard filler
- fake operational summaries
- placeholder metrics
- oversized empty UI structures

Allow operational systems to remain minimal until real data exists.

---

## Anti-Regression Rules

Do not:
- solve empty space with more UI
- create fake activity
- create fake operational intelligence
- create fake urgency
- create placeholder analytics
- create unnecessary onboarding systems

When in doubt:
- reduce
- simplify
- minimize
- expose the real action directly
