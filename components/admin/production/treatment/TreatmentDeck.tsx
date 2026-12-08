import { TreatmentSlideLayout } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import type { CSSProperties } from "react";
import { CoverSlide } from "./slides/CoverSlide";
import { StatsColumnSlide } from "./slides/StatsColumnSlide";
import { NumberedListSlide } from "./slides/NumberedListSlide";
import { TestItemsSlide } from "./slides/TestItemsSlide";
import { ThreeColumnSlide } from "./slides/ThreeColumnSlide";
import { ScheduleGridSlide } from "./slides/ScheduleGridSlide";
import { LocationThreeColSlide } from "./slides/LocationThreeColSlide";
import { ClosingSlide } from "./slides/ClosingSlide";
import type {
  ClosingContent,
  CoverContent,
  LocationThreeColContent,
  NumberedListContent,
  ScheduleGridContent,
  StatsColumnContent,
  TestItemsContent,
  ThreeColumnContent,
} from "./slides/types";

/**
 * Slide content is stored as Prisma `Json` (JsonValue). We also accept the
 * loosely-typed `Record<string, unknown>` that the admin builder client
 * carries through React state. The union covers both:
 *   1. Server components that pass `treatment.slides` straight from a
 *      Prisma `findUnique({ include: { slides: true } })`.
 *   2. The admin client (TreatmentBuilderClient/PreviewPane) that builds
 *      slot rows in local state with `content: Record<string, unknown>`.
 * The per-layout cast helpers below narrow it down to the typed content
 * shape after the Zod gate has already validated the row at the API
 * boundary.
 */
type SlideContentJson =
  | Prisma.JsonValue
  | Record<string, unknown>
  | null
  | undefined;

export interface TreatmentDeckSlide {
  slotKey: string;
  layoutType: TreatmentSlideLayout;
  enabled: boolean;
  sortOrder: number;
  kicker: string | null;
  heading: string | null;
  body: string | null;
  content: SlideContentJson;
  backgroundImageUrl: string | null;
  backgroundCropPosition: string | null;
  overlayDirection: string | null;
}

export interface TreatmentDeckMeta {
  /** Optional row id. The admin builder client carries it through state for
   *  jump-to-slot links; the public viewer ignores it. */
  id?: string;
  title: string;
  clientName: string | null;
  partnershipCredit: string | null;
  directorName: string | null;
  directorRole: string | null;
  tagline: string | null;
}

export interface TreatmentDeckProps {
  treatment: TreatmentDeckMeta;
  slides: TreatmentDeckSlide[];
  cornerLogoUrl?: string | null;
  /** Focus a page in the workspace while retaining its full-deck numbering. */
  visibleSlotKey?: string;
  /** Workspace accent color (already sanitized by lib/tenant-branding), used
   *  only to draw a decorative divider between pages. Omit or pass null to
   *  render exactly as when no workspace accent is set. */
  accentColor?: string | null;
}

/**
 * Composes a Treatment for rendering. Filters disabled slides, sorts by
 * sortOrder, picks the layout component per slide, and renders them
 * sequentially. Each slide is a 16:9 panel (matches the Python deck's
 * 13.333in by 7.5in canvas). The public share viewer scrolls vertically
 * like a one-pager; the admin preview pane embeds this inside a scaled-down
 * container.
 */
