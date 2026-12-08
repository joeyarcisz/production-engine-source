import type { ReactNode } from "react";
import { TREATMENT_TOKENS } from "../slide-tokens";
import { Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { SlideChrome, ThreeColumnContent } from "./types";

export type ThreeColumnSlideProps = SlideChrome<ThreeColumnContent>;

/**
 * Slides 4 / 10 pattern: three equal columns with gold column titles and
 * body copy. Optional "experience" block renders as a full-width paragraph
 * below the columns. Source: treatment_final_builder_v6.py SLIDE 4 ("Camera
 * and High-Speed") and SLIDE 10 ("Crew and Equipment").
 */
export function ThreeColumnSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: ThreeColumnSlideProps) {
  const columns = slide.content?.columns ?? [];
  const experience = slide.content?.experience;

  return (
    <SlideFrame
      backgroundImageUrl={slide.backgroundImageUrl}
      backgroundCropPosition={slide.backgroundCropPosition}
      overlayDirection={slide.overlayDirection ?? "bottom"}
      cornerLogoUrl={cornerLogoUrl}
      footerIdentity={footerIdentity}
      pageNumber={pageNumber}
      totalPages={totalPages}
    >
      <div style={{ marginBottom: "16px" }}>
        {slide.kicker ? <Kicker>{slide.kicker}</Kicker> : null}
        {slide.heading ? <Heading>{slide.heading}</Heading> : null}
      </div>

      <div
        style={{
          display: "flex",
          gap: "40px",
          marginTop: "16px",
          marginBottom: experience ? "18px" : "60px",
        }}
      >
        {columns.map((col, idx) => (
          <div
            key={`${idx}-${col.title}`}
            style={{ flex: 1 }}
          >
            <ColumnTitle>{col.title}</ColumnTitle>
            <ColumnText>{col.text}</ColumnText>
          </div>
        ))}
      </div>

      {experience ? (
        <div>
          <ColumnTitle>{experience.title}</ColumnTitle>
          <ColumnText fullWidth>{experience.text}</ColumnText>
        </div>
      ) : null}
    </SlideFrame>
  );
}

function ColumnTitle({ children }: { children: ReactNode }) {
  return (
    <div
      className="uppercase"
      style={{
        fontFamily: TREATMENT_TOKENS.bodyFont,
        fontSize: "8.5pt",
        fontWeight: 700,
        letterSpacing: "2px",
        color: TREATMENT_TOKENS.gold,
        marginBottom: "8px",
      }}
    >
      {children}
    </div>
  );
}

function ColumnText({
  children,
  fullWidth = false,
}: {
  children: ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <div
      style={{
        fontFamily: TREATMENT_TOKENS.bodyFont,
        fontSize: "10pt",
        fontWeight: 400,
        lineHeight: 1.55,
        color: TREATMENT_TOKENS.colText,
        maxWidth: fullWidth ? "100%" : undefined,
      }}
    >
      {children}
    </div>
  );
}
