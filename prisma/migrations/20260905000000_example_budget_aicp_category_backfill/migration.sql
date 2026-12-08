-- Repair the guided example's budget in workspaces that already exist.
--
-- BudgetLineItem.category is an AICP rollup code, not a name. Every surface
-- that reads a budget groups by AICP_CATEGORIES and filters
-- `item.category === cat.code`: the producer's Budget tab, budgetSummary, and
-- buildSharedBudgetView behind the client's share link. A row whose category is
-- not one of those codes belongs to no section and is counted in no total.
--
-- lib/example-project-seed.ts wrote readable names ("Production Labor",
-- "Equipment"), so the guided example's budget held $117,550 that no screen
-- would show: an empty Budget tab reading $0.00 next to a project header
-- reading $162,000, and a client share link reading "This budget has no line
-- items yet".
--
-- Correcting the seed only fixes workspaces created after it. The upsert now
-- re-asserts category on update, so the reseed script repairs a workspace that
-- runs it, but nothing reseeds an existing workspace on its own. This does.
--
-- No schema change. Every statement is guarded twice: the deterministic example
-- id, so a real budget line is never touched, and the exact old value, so a
-- workspace that was already repaired is left alone and a producer who
-- deliberately recategorised a line keeps their choice.

UPDATE "BudgetLineItem" SET category = 'B'
 WHERE id LIKE 'pe-example-%-budget-line-crew' AND category = 'Production Labor';

UPDATE "BudgetLineItem" SET category = 'G'
 WHERE id LIKE 'pe-example-%-budget-line-equipment' AND category = 'Equipment';

UPDATE "BudgetLineItem" SET category = 'F'
 WHERE id LIKE 'pe-example-%-budget-line-location' AND category = 'Locations';

UPDATE "BudgetLineItem" SET category = 'C'
 WHERE id LIKE 'pe-example-%-budget-line-talent' AND category = 'Talent';

UPDATE "BudgetLineItem" SET category = 'H'
 WHERE id LIKE 'pe-example-%-budget-line-post' AND category = 'Post Production';
