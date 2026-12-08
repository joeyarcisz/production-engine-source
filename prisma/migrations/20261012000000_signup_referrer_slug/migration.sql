-- Founding 100 referrals: the slug of the workspace whose link brought a signup.
ALTER TABLE "SignupRequest" ADD COLUMN "referrerSlug" TEXT;
