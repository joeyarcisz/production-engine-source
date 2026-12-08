import Stripe from "stripe";

export class BillingConfigurationError extends Error {
  readonly httpStatus = 503;

  constructor(message: string) {
    super(message);
    this.name = "BillingConfigurationError";
  }
}

let stripeClient: Stripe | undefined;

export function getStripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new BillingConfigurationError("Stripe billing is not configured.");
  }
  stripeClient ??= new Stripe(key, {
    appInfo: { name: "Production Engine", version: "0.1.0" },
    typescript: true,
  });
  return stripeClient;
}

export function getBillingAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const candidate = configured || (vercelProduction ? `https://${vercelProduction}` : "");
  if (!candidate) {
    if (process.env.NODE_ENV !== "production") return "http://localhost:3000";
    throw new BillingConfigurationError("NEXT_PUBLIC_APP_URL is required for billing redirects.");
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new BillingConfigurationError("NEXT_PUBLIC_APP_URL must be an absolute URL.");
  }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new BillingConfigurationError("NEXT_PUBLIC_APP_URL must use HTTPS in production.");
  }
  return url.origin;
}

export function resetStripeClientForTests(): void {
  stripeClient = undefined;
}
