/**
 * Typed content shapes per TreatmentSlideLayout. Each layout component
 * narrows the slide.content JSON to the matching interface here. Zod runtime
 * validation lives in lib/treatment-content-schemas.ts and is enforced at
 * the API boundary; the UI trusts the typed shape after that gate.
 */

export interface CoverContent {
  titleTop?: string;
  titleAccent?: string;
  titleBottom?: string;
  primaryTagline?: string;
  secondaryTagline?: string;
}

export interface StatItem {
  num: string;
  label: string;
}

export interface StatsColumnContent {
  stats: StatItem[];
}

export interface NumberedListContent {
  items: string[];
  tagline?: string;
}

export interface TestItem {
  header: string;
  tagline?: string;
  desc: string;
}

export interface TestItemsContent {
  items: TestItem[];
  safetyNote?: string;
}

export interface ColumnItem {
  title: string;
  text: string;
}

export interface ThreeColumnContent {
  columns: ColumnItem[];
  experience?: ColumnItem;
}

export interface ScheduleRow {
  title: string;
  date: string;
  desc: string;
}

export interface ScheduleGridContent {
  prep: ScheduleRow[];
  shoot: ScheduleRow[];
  safetyNote?: string;
}

export interface LocationThreeColContent {
  columns: ColumnItem[];
}

export interface ClosingContent {
  closingHeading?: string;
  closingHeadingLine2?: string;
}

/**
 * Shared chrome props every slide layout consumes. The renderer in
 * TreatmentDeck.tsx narrows slide.content to the matching shape per
 * layoutType before passing it down.
 */
export interface SlideChrome<TContent> {
  slide: {
    slotKey: string;
    kicker: string | null;
    heading: string | null;
    body: string | null;
    backgroundImageUrl: string | null;
    backgroundCropPosition: string | null;
    overlayDirection: string | null;
    content: TContent;
  };
  pageNumber?: number;
  totalPages?: number;
  /** Tenant identity rendered in footer (director name / client credit). */
  footerIdentity?: string;
  /** Brand corner watermark image URL (optional). */
  cornerLogoUrl?: string | null;
}
