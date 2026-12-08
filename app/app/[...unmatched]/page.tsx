import { notFound } from "next/navigation";

/**
 * Catch-all for in-app URLs that match no real route.
 *
 * Next only uses the ROOT app/not-found.tsx for a path that matches no segment,
 * so /app/nope used to render the public marketing 404: no sidebar, and a
 * signup CTA aimed at prospects, shown to a producer who is already paying and
 * already signed in. Real routes and dynamic segments are more specific than a
 * catch-all, so they still win; only genuinely unmatched paths land here. This
 * page renders inside app/app/layout.tsx, so notFound() is caught by that
 * segment's not-found boundary and the app shell stays intact.
 */
export default function AppUnmatchedRoute() {
  notFound();
}
