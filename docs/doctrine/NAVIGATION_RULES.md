# Navigation Rules

> **Enforcement layer:** [`docs/architecture/NO-DASHBOARD-THEATER.md`](../architecture/NO-DASHBOARD-THEATER.md)
> Rule 4 (sidebar entries are earned) is the binary check behind the sidebar
> constraints below.

## Navigation Philosophy

Navigation should prioritize direct access to real functionality without
navigating through unnecessary intermediary layers.

---

## Direct Access Rules

Do not bury real functionality behind:
- dashboards
- summary pages
- recommendation systems
- assistant layers
- analytics surfaces
- fake action cards
- excessive nested navigation

Avoid requiring users to:
- interpret summaries before acting
- navigate through workflow theater
- pass through multiple abstraction layers
- search for commonly used functionality

---

## Sidebar Rules

Avoid:
- excessive nesting
- constantly changing navigation
- collapsible maze structures
- overloaded menu systems
- duplicate destinations
- hidden critical functionality

Navigation should remain operational, not decorative.

---

## Route Structure

Avoid:
- deeply nested routes
- fragmented workflow paths
- unnecessary screen transitions
- routing users through intermediary overview pages

Prefer:
- direct record access
- direct editing access
- direct workflow access
- fewer navigation layers

---

## Tabs

Tabs should only be used when:
- information belongs to the same operational object
- users naturally switch between related operational contexts

Do not use tabs to:
- hide core functionality
- reduce visible clutter artificially
- split unrelated systems together
- simulate organization without improving usability

Avoid excessive tab counts.

---

## Modals and Drawers

Zero modals or drawers. Don't use them.

<!-- This rule is intentionally absolute. DESIGN_RULES.md carries a softer
     "avoid by default" framing with a lightweight-confirmation carve-out; this
     stricter rule wins on direct conflicts. -->

---

## Navigation Restraint

Do not create:
- navigation for decorative purposes
- abstract organizational layers
- excessive submenu systems
- duplicate workflow entry points
- giant overview screens that hide real tools

If a workflow needs constant explanation, the workflow itself should be
simplified.

---

## Search and Discoverability

Search should be available throughout the system.

Large operational datasets should support fast direct retrieval through search.

Search is critical for quickly accessing datasets.

Search should help users reach real functionality faster.

---

## Workspace Settings And Billing

Workspace settings, billing, and provider configuration are administrative
surfaces, not daily operational ones. They live in one predictable place
(`/app/settings`) reached from a single stable entry point.

They do not earn top-level sidebar entries per Rule 4, they do not interrupt
operational work, and they do not get mirrored into the workspace as banners,
nags, or upsell cards. A billing state that genuinely blocks work (a failed
payment that will suspend the workspace) is operational information and may
surface once, plainly, where the block occurs.

---

## Anti-Regression Rules

Do not:
- solve usability problems with more navigation
- solve discoverability problems with dashboards
- create "smart" navigation systems
- prioritize summaries over actions
- create homepage dependency
- route users through analytics before workflows

When in doubt:
- reduce navigation depth
- expose the real tool directly
- simplify paths
- reduce intermediary layers
