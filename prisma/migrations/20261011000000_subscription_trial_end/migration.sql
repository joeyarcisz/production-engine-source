-- End of a Stripe subscription's own trial while it is trialing. Keeps a plan
-- chosen during the free trial in the capped AI trial bucket until it is paid.
ALTER TABLE "Tenant" ADD COLUMN "subscriptionTrialEnd" TIMESTAMP(3);
