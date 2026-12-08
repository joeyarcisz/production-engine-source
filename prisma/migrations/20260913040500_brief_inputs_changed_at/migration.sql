-- Historical updatedAt values cannot distinguish producer edits from system writes.
ALTER TABLE "Brief" ADD COLUMN "inputsChangedAt" TIMESTAMP(3);
