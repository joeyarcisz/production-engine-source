import { TREATMENT_TOKENS } from "../slide-tokens";
import { Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { NumberedListContent, SlideChrome } from "./types";

export type NumberedListSlideProps = SlideChrome<NumberedListContent>;

/**
 * Slide 3 pattern: numbered list with gold numerals and optional tagline
 * below. Source: treatment_final_builder_v6.py SLIDE 3 ("Creative Vision").
 */
export function NumberedListSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: NumberedListSlideProps) {
  const items = slide.content?.items ?? [];
  const tagline = slide.content?.tagline ?? "";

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
        <div
          style={{
            color: TREATMENT_TOKENS.bodySoft,
            fontSize: "10.5pt",
            marginBottom: "10px",
            fontFamily: TREATMENT_TOKENS.bodyFont,
          }}
        >
          {slide.body}
        </div>
      ) : null}

      {items.length > 0 ? (
        <ol
          className="list-none"
          style={{
            margin: "16px 0",
            padding: 0,
            fontFamily: TREATMENT_TOKENS.bodyFont,
          }}
        >
          {items.map((item, idx) => (
            <li
              key={`${idx}-${item}`}
              style={{
                fontSize: "12pt",
                lineHeight: 1.8,
                display: "flex",
                alignItems: "baseline",
                gap: "14px",
              }}
            >
              <span
                style={{
                  fontFamily: TREATMENT_TOKENS.heading,
                  fontSize: "13pt",
                  fontWeight: 700,
                  color: TREATMENT_TOKENS.gold,
                  minWidth: "20px",
                }}
              >
                {idx + 1}
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {tagline ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "10.5pt",
            color: TREATMENT_TOKENS.bodySoft,
            marginTop: "16px",
            lineHeight: 1.6,
          }}
        >
          {tagline.split("\n").map((line, idx) => (
            <span key={idx}>
              {line}
              {idx < tagline.split("\n").length - 1 ? <br /> : null}
            </span>
          ))}
        </div>
      ) : null}
    </SlideFrame>
  );
}
