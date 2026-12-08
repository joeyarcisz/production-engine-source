import { TREATMENT_TOKENS } from "../slide-tokens";
import { GoldLine, SlideFrame } from "./SlideFrame";
import type { ClosingContent, SlideChrome } from "./types";

interface TreatmentMeta {
  partnershipCredit: string | null;
  directorName: string | null;
  directorRole: string | null;
}

export interface ClosingSlideProps extends SlideChrome<ClosingContent> {
  /** Optional treatment-level metadata. ClosingSlide reads partnership
   *  credit, director name, and director role from here. */
  treatment?: TreatmentMeta;
}

/**
 * Slide 12 pattern: centered closing card. Small logo, big two-line heading,
 * gold rule, director name, director role, partnership credit. Source:
 * treatment_final_builder_v6.py SLIDE 12.
 */
export function ClosingSlide({
  slide,
  treatment,
  cornerLogoUrl,
  pageNumber,
  totalPages,
}: ClosingSlideProps) {
  const heading = slide.content?.closingHeading ?? slide.heading ?? "Thank you for";
  const headingLine2 = slide.content?.closingHeadingLine2 ?? "the opportunity.";
  const partnership = treatment?.partnershipCredit ?? "";
  const directorName = treatment?.directorName ?? "";
  const directorRole = treatment?.directorRole ?? "";

  return (
    <SlideFrame
      backgroundImageUrl={slide.backgroundImageUrl}
      backgroundCropPosition={slide.backgroundCropPosition}
      overlayDirection={slide.overlayDirection}
      cornerLogoUrl={null}
      hideFooter
      contentJustify="center"
      pageNumber={pageNumber}
      totalPages={totalPages}
    >
      <div className="m-auto text-center">
        {cornerLogoUrl ? (
          <img
            src={cornerLogoUrl}
            alt=""
            aria-hidden
            style={{
              width: "80px",
              opacity: 0.75,
              marginBottom: "24px",
              marginLeft: "auto",
              marginRight: "auto",
            }}
          />
        ) : null}

        <div
          style={{
            fontFamily: TREATMENT_TOKENS.heading,
            fontSize: "38pt",
            fontWeight: 700,
            lineHeight: 1.15,
            marginBottom: "20px",
            textTransform: "none",
          }}
        >
          {heading}
          {headingLine2 ? (
            <>
              <br />
              {headingLine2}
            </>
          ) : null}
        </div>

        <GoldLine center />

        {directorName ? (
          <div
            style={{
              fontSize: "13pt",
              fontWeight: 700,
              marginBottom: "3px",
              fontFamily: TREATMENT_TOKENS.bodyFont,
            }}
          >
            {directorName}
          </div>
        ) : null}

        {directorRole ? (
          <div
            style={{
              fontSize: "10.5pt",
              fontWeight: 400,
              color: TREATMENT_TOKENS.bodySoft,
              fontFamily: TREATMENT_TOKENS.bodyFont,
            }}
          >
            {directorRole}
          </div>
        ) : null}

        {partnership ? (
          <div
            style={{
              fontSize: "13pt",
              fontWeight: 700,
              margin: "16px 0 4px 0",
              fontFamily: TREATMENT_TOKENS.bodyFont,
            }}
          >
            {partnership}
          </div>
        ) : null}
      </div>
    </SlideFrame>
  );
}
