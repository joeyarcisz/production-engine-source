---
title: No Dashboard Theater Rules
doctrine_type: enforcement
status: active
priority: critical
authority: hard rule, no exceptions without explicit approval from the product owner
applies_to: every session (human or agent) that touches tenant-workspace UI
applies_to_prompts: every prompt that generates, modifies, or reviews tenant-workspace UI
---

# Production Engine: No Dashboard Theater Rules

## What this document is

This is the enforcement layer for Production Engine's operational-clarity
principle. The general philosophy lives in
[FOUNDATIONAL_PRINCIPLES.md](../doctrine/FOUNDATIONAL_PRINCIPLES.md). The
specific, non-negotiable rules that enforce it live here.

Every session that touches tenant-workspace UI must read this document before
generating any UI code. Every prompt that asks for UI changes must encode these
rules in its non-negotiables.

The rules are written as hard checks. A UI that fails any check has failed the
rule. Cleanup is not optional.

Rules 1 to 7 are numbered permanently. Source comments across `app/app/**` cite
them by number. Do not renumber, reorder, or reuse a number.

## Where these rules apply

| Surface | Governed by |
| --- | --- |
| `/app/**` tenant workspace (contacts, estimates, projects, money, resources, documents, library, rentals, calendar, users, settings, billing, onboarding) | These rules, in full |
| `/platform` owner-only cross-tenant operations | These rules, with the operator-admin carve-out below |
| `/estimator` standalone estimator | These rules for the working surface; the produced estimate document is a client-facing artifact and follows the humanized-design doctrine instead |
| `/` marketing, `/pricing`, `/production-resources` | Not governed. These are acquisition surfaces with different jobs. Do not cite these rules to strip a marketing page. |

**Operator-admin carve-out.** `/platform` is a cross-tenant operations surface
whose entire job is comparison across tenants. Aggregate counts and health
metrics there are the operational answer, not theater, so Rules 3 and 4 do not
forbid them. Every other rule still applies: no future-phase copy, no sections
that exist only to describe themselves, defaults still start collapsed.

## The problem this document exists to prevent

LLMs have a strong bias toward "comprehensive" dashboard UIs because that is the
dominant pattern in their training data. Without explicit, mechanical
enforcement, model output drifts toward this pattern even when the operating
philosophy of the product explicitly forbids it.

The operator surfaces in this product have been built and rebuilt multiple times
to remove cards, sections, status tiles, and explanatory copy that were added by
AI systems against the documented doctrine. This document exists so that drift
stops happening.

## The rules

### Rule 1: Empty sections collapse to compact strips, never full cards

If a section on a page may have zero data at load time, that section must render
as a one-line collapsed strip when empty, not a full dashboard-card.

A compact strip:
- Is approximately 32 to 40 pixels tall
- Shows only the section title and a small muted indicator
- Has an expand affordance (chevron) the operator can click to see the
  empty-state copy if they want
- Is visually muted relative to populated cards so the operator's eye learns to
  skip it

A full dashboard-card:
- Renders when the section has real data
- Renders the populated content at full size with the normal treatment
- Never renders with placeholder text, zero-tiles, or "this becomes useful when
  X happens" copy as its primary content

This rule applies to every section component on every workspace page. No
exceptions.

### Rule 2: Explanatory copy about future phases never renders in the default view

Any text that describes what a section will do "in the future," "when X is
implemented," "in Phase Y," or "once data populates" is hidden from the default
render.

This copy is allowed to exist, but only inside the expandable region of a
collapsed strip. The operator can click to read it if they care. They almost
never will.

This means no paragraphs like:
- "Locked rates are financial truth. They are frozen at the lock event and only
  mutated via ChangeOrder."
- "Ledger is empty for this Person. Numbers populate as CommitmentLedgerEntry
  rows are written by the booking, invoicing, and payment surfaces (Phase 4+)."
- "Pattern emerges after 3+ paid projects."

These are documentation, not UI. They belong in the code as comments or in
markdown docs, not in the rendered page.

### Rule 3: Zero-value tiles do not render unless zero is operationally meaningful

A tile showing $0 / 0 / "not yet" / "no pattern" / "not stated" renders only when
zero is the answer to the operator's actual question.

"How much does this client owe us" can render $0 because $0 is meaningful
operational information.

"This client's projected lifetime value" cannot render "no pattern yet" because
the operator is not asking that question yet and the answer is noise.

The check: would an operator in this tenant's workspace today actually look at
this tile and use the information to make a decision? If no, the tile does not
render. The section it belongs to collapses to a strip until the data has
operational meaning.

### Rule 4: Sidebar entries are earned, not added

A sidebar entry exists if and only if it serves a cross-project decision that
operators make regularly.

A sidebar entry does not exist because:
- A feature is "important"
- A page exists and needs a link from somewhere
- Other admin products have an equivalent entry
- The taxonomy "feels complete" with it

