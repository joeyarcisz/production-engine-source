#!/usr/bin/env node

const REQUIRED_BOOKING_URLS = [
  "CAL_DEMO_BOOKING_URL",
  "CAL_ONBOARDING_BOOKING_URL",
];

function validCalUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "cal.com" || url.hostname.endsWith(".cal.com"))
    );
  } catch {
    return false;
  }
}

if (process.env.VERCEL_ENV !== "production") {
  console.log("Booking config check skipped outside Vercel production.");
  process.exit(0);
}

const invalid = REQUIRED_BOOKING_URLS.filter(
  (name) => !validCalUrl(process.env[name]?.trim() ?? ""),
);

if (invalid.length > 0) {
  console.error(
    `Production booking configuration is missing or invalid: ${invalid.join(", ")}`,
  );
  process.exit(1);
}

console.log("Production Cal.com booking configuration is present and valid.");
