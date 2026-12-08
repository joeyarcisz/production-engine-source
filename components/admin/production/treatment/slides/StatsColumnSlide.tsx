import { TREATMENT_TOKENS } from "../slide-tokens";
import { BodyText, Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { SlideChrome, StatsColumnContent } from "./types";

export type StatsColumnSlideProps = SlideChrome<StatsColumnContent>;

/**
 * Slide 2 pattern: dark background with full-bleed image, body copy left,
 * right-anchored column of big gold stat numbers. Source: treatment_final_
 * builder_v6.py SLIDE 2 ("The Opportunity").
 */
export function StatsColumnSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: StatsColumnSlideProps) {
  const stats = slide.content?.stats ?? [];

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
      <div style={{ maxWidth: stats.length > 0 ? "790px" : undefined }}>
        {slide.kicker ? <Kicker>{slide.kicker}</Kicker> : null}
        {slide.heading ? <Heading>{slide.heading}</Heading> : null}
        {slide.body ? <BodyText>{slide.body}</BodyText> : null}
      </div>

      {stats.length > 0 ? (
        <div
          className="text-right"
          style={{
            position: "absolute",
            right: "75px",
            top: "180px",
            maxWidth: "280px",
            overflowWrap: "anywhere",
            zIndex: 2,
          }}
        >
          {stats.map((stat, idx) => (
            <div
              key={`${stat.label}-${idx}`}
              style={{ marginBottom: "16px" }}
            >
              <div
                style={{
                  fontFamily: TREATMENT_TOKENS.heading,
                  fontSize: "38pt",
                  fontWeight: 700,
                  color: TREATMENT_TOKENS.gold,
                  lineHeight: 1.1,
                }}
              >
                {stat.num}
              </div>
              <div
                className="uppercase"
                style={{
                  fontFamily: TREATMENT_TOKENS.bodyFont,
                  fontSize: "6.5pt",
                  fontWeight: 500,
                  letterSpacing: "2px",
                  color: TREATMENT_TOKENS.muted,
                }}
              >
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </SlideFrame>
  );
}
