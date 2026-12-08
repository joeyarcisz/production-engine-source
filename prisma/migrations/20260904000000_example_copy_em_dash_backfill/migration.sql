-- The guided example still reads in em dashes in every workspace that already
-- existed.
--
-- #401 took the em dashes out of lib/example-project-seed.ts and #403 widened
-- the de-GLM gate to .ts so they cannot come back. Both act on the SOURCE, so
-- they only reach a workspace seeded after they merged. Ten strings a producer
-- reads are columns on rows that were written once, at signup, and nothing has
-- rewritten them since.
--
-- A reseed does not repair them either. Every one of these upserts re-asserts
-- structure on update (status, amounts, dates) and leaves the copy in `create`,
-- so it is only applied to a workspace that does not have the row yet. The one
-- exception is Project.name, which tests/platform/example-project-reseed-renames
-- .test.ts exists to keep in the update branch. The other nine were never
-- carried over, so `npm run seed:example-project` corrects the project title
-- and nothing else.
--
-- Data only. No schema change, no new column, nothing dropped.
--
-- Two guards on every statement, because this rewrites text a producer can see:
--
--   1. `id LIKE 'pe-example-%'` is the deterministic seed id (EXAMPLE_ID_PREFIX
--      in lib/example-project.ts). A row the producer created cannot carry it.
--   2. The old value has to still be exactly what the seed wrote. If anybody
--      edited the fixture, the equality fails and their text stands. That is
--      also what makes this safe to re-run.
--
-- Script.content is the one body rather than a label, so it replaces the single
-- offending phrase instead of the whole string, leaving any other edit in place.

UPDATE "Project" SET name = 'Northstar Launch Film: Guided Example'
 WHERE id LIKE 'pe-example-%' AND name = 'Northstar Launch Film ' || chr(8212) || ' Guided Example';

UPDATE "Project" SET notes = 'TRAINING PROJECT: all people, companies, rates, documents, and events are fictional.'
 WHERE id LIKE 'pe-example-%' AND notes = 'TRAINING PROJECT ' || chr(8212) || ' all people, companies, rates, documents, and events are fictional.';

UPDATE "Treatment" SET title = 'Northstar: Human Energy'
 WHERE id LIKE 'pe-example-%' AND title = 'Northstar ' || chr(8212) || ' Human Energy';

UPDATE "Script" SET title = 'Northstar Launch Film, 60 seconds'
 WHERE id LIKE 'pe-example-%' AND title = 'Northstar Launch Film ' || chr(8212) || ' 60';

UPDATE "Script"
   SET content = replace(content, 'understandable' || chr(8212) || 'from installation', 'understandable, from installation')
 WHERE id LIKE 'pe-example-%' AND content LIKE '%understandable' || chr(8212) || 'from installation%';

UPDATE "ClientInvoice" SET memo = 'Training example, no payment due.'
 WHERE id LIKE 'pe-example-%' AND memo = 'Training example ' || chr(8212) || ' no payment due.';

UPDATE "ClientInvoiceLineItem" SET description = '50% production deposit, Northstar Launch Film'
 WHERE id LIKE 'pe-example-%' AND description = '50% production deposit ' || chr(8212) || ' Northstar Launch Film';

UPDATE "CalendarEvent" SET title = 'Northstar: Shoot Day 1'
 WHERE id LIKE 'pe-example-%' AND title = 'Northstar ' || chr(8212) || ' Shoot Day 1';

UPDATE "ScheduleDay" SET label = 'Day 1: Workshop + Product'
 WHERE id LIKE 'pe-example-%' AND label = 'Day 1 ' || chr(8212) || ' Workshop + Product';

UPDATE "ShotList" SET title = 'Day 1: Workshop Coverage'
 WHERE id LIKE 'pe-example-%' AND title = 'Day 1 ' || chr(8212) || ' Workshop Coverage';
