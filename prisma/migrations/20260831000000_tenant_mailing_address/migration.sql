-- The postal address a workspace prints in the footer of bulk email.
--
-- POST /api/blog/notify broadcasts a published post to every contact carrying
-- `blogSubscriber`, which is commercial email. CAN-SPAM requires a valid
-- physical address on it, and PE had nowhere to keep one. Nullable and with no
-- backfill: an existing workspace has not set one yet, and the notify route
-- refuses to send rather than inventing an address on its behalf.
ALTER TABLE "TenantConfig" ADD COLUMN "mailingAddress" TEXT;
