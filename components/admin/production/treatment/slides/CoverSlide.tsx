import { TREATMENT_TOKENS } from "../slide-tokens";
import { GoldLine, SlideFrame } from "./SlideFrame";
import type { CoverContent, SlideChrome } from "./types";

interface TreatmentMeta {
  title: string;
  clientName: string | null;
  partnershipCredit: string | null;
  directorName: string | null;
  directorRole: string | null;
  tagline: string | null;
}

export interface CoverSlideProps extends SlideChrome<CoverContent> {
  /** Optional treatment-level metadata. CoverSlide reads partnership credit,
   *  director name, and director role from here when the cover content does
   *  not override them. */
  treatment?: TreatmentMeta;
}

/**
 * Slide 1: Cover. Light background. Big mixed-case title with optional gold
 * accent word, gold rule, two taglines, partnership credit, director name +
 * role. Source: treatment_final_builder_v6.py SLIDE 1.
 */
export function CoverSlide({
  slide,
  treatment,
  cornerLogoUrl,
  pageNumber,
  totalPages,
}: CoverSlideProps) {
  const content = slide.content ?? {};
  const titleTop = content.titleTop ?? "";
  const titleAccent = content.titleAccent ?? "";
  const titleBottom = content.titleBottom ?? "";
  const primaryTagline = content.primaryTagline ?? slide.heading ?? "";
  const secondaryTagline = content.secondaryTagline ?? slide.body ?? "";

  const partnership = treatment?.partnershipCredit ?? "";
  const directorName = treatment?.directorName ?? "";
  const directorRole = treatment?.directorRole ?? "";
  const hasImage = Boolean(slide.backgroundImageUrl);
  const titleColor = hasImage ? TREATMENT_TOKENS.white : TREATMENT_TOKENS.dark;

  return (
    <SlideFrame
      backgroundImageUrl={slide.backgroundImageUrl}
      backgroundCropPosition={slide.backgroundCropPosition}
      overlayDirection={slide.overlayDirection ?? (hasImage ? "right" : null)}
      backgroundColor={TREATMENT_TOKENS.light}
      cornerLogoUrl={cornerLogoUrl}
      cornerLogoDark={!hasImage}
      hideFooter
      contentPadding="120px 75px 60px 75px"
      contentJustify="center"
      pageNumber={pageNumber}
      totalPages={totalPages}
    >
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
        {slide.kicker ?? "Director's Treatment"}
      </div>

      <div
        className="uppercase"
        style={{
          fontFamily: TREATMENT_TOKENS.heading,
          fontSize: "52pt",
          fontWeight: 700,
          lineHeight: 1.0,
          color: titleColor,
        }}
      >
        {titleTop ? (
          <>
            {titleTop}
            {titleAccent ? <> <span style={{ color: TREATMENT_TOKENS.gold }}>{titleAccent}</span></> : null}
            {titleBottom ? (
              <>
                <br />
                {titleBottom}
              </>
            ) : null}
          </>
        ) : (
          (slide.heading ?? "")
        )}
      </div>

      <GoldLine />

      {primaryTagline ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.heading,
            fontWeight: 700,
            fontSize: "28pt",
            color: titleColor,
            lineHeight: 1.1,
            marginBottom: "6px",
          }}
        >
          {primaryTagline}
        </div>
      ) : null}

      {secondaryTagline ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "11pt",
            fontStyle: "italic",
            fontWeight: 400,
            color: hasImage ? TREATMENT_TOKENS.body : TREATMENT_TOKENS.mutedDark,
            lineHeight: 1.5,
            marginBottom: "18px",
          }}
        >
          {secondaryTagline}
        </div>
      ) : null}

      {partnership ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "9pt",
            fontWeight: 500,
            color: TREATMENT_TOKENS.gold,
            letterSpacing: "1px",
          }}
        >
          {partnership}
        </div>
      ) : null}

      {directorName ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "9.5pt",
            fontWeight: 400,
            color: hasImage ? TREATMENT_TOKENS.body : TREATMENT_TOKENS.mutedDarkSoft,
            marginTop: "4px",
          }}
        >
          {directorName}
        </div>
      ) : null}

      {directorRole ? (
        <div
          style={{
            fontFamily: TREATMENT_TOKENS.bodyFont,
            fontSize: "8pt",
            fontWeight: 500,
            color: TREATMENT_TOKENS.gold,
            letterSpacing: "1px",
            marginTop: "2px",
          }}
        >
          {directorRole}
        </div>
      ) : null}
    </SlideFrame>
  );
}
