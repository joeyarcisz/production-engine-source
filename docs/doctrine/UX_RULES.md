# UX Rules

> **Enforcement layer:** [`docs/architecture/NO-DASHBOARD-THEATER.md`](../architecture/NO-DASHBOARD-THEATER.md)
> Rules 1 to 7 are the binary pass/fail mechanics that enforce the
> anti-dashboard principles below. Read it before generating any
> tenant-workspace UI.

## Job Of This File

Use this file for cognitive load, direct access, usability, and anti-dashboard
constraints.

## Core UX Principles

The interface should help each tenant's operators work faster with less
cognitive load.

Production Engine should pursue maximum AI capability with minimum interface
friction. The AI layer may be deeply powerful, but the visible interface should
remain calm, direct, operational, predictable, and low-friction.

The system should prioritize:
- low cognitive load
- clear navigation
- fast access to the thing the user is looking for
- usability
- fast decision-making without overwhelm

The system should avoid:
- unnecessary UI layers
- oversized interface sections
- artificial prioritization systems
- fake action panels
- dashboard-heavy layouts
- workflow theater
- excessive visual weight
- hiding real functionality behind abstractions
- generic SaaS productivity patterns

---

## Navigation Priority

Users should be able to reach real functionality quickly without passing through
unnecessary dashboards, summaries, assistant layers, recommendation systems, or
abstract workflow systems.

Real functionality means:
- actual editable records
- actual workflows
- actual production objects
- actual financial tools
- actual project tools
- schedules, budgets, crew, cast, locations, documents, files, approvals, and
  delivery workflows

Not:
- summaries
- previews
- analytics layers
- recommendation systems
- intermediary dashboards
- workflow narration
- AI-mediated navigation

---

## Interface Restraint

Do not add interface sections unless they provide clear operational value.

Avoid:
- filler UI
- decorative analytics
- placeholder widgets
- oversized summaries
- passive information blocks
- unnecessary status systems

---

## Cognitive Load Reduction

Reduce the amount of simultaneously visible information.

Prefer:
- smaller focused interfaces
- readable tables
- clear page hierarchy
- secondary information visually minimized unless needed
- direct actions
- simpler layouts
- zero competing sections

Do not overwhelm users with:
- stacked cards
- excessive metrics
- repeated information
- multi-column dashboard density
- excessive warnings
- excessive recommendations

---

## Speed

Optimize for fewer clicks to reach real functionality.

Avoid routing users through unnecessary intermediary screens.

---

## Anti-Dashboard Doctrine

Avoid:
- stacked dashboard sections
- giant analytics surfaces
- passive operational summaries
- excessive KPI systems
- giant card grids
- productivity-style widgets
- split-attention interfaces

The system should feel operational, not analytical.

---

## Workflow Constraints

Do not create:
- artificial workflow systems
- forced progression systems
- unnecessary task orchestration
- next-step logic
- fake operational guidance
- "smart" workflow layers

The system should support production work without forcing users into rigid
operational flows.

AI may deeply power scope generation, estimating, retrieval, memory, operational
reasoning, and production support. That intelligence should reduce burden through
useful results, not by turning normal workflows into assistant-driven ceremony.

---

## Interface Behavior

The interface should:
- remain calm
- remain lightweight
- remain direct
- expose real functionality clearly
- avoid visual overload

The interface should not:
- compete for user attention
- behave like a productivity app
- behave like a startup SaaS dashboard
- constantly explain itself
- surface unnecessary operational pressure

---

## Anti-Regression Rules

Do not:
- add more dashboards to solve dashboard problems
- solve discoverability problems with summaries
- replace functionality with abstraction
- replace navigation with recommendation systems
- hide direct tools behind AI guidance
- create fake action areas
- create UI that looks interactive but is not operational
- create giant informational surfaces that slow users down
- expose excessive simultaneous information

When in doubt:
- reduce
- simplify
- remove
- collapse
- minimize
- expose the real tool directly
