import { TREATMENT_TOKENS } from "../slide-tokens";
import { Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { SlideChrome, TestItemsContent } from "./types";

export type TestItemsSlideProps = SlideChrome<TestItemsContent>;

/**
 * Slides 5/6/8 pattern: repeatable header/tagline/desc blocks with optional
 * safety note. Used for "Five Deadly Sins" pages and the "Tone and Voice"
 * page in the source deck. Source: treatment_final_builder_v6.py SLIDES 5,
 * 6, and 8.
 */
export function TestItemsSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: TestItemsSlideProps) {
  const items = slide.content?.items ?? [];
  const safetyNote = slide.content?.safetyNote ?? "";

  return (
    <SlideFrame
      backgroundImageUrl={slide.backgroundImageUrl}
      backgroundCropPosition={slide.backgroundCropPosition}
      overlayDirection={slide.overlayDirection ?? "right"}
      cornerLogoUrl={cornerLogoUrl}
      footerIdentity={footerIdentity}
      pageNumber={pageNumber}
      totalPages={totalPages}
      contentPadding="130px 75px 60px 75px"
      contentJustify="flex-start"
    >
      {slide.kicker ? <Kicker>{slide.kicker}</Kicker> : null}
      {slide.heading ? <Heading>{slide.heading}</Heading> : null}

      {items.map((item, idx) => (
        <div
          key={`${idx}-${item.header}`}
          style={{ marginBottom: "18px" }}
        >
          <div
            className="uppercase"
            style={{
              fontFamily: TREATMENT_TOKENS.bodyFont,
              fontSize: "10pt",
              fontWeight: 700,
              letterSpacing: "2px",
              color: TREATMENT_TOKENS.gold,
            }}
          >
            {item.header}
          </div>
          {item.tagline ? (
            <div
              style={{
                fontFamily: TREATMENT_TOKENS.bodyFont,
                fontSize: "9.5pt",
                fontStyle: "italic",
                fontWeight: 300,
                color: TREATMENT_TOKENS.testTagline,
                margin: "2px 0 5px 0",
              }}
            >
              {item.tagline}
            </div>
          ) : null}
          <div
            style={{
              fontFamily: TREATMENT_TOKENS.bodyFont,
              fontSize: "10.5pt",
              fontWeight: 400,
              lineHeight: 1.5,
              color: TREATMENT_TOKENS.testDesc,
            }}
          >
            {item.desc}
          </div>
        </div>
      ))}

      {safetyNote ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "10pt",
            fontStyle: "italic",
            fontWeight: 300,
            color: TREATMENT_TOKENS.muted,
            marginTop: "16px",
            lineHeight: 1.5,
          }}
        >
          {safetyNote.split("\n").map((line, idx, arr) => (
            <span key={idx}>
              {line}
              {idx < arr.length - 1 ? <br /> : null}
            </span>
          ))}
        </div>
      ) : null}
    </SlideFrame>
  );
}
