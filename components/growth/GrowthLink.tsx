"use client";

import type {
  AnchorHTMLAttributes,
  MouseEvent,
  ReactNode,
} from "react";
import {
  captureGrowthEvent,
  type GrowthEventName,
} from "./GrowthAnalytics";
import { withUtmAttribution } from "@/lib/growth-attribution";

type GrowthLinkProps = Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "onClick" | "children"
> & {
  href: string;
  ctaId: string;
  track?: boolean;
  eventName?: Exclude<
    GrowthEventName,
    "growth_landing_view" | "growth_cta_click"
  >;
  eventProperties?: Record<
    string,
    string | number | boolean | null | undefined
  >;
  children: ReactNode;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

function destinationKind(href: string): string {
  if (href.startsWith("mailto:")) return "email";
  if (href.startsWith("/estimator")) return "estimator";
  if (href.startsWith("/")) return "internal";
  return "external";
}

export function GrowthLink({
  href,
  ctaId,
  track = true,
  eventName,
  eventProperties,
  children,
  onClick,
  ...anchorProps
}: GrowthLinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    const attributedHref = withUtmAttribution(
      href,
      window.location.search
    );

    // Mutating the anchor before the browser's default action preserves UTM
    // parameters for mouse, keyboard, mailto, and new-tab navigation.
    event.currentTarget.setAttribute("href", attributedHref);

    const sharedProperties = {
      cta_id: ctaId,
      destination_kind: destinationKind(href),
      destination_path: href.startsWith("mailto:")
        ? "mailto"
        : href.split("?")[0],
      ...eventProperties,
    };

    if (track) {
      captureGrowthEvent("growth_cta_click", sharedProperties);
      if (eventName) {
        captureGrowthEvent(eventName, sharedProperties);
      }
    }

    onClick?.(event);
  }

  return (
    <a href={href} onClick={handleClick} {...anchorProps}>
      {children}
    </a>
  );
}