export function TreatmentDeck({ treatment, slides, cornerLogoUrl, visibleSlotKey, accentColor }: TreatmentDeckProps) {
  const visible = slides
    .filter((s) => s.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const totalPages = visible.length;
  const footerIdentity = buildFooterIdentity(treatment);
  const rootStyle = accentColor
    ? ({ "--treatment-accent": accentColor } as CSSProperties)
    : undefined;

  return (
    <div className="flex flex-col gap-6" style={rootStyle}>
      {visible.map((slide, idx) => {
        if (visibleSlotKey && slide.slotKey !== visibleSlotKey) return null;
        const pageNumber = idx + 1;
        const key = `${slide.slotKey}-${idx}`;
        const common = {
          cornerLogoUrl,
          footerIdentity,
          pageNumber,
          totalPages,
        };
        // Decorative divider between pages only, drawn from the workspace
        // accent when one is set. No accent means no border and no layout
        // change: the deck renders exactly as it did before this prop
        // existed.
        const dividerStyle: CSSProperties | undefined =
          accentColor && idx > 0
            ? { borderTop: "2px solid var(--treatment-accent)" }
            : undefined;

        const slideElement = (() => {
        switch (slide.layoutType) {
          case "COVER":
            return (
              <CoverSlide
                key={key}
                slide={asCover(slide)}
                treatment={treatment}
                {...common}
              />
            );
          case "STATS_COLUMN":
            return (
              <StatsColumnSlide
                key={key}
                slide={asStats(slide)}
                {...common}
              />
            );
          case "NUMBERED_LIST":
            return (
              <NumberedListSlide
                key={key}
                slide={asNumberedList(slide)}
                {...common}
              />
            );
          case "TEST_ITEMS":
            return (
              <TestItemsSlide
                key={key}
                slide={asTestItems(slide)}
                {...common}
              />
            );
          case "THREE_COLUMN":
            return (
              <ThreeColumnSlide
                key={key}
                slide={asThreeColumn(slide)}
                {...common}
              />
            );
          case "SCHEDULE_GRID":
            return (
              <ScheduleGridSlide
                key={key}
                slide={asScheduleGrid(slide)}
                {...common}
              />
            );
          case "LOCATION_THREE_COL":
            return (
              <LocationThreeColSlide
                key={key}
                slide={asLocationThreeCol(slide)}
                {...common}
              />
            );
          case "CLOSING":
            return (
              <ClosingSlide
                key={key}
                slide={asClosing(slide)}
                treatment={treatment}
                {...common}
              />
            );
          default:
            return null;
        }
        })();

        return dividerStyle ? (
          <div key={key} style={dividerStyle}>
            {slideElement}
          </div>
        ) : (
          slideElement
        );
      })}
    </div>
  );
}

function buildFooterIdentity(t: TreatmentDeckMeta): string {
  const parts = [t.directorName, t.partnershipCredit].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
  return parts.join(" / ");
}

// Per-layout content narrowing. The validated shape is guaranteed at the API
// boundary by the Zod schemas in lib/treatment-content-schemas.ts; these
// helpers are the trust handoff into the typed component layer.

function chrome(s: TreatmentDeckSlide) {
  return {
    slotKey: s.slotKey,
    kicker: s.kicker,
    heading: s.heading,
    body: s.body,
    backgroundImageUrl: s.backgroundImageUrl,
    backgroundCropPosition: s.backgroundCropPosition,
    overlayDirection: s.overlayDirection,
  };
}

function asObject(value: SlideContentJson): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asCover(s: TreatmentDeckSlide) {
  return { ...chrome(s), content: asObject(s.content) as unknown as CoverContent };
}

function asStats(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: StatsColumnContent = {
    stats: Array.isArray(raw.stats) ? (raw.stats as StatsColumnContent["stats"]) : [],
  };
  return { ...chrome(s), content };
}

function asNumberedList(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: NumberedListContent = {
    items: Array.isArray(raw.items) ? (raw.items as string[]) : [],
    tagline: typeof raw.tagline === "string" ? raw.tagline : undefined,
  };
  return { ...chrome(s), content };
}

function asTestItems(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: TestItemsContent = {
    items: Array.isArray(raw.items) ? (raw.items as TestItemsContent["items"]) : [],
    safetyNote: typeof raw.safetyNote === "string" ? raw.safetyNote : undefined,
  };
  return { ...chrome(s), content };
}

function asThreeColumn(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: ThreeColumnContent = {
    columns: Array.isArray(raw.columns) ? (raw.columns as ThreeColumnContent["columns"]) : [],
    experience:
      raw.experience && typeof raw.experience === "object" && !Array.isArray(raw.experience)
        ? (raw.experience as ThreeColumnContent["experience"])
        : undefined,
  };
  return { ...chrome(s), content };
}

function asScheduleGrid(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: ScheduleGridContent = {
    prep: Array.isArray(raw.prep) ? (raw.prep as ScheduleGridContent["prep"]) : [],
    shoot: Array.isArray(raw.shoot) ? (raw.shoot as ScheduleGridContent["shoot"]) : [],
    safetyNote: typeof raw.safetyNote === "string" ? raw.safetyNote : undefined,
  };
  return { ...chrome(s), content };
}

function asLocationThreeCol(s: TreatmentDeckSlide) {
  const raw = asObject(s.content);
  const content: LocationThreeColContent = {
    columns: Array.isArray(raw.columns)
      ? (raw.columns as LocationThreeColContent["columns"])
      : [],
  };
  return { ...chrome(s), content };
}

function asClosing(s: TreatmentDeckSlide) {
  return { ...chrome(s), content: asObject(s.content) as unknown as ClosingContent };
}
