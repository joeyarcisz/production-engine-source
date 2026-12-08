import type { Metadata } from "next";
import { Rajdhani, Inter } from "next/font/google";
import { GrowthAnalytics } from "@/components/growth/GrowthAnalytics";
import { marketingRobots } from "@/lib/seo";
import "./globals.css";

const rajdhani = Rajdhani({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-rajdhani",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://production-engine.com"),
  title: "Production Engine | End-to-End Production Management Software",
  description:
    "End-to-end production management software for commercial film and photo companies. Estimate on your rate card, run the day on that same record, track hot costs, then actualize, bill, collect, and close in one system.", // pragma: allowlist secret
  // File metadata publishes SVG/ICO browser icons and the versioned Apple PNG.
  // The new Apple pathname avoids reusing the retired bookmark icon URL.
  // Conventional Apple touch paths also serve the same PNG from public/.
  // Single switch: MARKETING_INDEXABLE in lib/seo.ts. Keep the root
  // marketing surface behind the existing noindex boundary until the owner
  // flips it; app/robots.ts reads the same constant. Buyer-intent resource
  // pages opt into indexing explicitly regardless of this gate.
  robots: marketingRobots(),
  openGraph: {
    title: "Production Engine | End-to-End Production Management Software",
    description:
      "Turn a client brief into a scoped budget and a job you can close on real numbers.",
    url: "https://production-engine.com",
    siteName: "Production Engine",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Native auth (2026-07-09): no provider wrapper needed; sessions live in
  // the pe_session cookie. Each surface owns its own sign-in affordance (the
  // landing header, the app shell), so no floating global nav overlays them.
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className={`${rajdhani.variable} ${inter.variable} antialiased`}>
        {children}
        <GrowthAnalytics />
      </body>
    </html>
  );
}
