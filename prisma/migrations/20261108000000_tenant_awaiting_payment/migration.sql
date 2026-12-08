-- Every new self-serve workspace is a paid account: it waits here, read-only,
-- until its first Stripe Checkout completes. Additive: no existing row changes.
ALTER TYPE "TenantStatus" ADD VALUE 'AWAITING_PAYMENT';
