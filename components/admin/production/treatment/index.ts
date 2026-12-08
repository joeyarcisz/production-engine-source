export { TreatmentDeck } from "./TreatmentDeck";
export type {
  TreatmentDeckProps,
  TreatmentDeckSlide,
  TreatmentDeckMeta,
} from "./TreatmentDeck";

export { CoverSlide } from "./slides/CoverSlide";
export { StatsColumnSlide } from "./slides/StatsColumnSlide";
export { NumberedListSlide } from "./slides/NumberedListSlide";
export { TestItemsSlide } from "./slides/TestItemsSlide";
export { ThreeColumnSlide } from "./slides/ThreeColumnSlide";
export { ScheduleGridSlide } from "./slides/ScheduleGridSlide";
export { LocationThreeColSlide } from "./slides/LocationThreeColSlide";
export { ClosingSlide } from "./slides/ClosingSlide";

export type {
  ClosingContent,
  ColumnItem,
  CoverContent,
  LocationThreeColContent,
  NumberedListContent,
  ScheduleGridContent,
  ScheduleRow,
  SlideChrome,
  StatItem,
  StatsColumnContent,
  TestItem,
  TestItemsContent,
  ThreeColumnContent,
} from "./slides/types";

export {
  TREATMENT_TOKENS,
  SLIDE_DIMENSIONS,
  OVERLAY_PRESETS,
  DEFAULT_OVERLAY,
  overlayForDirection,
} from "./slide-tokens";
