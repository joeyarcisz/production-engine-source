-- Founding 100 referrals: when a referral's free month was granted or found not owed.
ALTER TABLE "SignupRequest" ADD COLUMN "rewardSettledAt" TIMESTAMP(3);

-- Every referral consumed before this column existed was settled at signup by
-- the code of that time, so the nightly pass must not grant it again.
UPDATE "SignupRequest"
SET "rewardSettledAt" = "consumedAt"
WHERE "referrerSlug" IS NOT NULL AND "createdTenantId" IS NOT NULL;
