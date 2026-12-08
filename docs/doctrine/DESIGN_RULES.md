# Design Rules

> **Enforcement layer:** [`docs/architecture/NO-DASHBOARD-THEATER.md`](../architecture/NO-DASHBOARD-THEATER.md)
> Rules 1 to 7 are the binary pass/fail mechanics behind the restraint rules
> below.
>
> **Scope:** these rules govern the tenant workspace and other operator
> surfaces. The public marketing site, pricing page, and field guides are
> acquisition surfaces with a different job and are not governed here.

## Design Philosophy

Design should support operational usability.

Do not design for:
- visual spectacle
- startup SaaS aesthetics
- dashboard density
- decorative complexity

The interface should prioritize:
- usability
- restraint
- stability
- readability
- direct operational access

---

## Visual Restraint

Avoid:
- oversized UI sections
- giant headers
- giant hero areas
- giant analytics surfaces
- excessive visual hierarchy systems
- decorative gradients
- excessive accent colors
- unnecessary visual noise

Prefer:
- compact operational layouts
- restrained spacing
- visually calm interfaces
- focused sections
- predictable structure

---

## Card Usage

Avoid excessive card usage.

Do not:
- stack large cards vertically
- create dashboard-style card grids
- turn every section into a card
- create fake action cards
- create decorative metric cards

Cards should only exist when they improve operational usability.

Avoid:
- giant summary cards
- oversized informational cards
- passive status cards
- recommendation cards

---

## Layout Rules

Prefer:
- single-purpose screens
- focused operational layouts
- direct access patterns
- stable page structures

Avoid:
- split-attention layouts
- overly fragmented interfaces
- competing sections
- multi-column dashboard density
- interfaces trying to show everything simultaneously

The interface should not compete for user attention.

---

## Information Density

Do not expose unnecessary simultaneous information.

Prioritize:
- relevance
- focus
- operational usefulness

Secondary information should remain visually minimized unless needed.

Avoid:
- repeated information
- duplicate summaries
- excessive metadata
- giant overview systems
- unnecessary operational statistics

---

## Tables

Large operational datasets should primarily use:
- tables
- searchable systems
- direct record access

Tables should remain:
- readable
- operational
- fast to scan

Avoid:
- excessive decoration
- dashboard replacements for real datasets

Large operational systems do not need artificial visual complexity.

---

## Tenant Identity

A workspace carries its tenant's identity, not the platform's and not a
hardcoded one. Company name, legal name, logo, and accent color come from
`TenantConfig` (`companyName`, `legalName`, `logoUrl`, `primaryColor`). Dates and
times render in `TenantConfig.ianaTimezone`; money renders in
`TenantConfig.currency`; week boundaries follow `TenantConfig.weekStartsOn`.

Never write a company name, address, timezone, or currency as a literal in
product code. `scripts/check-de-glm.mjs` enforces the worst offenders, but the
rule is broader than the grep.

Tenant branding is applied with the same restraint as everything else: a logo in
the shell and an accent color, not a themed interface. The operator's data stays
the loudest thing on the page.

---

## Empty Space

Empty space is acceptable.

Do not attempt to fill empty space with:
- recommendations
- fake analytics
- onboarding systems
- assistant prompts
- placeholder content
- productivity theater

The interface should remain calm even when data volume is low.

Empty states should not be visible as special interface modes.

---

## Visual Priority Rules

Do not artificially elevate interface sections through:
- oversized containers
- excessive color
- giant typography
- excessive contrast
- decorative hierarchy systems

Importance should come from:
- operational relevance
- placement
- usability
- direct accessibility

not visual dramatization.

---

## Interaction Design

Interactions should remain:
- predictable
- stable
- lightweight
- operational

Avoid:
- excessive animations
- hidden interactions
- gesture-heavy systems
- novelty-driven UI behavior
- "smart" interaction systems

The interface should feel dependable, not experimental.

---

## Modals and Drawers

Avoid modals and drawers by default.

Do not use modals or drawers as primary workflow architecture.

Critical production workflows should exist as real navigable pages.

Do not place:
- editing-heavy workflows
- financial workflows
- production management workflows
- complex forms
- multi-step processes
- operationally critical systems

inside:
- modals
- drawers
- stacked overlays
- slide-over interfaces

<!-- The next sentence carves out a narrow exception for lightweight
     confirmation actions. NAVIGATION_RULES.md is stricter ("Zero modals or
     drawers"). Per the doctrine's stricter-wins principle, treat
     NAVIGATION_RULES as authoritative for modal/drawer decisions; this
     carve-out is preserved here per the do-not-delete rule. -->
Lightweight confirmations and small temporary actions are acceptable when they
simplify the interface without hiding functionality.

---

## Anti-Regression Rules

Do not:
- add UI weight to simulate sophistication
- create fake operational surfaces
- prioritize aesthetics over usability
- create interfaces that look interactive but are not functional
- solve operational problems with decorative UI

When in doubt:
- reduce
- simplify
- minimize
- expose the real tool directly
