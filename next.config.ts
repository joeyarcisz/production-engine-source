import type { NextConfig } from "next";
import { readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * How many migrations this build ships, counted here because next.config runs
 * on a machine that has the repo. /api/health compares it against the database
 * to report whether the deployed code is ahead of the schema.
 *
 * prisma/migrations is not traced into the serverless bundle, so the running
 * app cannot count them itself. A checked-in constant was tried first and
 * drifted within the hour: main landed two migrations while this branch was
 * open and CI failed on a stale number rather than on a defect. Derived here,
 * the value is correct by construction and there is nothing to keep in sync.
 *
 * Unreadable directory means the health check reports "unknown" rather than a
 * false alarm, so a bad count can never invent an outage.
 */
function expectedMigrationCount(): string {
  try {
    return String(
      readdirSync(join(__dirname, "prisma", "migrations"), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).length,
    );
  } catch {
    return "";
  }
}

// Example drawings replaced by real photos: the job locations on 2026-10-01
// (#1006), then the mood boards, storyboards, frame grabs and screenshots.
const OLD_EXAMPLE_DRAWINGS = [
  "harbor-pine/location-cafe",
  "harbor-pine/location-roastery",
  "mesquite-main/location-flagship",
  "mesquite-main/location-workshop",
  "northstar/location-workshop-1",
  "northstar/location-workshop-2",
  "ridgeline/location-studio-interior",
  "ridgeline/location-studio-product-table",
  "ridgeline/location-trailhead-overlook",
  "ridgeline/location-trailhead-camp",
  "harbor-pine/look-test-frame-grab",
  "harbor-pine/mood-board",
  "harbor-pine/reference-inspiration",
  "harbor-pine/storyboard-01-cafe-open",
  "harbor-pine/storyboard-02-latte-art",
  "harbor-pine/storyboard-03-roastery-dusk",
  "mesquite-main/mood-board",
  "mesquite-main/portal-final-frame",
  "mesquite-main/reference-inspiration",
  "mesquite-main/storyboard-01-flagship-open",
  "mesquite-main/storyboard-02-workshop-project",
  "mesquite-main/storyboard-03-closing-signage",
  "northstar/compliance-screenshot",
  "northstar/hero-frame-grab",
  "northstar/metrics-screenshot",
  "northstar/reference-product-detail",
  "northstar/storyboard-01",
  "northstar/storyboard-02",
  "northstar/storyboard-03",
  "northstar/storyboard-04",
  "northstar/wardrobe-palette",
  "ridgeline/contact-sheet-studio-selects",
  "ridgeline/mood-golden-hour-trail",
  "ridgeline/reference-apparel-texture",
  "ridgeline/safety-access-map",
  "ridgeline/storyboard-camp-scene",
  "ridgeline/storyboard-river-overlook",
  "ridgeline/storyboard-trail-running",
];

const nextConfig: NextConfig = {
  // CI's e2e-build job sets PE_SKIP_BUILD_TYPECHECK: its in-build type check
  // ran out of the 8 GB heap on main as well as branches, while the separate
  // typecheck job (tsc --noEmit, a required check) already covers the same
  // tree. Every other build, Vercel production included, still type-checks.
  typescript: {
    ignoreBuildErrors: process.env.PE_SKIP_BUILD_TYPECHECK === "1",
  },
  // Build-time gate for the browser error-monitoring SDK.
  //
  // Testing `process.env.NEXT_PUBLIC_SENTRY_DSN` directly does NOT work as a
  // gate: Next only inlines a NEXT_PUBLIC_ variable that is DEFINED at build
  // time, so when it is unset the check survives into the bundle as a runtime
  // lookup, the branch stays live, and the whole Sentry browser SDK ships to
  // every visitor. Measured on this repo: 83.5 KB gzipped, for a feature that
  // is switched off.
  //
  // A value declared here is always defined, so it is always inlined, and
  // `if ("0" === "1")` is dead code the minifier removes along with the
  // dynamic import behind it. Result: with no DSN the browser SDK is not in
  // any chunk at all, rather than merely inert.
  env: {
    NEXT_PUBLIC_SENTRY_CLIENT: process.env.NEXT_PUBLIC_SENTRY_DSN ? "1" : "0",
    // Server-only (no NEXT_PUBLIC_ prefix). Read by /api/health.
    PE_EXPECTED_MIGRATIONS: expectedMigrationCount(),
  },
  // Serve BLOCKING metadata to every user agent, disabling Next 15.2+
  // streaming metadata. Public token pages whose generateMetadata awaits a
  // database read (app/e/[token], app/crew-profile/[slug],
  // app/production-resources/[slug]) otherwise get their <title>/<meta>
  // streamed into the <body> inside an extra Suspense boundary whenever that
  // read is slower than the shell flush. Hydration racing that boundary
  // throws React #418 and white-screens the page, and link unfurlers and
  // scrapers that only read <head> see a shared estimate with no title.
  // Cost: metadata resolves before the flush, so TTFB on those pages carries
  // one database read it previously overlapped.
  htmlLimitedBots: /.*/,
  // Pin the workspace root to this project so Next doesn't infer a parent
  // directory when a stray lockfile exists higher up the tree.
  turbopack: {
    root: __dirname,
  },
  // Load unzipper from node_modules at run time instead of bundling it.
  // exceljs pulls it in for its streaming reader, and unzipper 0.12 (the
  // Zip Slip fix, GHSA-2756-j7rr-9464) has an S3 helper that calls
  // require('@aws-sdk/client-s3') inside a function. That package is not
  // installed and nothing here reaches the helper, but Turbopack resolves
  // every require at build time and fails the build on it.
  serverExternalPackages: ["unzipper"],
  // Turn off Turbopack's on-disk cache (.next/cache/turbopack), which Next 16.3
  // enables by default for both `next build` and `next dev`.
  //
  // Build: Vercel restores .next/cache from an earlier deployment before every
  // production build, and the warm cache can hand back a stylesheet compiled
  // from an older app/globals.css. The production build of e360ba6a (#537) was
  // READY on the right commit and served CSS without either rule #537 added;
  // a clean build of the same commit had them. Nothing reports the failure, and
  // it is intermittent: #536's globals.css change went through the same path
  // and landed. The same symptom is reported upstream against 16.3.0
  // (vercel/next.js discussion #87283). The price is a cold compile on every
  // deploy: about 40 to 50s on Vercel's build machines (43s and 51s for
  // c56cc3b8 and 8c5108f2, against 6 to 16s warm), about 10s locally.
  //
  // Dev: a stale globals.css chunk has survived a `next dev` restart here, and
  // this cache is the compiled state a restart keeps. Without it, a restart
  // always recompiles from the files on disk, so "restart the dev server" is a
  // real fix again when a CSS change does not show up.
  experimental: {
    turbopackFileSystemCacheForBuild: false,
    turbopackFileSystemCacheForDev: false,
  },
  // PostHog proxy requirement: trailing-slash redirects would otherwise
  // interfere with the /ingest rewrite below.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/app/production",
        destination: "/app/production/projects",
        permanent: false,
      },
      {
        source: "/app/production/schedule",
        destination: "/app/production/calendar",
        permanent: false,
      },
      {
        source: "/app/financials/ap",
        destination: "/app/financials/procurement",
        permanent: false,
      },
      {
        source: "/app/financials/backlog",
        destination: "/app/financials/revenue",
        permanent: false,
      },
      {
        source: "/app/financials/comps",
        destination: "/app/financials",
        permanent: false,
      },
      {
        source: "/app/financials/pipeline",
        destination: "/app/financials/revenue",
        permanent: false,
      },
      {
        source: "/app/financials/take-the-job",
        destination: "/app/financials",
        permanent: false,
      },
      {
        source: "/app/financials/tax",
        destination: "/app/financials/cashflow",
        permanent: false,
      },
      {
        source: "/app/financials/win-loss",
        destination: "/app/financials",
        permanent: false,
      },
      {
        source: "/app/financials/intelligence",
        destination: "/app/financials",
        permanent: false,
      },
      // De-donor rename 2026-07-13: the embedded pre-pro studio page moved
      // off a donor-initialed URL segment to pre-pro-studio.
      // This redirect keeps old bookmarks working.
      {
        source: "/app/production/projects/:id/glm-pre-pro",
        destination: "/app/production/projects/:id/pre-pro-studio",
        permanent: true,
      },
      // The paid design-partner offer was retired on 2026-09-24. /pricing carries the current offer.
      {
        source: "/production-resources/design-partner",
        destination: "/pricing",
        permanent: true,
      },
      // The example jobs' drawings were replaced by real photos. Workspaces
      // seeded before then still store the old .svg addresses, so each one
      // serves the photo that replaced it.
      ...OLD_EXAMPLE_DRAWINGS.map((path) => ({
        source: `/example-project/${path}.svg`,
        destination: `/example-project/${path}.jpg`,
        permanent: true,
      })),
    ];
  },
  async rewrites() {
    return [
      // OAuth discovery for the MCP server (lib/oauth/server.ts): RFC 8414
      // authorization-server metadata and RFC 9728 protected-resource metadata,
      // at the root and at the /api/mcp path-suffixed location.
      {
        source: "/.well-known/oauth-authorization-server",
        destination: "/api/oauth/metadata",
      },
      {
        source: "/.well-known/oauth-protected-resource/api/mcp/openai",
        destination: "/api/oauth/protected-resource/openai",
      },
      {
        source: "/.well-known/oauth-protected-resource/:path*",
        destination: "/api/oauth/protected-resource",
      },
      {
        source: "/.well-known/oauth-protected-resource",
        destination: "/api/oauth/protected-resource",
      },
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
};

export default nextConfig;
