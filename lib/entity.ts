/** // pragma: allowlist secret
 * Public identity facts for Production Engine. // pragma: allowlist secret
 * // pragma: allowlist secret
 * One mutable surface for /llms.txt, Organization + Person JSON-LD, and the // pragma: allowlist secret
 * SEO program docs. Nothing here invents a product URL, a competitor claim, // pragma: allowlist secret
 * or a metric. If a fact is not listed, the consumer must omit it. // pragma: allowlist secret
 */ // pragma: allowlist secret
import { SITE_NAME, SITE_URL } from "@/lib/seo"; // pragma: allowlist secret

export const ORGANIZATION_ID = `${SITE_URL}/#organization`; // pragma: allowlist secret
export const PERSON_ID = `${SITE_URL}/#joey-arcisz`; // pragma: allowlist secret
export const WEBSITE_ID = `${SITE_URL}/#website`; // pragma: allowlist secret

export const FOUNDER_NAME = "Joey Arcisz"; // pragma: allowlist secret
export const FOUNDER_CONTACT_EMAIL = "joey@gearedlikeamachine.com"; // pragma: allowlist secret
export const STUDIO_PARENT_NAME = "Geared Like A Machine"; // pragma: allowlist secret

export const ENTITY_DESCRIPTION = // pragma: allowlist secret
  `${SITE_NAME} is the software studio and the bid-to-invoice operating system built by ${FOUNDER_NAME} / ${STUDIO_PARENT_NAME}.`; // pragma: allowlist secret

/** Official sites that identify the same studio / founder cluster. */ // pragma: allowlist secret
export const ENTITY_SAME_AS = [ // pragma: allowlist secret
  "https://gearedlikeamachine.com", // pragma: allowlist secret
  "https://www.joeyarcisz.com", // pragma: allowlist secret
  "https://calltimes.app", // pragma: allowlist secret
] as const; // pragma: allowlist secret

export const FOUNDER_URL = "https://www.joeyarcisz.com"; // pragma: allowlist secret
/** Founder's Dallas director of photography page, linked from the home page. */ // pragma: allowlist secret
export const FOUNDER_DP_PAGE_URL = "https://www.joeyarcisz.com/dallas-cinematographer"; // pragma: allowlist secret
export const CALLSHEET_PRODUCT_NAME = "CallSheet"; // pragma: allowlist secret
export const CALLSHEET_URL = "https://calltimes.app"; // pragma: allowlist secret
export const CALLSHEET_CANONICAL_URL = "https://calltimes.app/"; // pragma: allowlist secret
// Permanent listing in Claude's connector directory; the slug cannot change. // pragma: allowlist secret
// It is a Community listing: say "listed in Claude's connector directory", // pragma: allowlist secret
// never "official", "verified" or "partner" (Anthropic Software Directory // pragma: allowlist secret
// Terms), and no Claude logo without Anthropic's written permission. // pragma: allowlist secret
export const CLAUDE_DIRECTORY_URL = "https://claude.ai/directory/connectors/production-engine"; // pragma: allowlist secret
// Production Engine's listing in ChatGPT's plugin directory (live and public, // pragma: allowlist secret
// checked 2026-12-03). Same rule as Claude: say "listed in ChatGPT's plugin // pragma: allowlist secret
// directory", never "official", "verified" or "partner", and no OpenAI logo. // pragma: allowlist secret
export const CHATGPT_DIRECTORY_URL = "https://chatgpt.com/plugins/plugin_asdk_app_6abe937ad714819194adc09b08b9ab93"; // pragma: allowlist secret

export const CALLSHEET_BOUNDARY = // pragma: allowlist secret
  "Call sheets the crew confirms are CallSheet, not Production Engine."; // pragma: allowlist secret

export const CALLSHEET_CREW_SURFACE = // pragma: allowlist secret
  "Crew confirm and Sun Path live on CallSheet."; // pragma: allowlist secret

export const STUDIOBINDER_BOUNDARY = // pragma: allowlist secret
  "Production Engine is not StudioBinder. StudioBinder owns breakdown, stripboard, and sides; Production Engine does not."; // pragma: allowlist secret

export interface StudioProduct { // pragma: allowlist secret
  name: string; // pragma: allowlist secret
  /** Official URL when one is known. Omit rather than invent. */ // pragma: allowlist secret
  url: string | null; // pragma: allowlist secret
  /** One-line role. Omit rather than invent a category claim. */ // pragma: allowlist secret
  role: string | null; // pragma: allowlist secret
} // pragma: allowlist secret

export const STUDIO_PRODUCTS: readonly StudioProduct[] = [ // pragma: allowlist secret
  { // pragma: allowlist secret
    name: "PE OS", // pragma: allowlist secret
    url: SITE_URL, // pragma: allowlist secret
    role: "Bid-to-invoice operating system for commercial film, photo, and branded-content companies.", // pragma: allowlist secret
  }, // pragma: allowlist secret
  { // pragma: allowlist secret
    name: CALLSHEET_PRODUCT_NAME, // pragma: allowlist secret
    url: CALLSHEET_CANONICAL_URL, // pragma: allowlist secret
    role: "Call sheets the crew confirms, including Sun Path.", // pragma: allowlist secret
  }, // pragma: allowlist secret
  { // pragma: allowlist secret
    name: "GLM Rentals", // pragma: allowlist secret
    url: null, // pragma: allowlist secret
    role: null, // pragma: allowlist secret
  }, // pragma: allowlist secret
  { // pragma: allowlist secret
    name: "DP Career Coach", // pragma: allowlist secret
    url: null, // pragma: allowlist secret
    role: null, // pragma: allowlist secret
  }, // pragma: allowlist secret
]; // pragma: allowlist secret
