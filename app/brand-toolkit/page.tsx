/**
 * Production Engine Brand Toolkit V1.0
 *
 * Reference page for the Production Engine brand: cover, logos, icons,
 * color & type, web/OG cards, favicon, and pitch deck title slide.
 *
 * Source: Claude Design handoff (production-engine/project/Brand Toolkit (standalone).html).
 * Implemented as 7 inline SVG sheets, each anchored by id for the sticky nav.
 *
 * Served at production-engine.com/pe-home/brand-toolkit. PE-only gating
 * inherits from the existing /pe-home prefix in proxy.ts.
 */
import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import {
  CoverSheet,
  LogoSheet,
  IconSheet,
  ColorTypeSheet,
  WebHeroSheet,
  FaviconSheet,
  DeckSlideSheet,
} from "./elements";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Production Engine · Brand Toolkit V1.0",
  description:
    "Reference sheets for the Production Engine brand: logos, icons, color, type, web/OG, favicon, and pitch deck.",
  robots: { index: false, follow: false },
};

const NAV = [
  ["#cover", "01 COVER"],
  ["#logos", "02 LOGOS"],
  ["#icons", "03 ICONS"],
  ["#color-type", "04 COLOR + TYPE"],
  ["#web-hero", "05 WEB / OG"],
  ["#favicon", "06 FAVICON"],
  ["#deck", "07 DECK"],
] as const;

export default function BrandToolkitPage() {
  return (
    <div className={jetbrainsMono.variable} style={{ background: "#2a2722", minHeight: "100vh" }}>
      <div className="bt-toolkit">
        <nav className="bt-nav" aria-label="Brand Toolkit sections">
          {NAV.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>

        <CoverSheet />
        <LogoSheet />
        <IconSheet />
        <ColorTypeSheet />
        <WebHeroSheet />
        <FaviconSheet />
        <DeckSlideSheet />

        <div className="bt-credit">PRODUCTION ENGINE · BRAND TOOLKIT V1.0</div>
      </div>

      <style>{`
        .bt-toolkit {
          display: flex;
          flex-direction: column;
          gap: 40px;
          padding: 40px 24px 80px;
          min-height: 100vh;
          align-items: center;
          font-family: var(--font-rajdhani), Rajdhani, sans-serif;
          color: #0a0a0a;
        }
        .bt-nav {
          position: sticky;
          top: 12px;
          z-index: 50;
          display: inline-flex;
          gap: 4px;
          padding: 8px;
          background: #dcd6c8;
          border: 1px solid #0a0a0a;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
          font-weight: 600;
          letter-spacing: 3px;
          font-size: 11px;
          flex-wrap: wrap;
          justify-content: center;
          max-width: 96vw;
        }
        .bt-nav a {
          color: #0a0a0a;
          text-decoration: none;
          padding: 6px 10px;
          border: 1px solid transparent;
        }
        .bt-nav a:hover {
          border-color: #0a0a0a;
        }
        .sheet {
          width: min(1600px, 96vw);
          box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55), 0 6px 14px rgba(0, 0, 0, 0.4);
          background: #dcd6c8;
          overflow: hidden;
        }
        .sheet-dark {
          background: #0c0c0c;
        }
        .bt-credit {
          color: #c8bfab;
          opacity: 0.55;
          font-size: 11px;
          letter-spacing: 4px;
          font-weight: 500;
          text-align: center;
          padding-top: 12px;
          font-family: var(--font-rajdhani), Rajdhani, sans-serif;
        }
        /* Paint the dark-olive ground on html+body so it persists across
           scroll and repaint, and so overscroll-bounce on macOS exposes
           the brand color instead of the root layout's GLM midnight black. */
        html, body {
          background: #2a2722;
          scroll-behavior: smooth;
        }
      `}</style>
    </div>
  );
}
