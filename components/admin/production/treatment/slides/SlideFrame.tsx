import type { ReactNode } from "react";
import { SLIDE_DIMENSIONS, TREATMENT_TOKENS, overlayForDirection } from "../slide-tokens";

interface SlideFrameProps {
  backgroundImageUrl: string | null;
  backgroundCropPosition: string | null;
  overlayDirection: string | null;
  /** Page footer identity (director name / company credit). */
  footerIdentity?: string;
  pageNumber?: number;
  totalPages?: number;
  /** Brand corner watermark image URL (optional). */
  cornerLogoUrl?: string | null;
  /** Whether the corner logo should render dark (cover slide / light bg). */
  cornerLogoDark?: boolean;
  /** Override slide background color (cover slide goes light). */
  backgroundColor?: string;
  /** Hide the footer (closing slide). */
  hideFooter?: boolean;
  /** Override content padding. */
  contentPadding?: string;
  /** Override content alignment. */
  contentJustify?: "center" | "flex-start" | "flex-end";
  children: ReactNode;
}

/**
 * Shared slide frame. Renders the 13.333in by 7.5in canvas, optional cover-fit
 * background image, cinematic gradient overlay, corner watermark, and bottom
 * page-number footer. Each of the 8 layout components composes its content
 * inside this frame so the chrome stays identical across the deck.
 */
export function SlideFrame({
  backgroundImageUrl,
  backgroundCropPosition,
  overlayDirection,
  footerIdentity,
  pageNumber,
  totalPages,
  cornerLogoUrl,
  cornerLogoDark = false,
  backgroundColor = TREATMENT_TOKENS.dark,
  hideFooter = false,
  contentPadding = "60px 75px",
  contentJustify = "center",
  children,
}: SlideFrameProps) {
  const overlayCss = overlayForDirection(overlayDirection);
  const objectPosition = backgroundCropPosition ?? "center center";
  const pageLabel =
    pageNumber !== undefined && totalPages !== undefined
      ? `${String(pageNumber).padStart(2, "0")} / ${String(totalPages).padStart(2, "0")}`
      : null;

  return (
    <section
      className="relative w-full overflow-hidden"
      style={{
        aspectRatio: SLIDE_DIMENSIONS.aspectRatio,
        background: backgroundColor,
        color: TREATMENT_TOKENS.white,
        fontFamily: TREATMENT_TOKENS.bodyFont,
      }}
    >
      {backgroundImageUrl ? (
        <img
          src={backgroundImageUrl}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover"
          style={{ objectPosition, zIndex: 0 }}
        />
      ) : null}

      {backgroundImageUrl ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: overlayCss, zIndex: 1 }}
        />
      ) : null}

      {cornerLogoUrl ? (
        <img
          src={cornerLogoUrl}
          alt=""
          aria-hidden
          className="absolute"
          style={{
            top: "12px",
            right: "16px",
            width: "54px",
            opacity: cornerLogoDark ? 0.45 : 0.65,
            filter: cornerLogoDark ? "brightness(0)" : undefined,
            zIndex: 3,
          }}
        />
      ) : null}

      <div
        className="relative flex h-full flex-col"
        style={{
          zIndex: 2,
          padding: contentPadding,
          justifyContent: contentJustify,
        }}
      >
        {children}
      </div>

      {!hideFooter && (footerIdentity || pageLabel) ? (
        <div
          className="absolute flex items-center justify-between uppercase"
          style={{
            bottom: "28px",
            left: "75px",
            right: "75px",
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "7.5pt",
            fontWeight: 500,
            letterSpacing: "1.5px",
            color: TREATMENT_TOKENS.muted,
            zIndex: 2,
          }}
        >
          <span>{footerIdentity ?? ""}</span>
          {pageLabel ? <span>{pageLabel}</span> : <span />}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Small uppercase eyebrow label rendered above each slide heading. Matches
 * the Python `.kicker` style (gold, 10pt, 3px letter-spacing).
 */
export function Kicker({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div
      className="uppercase"
      style={{
        fontFamily: TREATMENT_TOKENS.bodyFont,
        fontSize: "10pt",
        fontWeight: 700,
        letterSpacing: "3px",
        color: TREATMENT_TOKENS.gold,
        marginBottom: "12px",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Primary slide heading. Mirrors the Python `.heading-lower` style (Druk in
 * source, Rajdhani here, 34pt by default, mixed-case so authors can opt into
 * uppercase per slide).
 */
export function Heading({
  children,
  uppercase = false,
  fontSize = "34pt",
}: {
  children: ReactNode;
  uppercase?: boolean;
  fontSize?: string;
}) {
  return (
    <div
      style={{
        fontFamily: TREATMENT_TOKENS.heading,
        fontSize,
        fontWeight: 700,
        lineHeight: 1.12,
        marginBottom: "20px",
        textTransform: uppercase ? "uppercase" : "none",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Body paragraph (max-width gated to keep line lengths legible at slide scale).
 */
export function BodyText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      style={{
        fontFamily: TREATMENT_TOKENS.bodyFont,
        fontSize: "11pt",
        fontWeight: 400,
        lineHeight: 1.6,
        color: TREATMENT_TOKENS.body,
        maxWidth: "520px",
      }}
    >
      {children}
    </p>
  );
}

/**
 * Gold accent rule. Width 60px, height 3px, gold. Used under cover-title,
 * the closing thank-you, and anywhere else a visual delimiter is needed.
 */
export function GoldLine({ center = false }: { center?: boolean } = {}) {
  return (
    <div
      style={{
        width: "60px",
        height: "3px",
        background: TREATMENT_TOKENS.gold,
        margin: center ? "16px auto 20px auto" : "16px 0 20px 0",
      }}
    />
  );
}
