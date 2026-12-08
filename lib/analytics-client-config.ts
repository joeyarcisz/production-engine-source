/** Content-free browser analytics. Both modes exclude automatic content capture. */
import type { PostHogConfig } from "posthog-js";
import { analyticsDistinctId, sanitizeAnalyticsEvent } from "./analytics-content-policy";

export type BrowserAnalyticsMode = "marketing" | "product";

/** Signed-in surfaces. Everything else is the public site. */
export function isProductSurface(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return (
    pathname === "/app" ||
    pathname.startsWith("/app/") ||
    pathname === "/platform" ||
    pathname.startsWith("/platform/")
  );
}

export function modeForPathname(pathname: string | null | undefined): BrowserAnalyticsMode {
  return isProductSurface(pathname) ? "product" : "marketing";
}

export function marketingAnalyticsConfig(): Partial<PostHogConfig> {
  return {
    api_host: "/ingest",
    ui_host: "https://us.posthog.com",
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_persistence: true,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    save_campaign_params: false,
    save_referrer: false,
    person_profiles: "never",
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    capture_performance: false,
    enable_recording_console_log: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    before_send: (payload) => {
      if (!payload || typeof payload.uuid !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.uuid)) return null;
      const safe = sanitizeAnalyticsEvent(payload.event, payload.properties ?? {});
      if (!safe) return null;
      // Runs after the SDK adds URL, referrer, device and persisted super properties.
      return {
        uuid: payload.uuid,
        ...safe,
        properties: {
          ...safe.properties,
          token: process.env.NEXT_PUBLIC_POSTHOG_KEY,
          distinct_id: analyticsDistinctId(payload.properties?.distinct_id),
          $process_person_profile: false,
          product: "production-engine",
          surface: "web",
          environment: "production",
        },
        ...(payload.timestamp instanceof Date && Number.isFinite(payload.timestamp.getTime())
          ? { timestamp: payload.timestamp } : {}),
      };
    },
  };
}

export function productAnalyticsConfig(): Partial<PostHogConfig> {
  return {
    ...marketingAnalyticsConfig(),
    person_profiles: "identified_only",
    persistence: "localStorage+cookie",
    disable_persistence: false,
    capture_pageview: "history_change",
    capture_pageleave: true,
  };
}

export function browserAnalyticsConfig(mode: BrowserAnalyticsMode): Partial<PostHogConfig> {
  return mode === "product" ? productAnalyticsConfig() : marketingAnalyticsConfig();
}