Pages that are not cross-project decision surfaces are reached via project pages,
detail pages, or contextual links. They do not earn sidebar space.

### Rule 5: Default state is hidden, collapsed, or absent

For any new UI element being added, the default state of the element at first
load is hidden, collapsed, or not present at all unless there is a specific
reason to render it open.

Specific reasons that justify default-open:
- The element shows data the operator needs to see immediately to do their job
- The element is the primary action the operator came to the page to take
- The element is an input the operator is being asked to fill

If none of these apply, the element starts closed. The operator expands it when
they need it.

### Rule 6: No section renders solely to describe its own future

If a section's content is entirely descriptions of what it will do once it has
data, the section does not render. Period. Not collapsed, not expanded, not
present at all.

The operator does not need to see a Locked Engagements section on every Person
who has never had a locked engagement. They will see one when one exists. Until
then, the section does not appear on the page.

This is the strongest version of the rule. Most sections will not meet this bar
(they have at least some always-relevant content) and will use Rule 1 instead.
But sections that have nothing to say without data should simply not be on the
page.

### Rule 7: Explanatory documentation belongs in code, not UI

When a developer (or AI agent) wants to write down why a section exists, what it
will do later, or how it connects to other parts of the system, that
documentation goes in:

- Code comments in the section component
- The implementation notes file in `docs/architecture/`
- The spec document in `docs/architecture/`
- The component's JSDoc

It does not go in the JSX as rendered text. The operator is not reading the page
to learn about the architecture.

## How to apply these rules in a prompt

Every prompt that touches tenant-workspace UI must include a non-negotiable that
says, at minimum:

- This UI must follow the rules in `docs/architecture/NO-DASHBOARD-THEATER.md`.
- Sections that may be empty at load time render as compact strips per Rule 1,
  not full cards.
- Explanatory copy about future phases is hidden from the default view per
  Rule 2.
- Zero-value tiles render only when zero is operationally meaningful per Rule 3.
- New sidebar entries must justify themselves against Rule 4.
- Default state of new UI elements is hidden, collapsed, or absent per Rule 5.

Prompts that fail to include this paragraph are incomplete and must be revised
before being executed.

## How to verify after a UI build

Before considering a UI build complete, the verification step must include:

1. Load the affected pages with sparse data (for example, a Person with no
   operational evidence, or a freshly provisioned tenant that has just finished
   onboarding).
2. Scan every rendered card on the page.
3. For each card: does it show meaningful information right now? If no, it fails
   Rule 1 or Rule 6.
4. Scan every block of text on the page. For each block: is it describing real
   data, accepting input, or explaining a future feature? If the last, it fails
   Rule 2 or Rule 7.
5. Scan every tile or stat. For each: would an operator act on this number? If
   no, it fails Rule 3.

A build that fails any of these scans is incomplete.

The automated counterpart is `tests/e2e/sparse-data-ndt.spec.ts`, which asserts
the sparse-state behavior for Rules 1, 2, 3, 5, and 6 on the surfaces it covers.
A passing spec is not a substitute for the manual scan on surfaces it does not
cover.

## What counts as an exception

There are essentially no exceptions to these rules. The only legitimate case for
default-open empty content is when:

1. The empty state itself IS the call to action (for example, a "Set standing
   rate" button when no rate exists, because setting the rate is what the
   operator came to the page to do).
2. The product owner has explicitly approved the exception in the context of a
   specific page and a specific reason.

Exception 1 means the "empty state" is actually the entry point to a workflow.
That is fine. The button is the operational element, not the explanation.

Exception 2 requires a direct conversation, not an inference from training data.
"It seemed important to show this" is not approval. "The owner said this section
should always be visible because X" is approval.

If neither exception applies, the default-hidden or collapsed-strip rule applies.

## Why this document exists separately from the operational philosophy

[FOUNDATIONAL_PRINCIPLES.md](../doctrine/FOUNDATIONAL_PRINCIPLES.md) describes
the principles. This document describes the mechanics that enforce them.

The principles are paraphrasable and aspirational. The mechanics are hard checks
that produce a pass/fail answer.

If a UI build is reviewed against the principles, someone has to interpret
whether it violates them. Interpretation lets drift creep in.

If a UI build is reviewed against the mechanics, the check is binary. A full
empty card is a Rule 1 violation. Explanatory copy in the default render is a
Rule 2 violation. There is no interpretation. There is only "does the build pass
the check or not."

That clarity is the point.

## Final note

This document is the result of repeated drift on a documented hard rule. The rule
was always there. The mechanics were not.

Anyone (human or AI) who finds themselves arguing for why a particular case
should be an exception should first re-read the operational philosophy, then
re-read this document, then check with the product owner before making the
exception.

The default is the rule. The exception is the burden.
