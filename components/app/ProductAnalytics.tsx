"use client";

import { useEffect } from "react";
// The public site loads posthog-js lazily (lib/analytics-client.ts). This
// static import puts it in every signed-in page's first scripts instead, and
// handing it over as this module loads initialises it before React hydrates,
// so capture and replay begin as early as they always have.
import posthog from "posthog-js";
import {
  adoptBrowserClient,
  identifyProductUser,
  type ProductIdentity,
} from "@/lib/analytics-client";

if (typeof window !== "undefined") adoptBrowserClient(posthog);

/**
 * Mounted once by app/app/layout.tsx for every signed-in page. Renders
 * nothing. Its only job is to hand PostHog the member and workspace identity
 * that the server already resolved for the shell, so replays, heatmaps and
 * events are attributed to a real account rather than an anonymous id.
 */
export function ProductAnalytics(props: ProductIdentity) {
  const {
    userId,
    email,
    userName,
    role,
    tenantId,
    tenantSlug,
    tenantName,
    tenantStatus,
    planTier,
  } = props;

  useEffect(() => {
    identifyProductUser({
      userId,
      email,
      userName,
      role,
      tenantId,
      tenantSlug,
      tenantName,
      tenantStatus,
      planTier,
    });
  }, [userId, email, userName, role, tenantId, tenantSlug, tenantName, tenantStatus, planTier]);

  return null;
}
