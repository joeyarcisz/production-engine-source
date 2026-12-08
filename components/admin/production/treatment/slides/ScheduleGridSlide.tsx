import type { ReactNode } from "react";
import { TREATMENT_TOKENS } from "../slide-tokens";
import { Heading, Kicker, SlideFrame } from "./SlideFrame";
import type { ScheduleGridContent, ScheduleRow, SlideChrome } from "./types";

export type ScheduleGridSlideProps = SlideChrome<ScheduleGridContent>;

/**
 * Slide 9 pattern: two sections, prep (narrower) on the left and shoot
 * (wider) on the right, separated by a thin vertical rule. Each section
 * lists rows of title / date / description. Optional safety note below.
 * Source: treatment_final_builder_v6.py SLIDE 9 ("Production Approach").
 */
export function ScheduleGridSlide({
  slide,
  cornerLogoUrl,
  pageNumber,
  totalPages,
  footerIdentity,
}: ScheduleGridSlideProps) {
  const prep = slide.content?.prep ?? [];
  const shoot = slide.content?.shoot ?? [];
  const safetyNote = slide.content?.safetyNote ?? "";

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
      {slide.kicker ? <Kicker>{slide.kicker}</Kicker> : null}
      {slide.heading ? <Heading>{slide.heading}</Heading> : null}

      <div
        style={{
          display: "flex",
          gap: "40px",
          marginTop: "20px",
        }}
      >
        <div style={{ flex: 1 }}>
          <SectionLabel>Pre-Production</SectionLabel>
          {prep.map((row, idx) => (
            <ScheduleItem
              key={`prep-${idx}`}
              row={row}
              marginBottom={idx < prep.length - 1 ? "14px" : "0"}
            />
          ))}
        </div>

        <div
          aria-hidden
          style={{
            width: "1px",
            background: TREATMENT_TOKENS.divider,
            margin: "0 10px",
          }}
        />

        <div style={{ flex: 2 }}>
          <SectionLabel>Shoot</SectionLabel>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "14px 40px",
            }}
          >
            {shoot.map((row, idx) => (
              <ScheduleItem
                key={`shoot-${idx}`}
                row={row}
                width="280px"
              />
            ))}
          </div>
        </div>
      </div>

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
          {safetyNote}
        </div>
      ) : null}
    </SlideFrame>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div
      className="uppercase"
      style={{
        fontFamily: TREATMENT_TOKENS.bodyFont,
        fontSize: "7pt",
        fontWeight: 700,
        letterSpacing: "2px",
        color: TREATMENT_TOKENS.muted,
        marginBottom: "12px",
      }}
    >
      {children}
    </div>
  );
}

function ScheduleItem({
  row,
  marginBottom,
  width,
}: {
  row: ScheduleRow;
  marginBottom?: string;
  width?: string;
}) {
  return (
    <div style={{ marginBottom, width }}>
      <div
        className="uppercase"
        style={{
          fontFamily: TREATMENT_TOKENS.bodyFont,
          fontSize: "8.5pt",
          fontWeight: 700,
          letterSpacing: "2px",
          color: TREATMENT_TOKENS.gold,
          marginBottom: "3px",
        }}
      >
        {row.title}
      </div>
      <div
        style={{
          fontFamily: TREATMENT_TOKENS.bodyFont,
          fontSize: "9pt",
          fontWeight: 300,
          color: TREATMENT_TOKENS.muted,
          marginBottom: "3px",
        }}
      >
        {row.date}
      </div>
      <div
        style={{
          fontFamily: TREATMENT_TOKENS.bodyFont,
          fontSize: "9.5pt",
          fontWeight: 400,
          lineHeight: 1.45,
          color: TREATMENT_TOKENS.schedDesc,
        }}
      >
        {row.desc}
      </div>
    </div>
  );
}
