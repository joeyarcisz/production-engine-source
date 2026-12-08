-- Repair the Northstar example job's revenue ledger in workspaces that already
-- exist.
--
-- lib/example-jobs/northstar.ts wrote its "Final master approved" funding
-- milestone to RevenueLedgerEntry as `invoiced`. The same $81,000 balance is
-- billed by the client invoice EX-NS-002, which Project Financials reads from
-- ClientInvoice, so the balance was counted as invoiced twice. Approved
-- $162,000 less invoiced $243,000 put "Still Needs Billing: -$81,000.00" on the
-- Northstar Wrap page of every workspace.
--
-- The milestones API writes a new milestone as `expected` and only a trigger
-- writes `paid`; nothing writes a milestone as `invoiced`. The seed now writes
-- `expected`, matching the API and the Harbor Pine and Ridgeline examples, and
-- a reseed would rewrite the stage, but nothing reseeds an existing workspace on
-- its own. This does.
--
-- No schema change. Guarded by the deterministic example id, so a real ledger
-- row is never touched; by the exact old stage, so a repaired row is left alone;
-- and by the (tenant, source, stage) unique key, so it never collides with an
-- `expected` row the workspace already holds for the same milestone.

UPDATE "RevenueLedgerEntry" AS r
   SET "lifecycleStage" = 'expected'
 WHERE r.id LIKE 'pe-example-%ns-revenue-milestone'
   AND r."sourceType" = 'funding_milestone'
   AND r."lifecycleStage" = 'invoiced'
   AND NOT EXISTS (
     SELECT 1
       FROM "RevenueLedgerEntry" AS o
      WHERE o."tenantId" = r."tenantId"
        AND o."sourceType" = r."sourceType"
        AND o."sourceId" = r."sourceId"
        AND o."lifecycleStage" = 'expected'
   );
