export type MarketingBookingIntent = "demo" | "onboarding";

const BOOKING_URL_ENV: Record<MarketingBookingIntent, string> = {
  demo: "CAL_DEMO_BOOKING_URL",
  onboarding: "CAL_ONBOARDING_BOOKING_URL",
};

function isCalBookingHost(hostname: string): boolean {
  return hostname === "cal.com" || hostname.endsWith(".cal.com");
}

/**
 * Return the Cal.com event URL for a qualified marketing intake.
 *
 * URLs stay server-only until the intake has been persisted. Name and email
 * are then added as Cal-supported prefill parameters so the buyer does not
 * need to enter the same details twice.
 */
export function marketingBookingUrl({
  intent,
  name,
  email,
}: {
  intent: MarketingBookingIntent;
  name: string;
  email: string;
}): string | null {
  const configured = process.env[BOOKING_URL_ENV[intent]]?.trim();
  if (!configured) return null;

  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || !isCalBookingHost(url.hostname)) {
      return null;
    }

    url.searchParams.set("name", name);
    url.searchParams.set("email", email);
    url.searchParams.set("utm_source", "production-engine");
    url.searchParams.set("utm_medium", "intake");
    url.searchParams.set("utm_campaign", intent);
    return url.toString();
  } catch {
    return null;
  }
}
