/**
 * The production handbook: free, evergreen how-to and reference pages for the
 * people who prep, shoot and deliver commercial work. They live under the
 * field guides at /production-resources/handbook, which robots.txt already
 * allows unconditionally.
 *
 * The field guides (lib/growth-content.ts) answer "which tool, which process".
 * The handbook answers the craft question a producer or coordinator types into
 * a search box: how to make a call sheet, what a COI must say, Ad-ID or ISCI.
 * Each article is plain data so the page template, the sitemap and the content
 * test all read the same record.
 */

/** Where in the life of a job a reader is when they need the article. The hub
 * lists articles in this order, so a reader can walk a job from brief to
 * delivery. */
export type HandbookStage =
  | "Before the bid"
  | "Prep"
  | "Shoot day"
  | "Post and delivery"
  | "Reference";

export type HandbookBlock =
  /** One paragraph of plain text. No markdown. */
  | { type: "paragraph"; text: string }
  /** A bulleted or numbered list of short plain-text items. */
  | { type: "list"; items: string[]; ordered?: boolean }
  /** Items a reader ticks off. Rendered with a box, not a bullet. */
  | { type: "checklist"; title?: string; items: string[] }
  /** A reference table. Every row has exactly one cell per column. */
  | { type: "table"; caption: string; columns: string[]; rows: string[][] }
  /** Terms and their meanings, for glossary-style sections. */
  | { type: "definitions"; items: Array<{ term: string; definition: string }> }
  /** A short aside: a warning, a rule of thumb, or a not-legal-advice line. */
  | { type: "note"; label: string; text: string };

export interface HandbookSection {
  /** Anchor id, lowercase kebab-case, unique within the article. */
  id: string;
  /** The H2. Phrase it the way a producer would ask it. */
  heading: string;
  blocks: HandbookBlock[];
}

/** A public page behind the figures in an article. */
export interface HandbookSource {
  /** The page or document, named the way a reader would cite it. */
  title: string;
  /** Who publishes it: a union, a government office, a news outlet. */
  publisher: string;
  /** The page itself, over https. */
  url: string;
  /** The date the source carries (published, effective or data year), as it shows it. */
  dated: string;
  /** When the figures were last confirmed on the page, YYYY-MM-DD. */
  checked: string;
}

export interface HandbookArticle {
  slug: string;
  stage: HandbookStage;
  /** Search result title, without the " | Production Engine" suffix. */
  metaTitle: string;
  /** Search result snippet, about 120 to 160 characters. */
  description: string;
  /** The H1. */
  title: string;
  /** The opening answer, one to three sentences, under the H1. */
  dek: string;
  /** The searches this page exists to answer. */
  searchIntents: string[];
  /** Last content review, YYYY-MM-DD. Shown on the page and in JSON-LD. */
  updated: string;
  sections: HandbookSection[];
  faqs: Array<{ question: string; answer: string }>;
  /** Other handbook slugs to show under "Keep reading". */
  related: string[];
  /**
   * What Production Engine does for this today, in one or two sentences.
   * Optional, and only ever a claim the shipped product makes true.
   */
  productNote?: string;
  /**
   * The /features page that does what productNote says, linked beside it.
   * A slug from lib/feature-content.ts; the content test checks it exists.
   */
  featureSlug?: string;
  /**
   * The public pages behind the article's figures, listed under "Sources".
   * Only an article that lists its sources may quote a dollar figure, and
   * each figure in the text names the source it came from.
   */
  sources?: HandbookSource[];
  /**
   * One or two sentences inviting the reader to price their own job, shown
   * after the opening section with a link to the estimator.
   */
  estimatorPrompt?: string;
}
