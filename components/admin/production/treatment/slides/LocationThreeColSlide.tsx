import { TREATMENT_TOKENS } from "../slide-tokens";
import { BodyText, Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { LocationThreeColContent, SlideChrome } from "./types";

export type LocationThreeColSlideProps = SlideChrome<LocationThreeColContent>;

/**
 * Slide 10 (new) pattern: full-bleed location background with a right-anchored
 * gradient overlay, kicker + heading + body up top, three columns at the
 * bottom. Source: treatment_final_builder_v6.py LOCATION slide.
 */
export function LocationThreeColSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: LocationThreeColSlideProps) {
  const columns = slide.content?.columns ?? [];

  return (
    <SlideFrame
      backgroundImageUrl={slide.backgroundImageUrl}
      backgroundCropPosition={slide.backgroundCropPosition}
      overlayDirection={slide.overlayDirection ?? "right"}
      cornerLogoUrl={cornerLogoUrl}
      footerIdentity={footerIdentity}
      pageNumber={pageNumber}
      totalPages={totalPages}
    >
      {slide.kicker ? <Kicker>{slide.kicker}</Kicker> : null}
      {slide.heading ? <Heading>{slide.heading}</Heading> : null}
      {slide.body ? (
        <div style={{ marginBottom: "20px" }}>
          <BodyText>{slide.body}</BodyText>
        </div>
      ) : null}

      <div
        style={{
          display: "flex",
          gap: "40px",
          marginTop: 0,
          marginBottom: "60px",
        }}
      >
        {columns.map((col, idx) => (
          <div
            key={`${idx}-${col.title}`}
            style={{ flex: 1 }}
          >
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
              {col.title}
            </div>
            <div
              style={{
                fontFamily: TREATMENT_TOKENS.bodyFont,
                fontSize: "10pt",
                fontWeight: 400,
                lineHeight: 1.55,
                color: TREATMENT_TOKENS.colText,
              }}
            >
              {col.text}
            </div>
          </div>
        ))}
      </div>
    </SlideFrame>
  );
}
