"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { captureSessionAttribution } from "@/lib/analytics-utm";
import { captureBrowserEvent, ensureBrowserAnalytics } from "@/lib/analytics-client";
import { modeForPathname } from "@/lib/analytics-client-config";

export type GrowthEventName =
  | "growth_landing_view"
  | "growth_cta_click"
  | "access_request_handoff"
  | "estimator_handoff"
  | "demo_request_handoff"
  // Self-serve signup is a different motion from access_request_handoff: it
  // ends in a workspace with no human in the loop, so the two must stay
  // separately countable rather than both reading as "interested".
  | "trial_signup_handoff"
  | "payment_handoff"
  // What happened when someone submitted the signup form. Without it a visitor
  // who reaches /signup and leaves looks the same as one who hit an error.
  | "signup_form_result";

type GrowthEventProperties = Record<
  string,
  string | number | boolean | null | undefined
>;

/**
 * The landing type for a public page this path counts, or null. /pricing and
 * /signup are the Founding 100 funnel: the offer, then the form.
 */
function landingTypeFor(pathname: string): string | null {
  if (pathname === "/") return "home";
  if (pathname === "/estimator") return "estimator";
  if (pathname === "/pricing") return "pricing";
  if (pathname === "/signup") return "signup";
  if (pathname === "/production-resources") return "resource_hub";
  if (pathname.startsWith("/production-resources/")) return "buyer_intent_resource";
  return null;
}

/**
 * Initialisation lives in lib/analytics-client.ts, which runs the deployment
 * gate before it reads the key and before posthog.init is reached. The old
 * hardcoded fallback key that pointed at another product's PostHog project is
 * gone: with no NEXT_PUBLIC_POSTHOG_KEY the growth path records nothing.
 */
function initAnalytics(): boolean {
  return ensureBrowserAnalytics(modeForPathname(window.location.pathname));
}

export function captureGrowthEvent(
  event: GrowthEventName,
  properties: GrowthEventProperties = {}
): void {
  if (typeof window === "undefined" || !initAnalytics()) return;

  // How the session arrived, not what the current URL says. This used to read
  // window.location.search, so only the landing view carried a campaign and
  // every conversion after it arrived unattributed. Frozen on the first event
  // of the session and carried to the last. See lib/analytics-utm.ts.
  const attribution = captureSessionAttribution();

  captureBrowserEvent(event, {
    ...attribution,
    product: "production-engine",
    $process_person_profile: false,
    page_path: window.location.pathname,
    ...properties,
  });
}

export function GrowthAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    const landingType = landingTypeFor(pathname);
    if (!landingType) return;

    captureGrowthEvent("growth_landing_view", {
      landing_type: landingType,
      // No referrer_host here. This effect runs on every public path change,
      // so on the second page of a visit document.referrer is the previous
      // Production Engine page, and setting it here overwrote the real
      // referrer with our own host. The session snapshot carries the one taken
      // at the landing.
    });
  }, [pathname]);

  return null;
}
