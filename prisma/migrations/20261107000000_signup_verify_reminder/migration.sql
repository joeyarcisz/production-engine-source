-- One reminder email, about a day after signup, to someone who asked for a
-- workspace and never confirmed the address (lib/signup/verify-reminder.ts).
-- Two nullable columns and an index, safe while the previous build is still
-- serving. No backfill on purpose: rows written before this shipped keep a
-- null verifyReminderDueAt, so the sweep never mails an old signup. Reminding
-- them is a separate, deliberate UPDATE that needs the owner's yes.

ALTER TABLE "SignupRequest" ADD COLUMN "verifyReminderDueAt" TIMESTAMP(3);
ALTER TABLE "SignupRequest" ADD COLUMN "verifyReminderSentAt" TIMESTAMP(3);

CREATE INDEX "SignupRequest_verifyReminderDueAt_idx" ON "SignupRequest"("verifyReminderDueAt");
