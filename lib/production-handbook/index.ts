import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import type { HandbookArticle, HandbookStage } from "./types";
import adIdAndCommercialDeliverySpecs from "./articles/ad-id-and-commercial-delivery-specs";
import certificateOfInsuranceForFilmShoots from "./articles/certificate-of-insurance-for-film-shoots";
import changeOrdersAndRevisionRounds from "./articles/change-orders-and-revision-rounds";
import commercialPreProductionTimeline from "./articles/commercial-pre-production-timeline";
import filmCrewPositions from "./articles/film-crew-positions";
import filmProductionGlossary from "./articles/film-production-glossary";
import howMuchDoesACommercialCost from "./articles/how-much-does-a-commercial-cost";
import howToMakeACallSheet from "./articles/how-to-make-a-call-sheet";
import videoProductionBriefQuestions from "./articles/video-production-brief-questions";
import videoUsageRightsAndBuyouts from "./articles/video-usage-rights-and-buyouts";

export type {
  HandbookArticle,
  HandbookBlock,
  HandbookSection,
  HandbookSource,
  HandbookStage,
} from "./types";

export const HANDBOOK_BASE_PATH = `${RESOURCE_BASE_PATH}/handbook`;

/** The order a job runs in. The hub groups articles by stage in this order. */
export const HANDBOOK_STAGES: HandbookStage[] = [
  "Before the bid",
  "Prep",
  "Shoot day",
  "Post and delivery",
  "Reference",
];

/** Listed in reading order within each stage. */
export const handbookArticles: HandbookArticle[] = [
  videoProductionBriefQuestions,
  howMuchDoesACommercialCost,
  videoUsageRightsAndBuyouts,
  commercialPreProductionTimeline,
  filmCrewPositions,
  certificateOfInsuranceForFilmShoots,
  howToMakeACallSheet,
  changeOrdersAndRevisionRounds,
  adIdAndCommercialDeliverySpecs,
  filmProductionGlossary,
];

export function getHandbookArticle(slug: string): HandbookArticle | undefined {
  return handbookArticles.find((article) => article.slug === slug);
}

export function handbookPath(slug: string): string {
  return `${HANDBOOK_BASE_PATH}/${slug}`;
}

export function handbookCanonical(slug: string): string {
  return `https://production-engine.com${handbookPath(slug)}`;
}

export function getRelatedHandbookArticles(article: HandbookArticle): HandbookArticle[] {
  return article.related
    .map((slug) => getHandbookArticle(slug))
    .filter((related): related is HandbookArticle => Boolean(related));
}

/** The latest review date across the handbook, for the hub and the sitemap. */
export function handbookLastUpdated(): string {
  return handbookArticles
    .map((article) => article.updated)
    .sort()
    .at(-1) as string;
}
