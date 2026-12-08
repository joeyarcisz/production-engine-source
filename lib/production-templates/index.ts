/**
 * Free production templates: the public pages at /production-resources/templates.
 *
 * Each page is a thin layer of search copy over a template that already lives
 * in the product's document library (lib/production-document-library.ts). The
 * fields, the Excel download and the fill-in form all come from that one
 * schema, so the free template and the in-app document never drift apart.
 *
 * Library templates carry a `source` record (an internal knowledge-base
 * filename and hash). It must never reach a public page, a client bundle or a
 * downloaded file, so every public read goes through libraryTemplateFor(),
 * which strips it.
 */
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import type { ProductionDocumentSchema } from "@/lib/production-document-library-types";

export const TEMPLATES_BASE_PATH = `${RESOURCE_BASE_PATH}/templates`;

/** A library template with the internal `source` record removed. */
export type PublicProductionTemplate = ProductionDocumentSchema;

export interface ProductionTemplateFaq {
  question: string;
  answer: string;
}

export interface ProductionTemplatePage {
  /** Public URL segment, e.g. "call-sheet-template". */
  slug: string;
  /** The document library template the fields come from. */
  librarySlug: string;
  /** The handbook guide that explains the craft behind this document. */
  handbookSlug: string;
  /** The /features page for the product feature that does this job. */
  featureSlug: string;
  /** Worksheet name in the Excel file. Excel caps sheet names at 31 characters. */
  sheetName: string;
  metaTitle: string;
  description: string;
  /** The page H1. */
  title: string;
  dek: string;
  searchIntents: string[];
  /** ISO date the copy was last reviewed. */
  updated: string;
  steps: string[];
  faqs: ProductionTemplateFaq[];
  productNote: string;
}

const UPDATED = "2026-12-02";

const LIBRARY_SENTENCE =
  "This template is also in Production Engine's document library, where you can fill it in and save it to a project.";

const FREE_FAQ: ProductionTemplateFaq = {
  question: "Is this template free?",
  answer:
    "Yes. The Excel file and the fill-in version on this page are free, with no sign-up and no email address. Change the file however your production needs.",
};

export const productionTemplatePages: ProductionTemplatePage[] = [
  {
    slug: "call-sheet-template",
    librarySlug: "starter-call-sheet",
    handbookSlug: "how-to-make-a-call-sheet",
    featureSlug: "call-sheet-software",
    sheetName: "Call Sheet",
    metaTitle: "Free Call Sheet Template (Excel or PDF)",
    description:
      "A free call sheet template for commercial and video shoots. Download it as an Excel file, or fill it in your browser and save it as a PDF. No sign-up.",
    title: "Free call sheet template",
    dek: "A call sheet for one shoot day: crew and talent calls, the run of the day, the location, parking, weather, the nearest hospital and the people to call. Download it as an Excel file, or fill it in on this page and save it as a PDF.",
    searchIntents: [
      "call sheet template",
      "free call sheet template",
      "call sheet template excel",
      "call sheet template pdf",
      "film call sheet template",
    ],
    updated: UPDATED,
    steps: [
      "Start from the shooting schedule. Copy that day's setups, locations and order into the schedule table.",
      "Set the general crew call, then each department's and each performer's call. Talent usually comes in earlier for hair, makeup and wardrobe.",
      "Fill in the location, parking and basecamp, the weather with sunrise and sunset, and the nearest hospital with its route. Check the hospital yourself; do not copy it from the last job.",
      "Add the emergency contact and any safety notes for the day, such as stunts, drones, water, heat or night work.",
      "Send it the evening before and ask every person to confirm they have it. Phone anyone who has not confirmed.",
    ],
    faqs: [
      FREE_FAQ,
      {
        question: "Can I fill in the call sheet online?",
        answer:
          "Yes. Fill in the form on this page, then choose Print or save as PDF. Nothing you type is sent anywhere or saved, so print or save before you leave the page.",
      },
      {
        question: "What should a call sheet include?",
        answer:
          "This template covers the shoot date and general crew call, the location, parking and basecamp, the schedule, crew and talent calls, weather with sunrise and sunset, the nearest hospital and its route, an emergency contact and safety notes. The full call sheet guide explains what goes in each block.",
      },
      {
        question: "Does it work in Google Sheets or Numbers?",
        answer:
          "Yes. The download is a standard .xlsx file that opens in Microsoft Excel, Google Sheets and Apple Numbers.",
      },
    ],
    productNote: `${LIBRARY_SENTENCE} For a full call sheet, Production Engine pulls in the crew and cast already on the project and fills in weather and sun times for the sheet's date and location.`,
  },
  {
    slug: "creative-brief-template",
    librarySlug: "starter-creative-brief",
    handbookSlug: "video-production-brief-questions",
    featureSlug: "production-estimating-software",
    sheetName: "Creative Brief",
    metaTitle: "Free Video Creative Brief Template (Excel or PDF)",
    description:
      "A free creative brief template for video and commercial work: objective, audience, message, deliverables, budget range and approvals. Excel or PDF, no sign-up.",
    title: "Free creative brief template for video",
    dek: "One document that gets the client and the production company to agree on the objective, the audience, the single message, the deliverables and who approves what. Download it as an Excel file, or fill it in on this page and save it as a PDF.",
    searchIntents: [
      "creative brief template",
      "video creative brief template",
      "video production brief template",
      "free creative brief template",
      "commercial creative brief template",
    ],
    updated: UPDATED,
    steps: [
      "Write the business objective and the communication objective in a sentence or two each.",
      "Describe the audience as people: who they are, what they believe now and what should change after they see the work.",
      "Write the message as one line. Put the proof under reasons to believe and the tone under brand voice.",
      "List every deliverable with its format, quantity and due date, and add the mandatories and constraints.",
      "Add the budget range and the launch date, then each approval stage with its approver and due date.",
    ],
    faqs: [
      {
        question: "What is a creative brief for video?",
        answer:
          "A short document, written before anyone scripts or bids, that sets the objective, audience, message, deliverables and approvals for a piece of video. The work is checked against it at every review.",
      },
      {
        question: "How long should a creative brief be?",
        answer:
          "One to two pages for most jobs. It is a decision document, not a deck: if a section runs long, the decision behind it is probably not made yet.",
      },
      {
        question: "Should the brief include a budget?",
        answer:
          "Include a range. A production company can only recommend an approach once it knows the range, and a range with its assumptions written down saves a round of bids that miss.",
      },
      FREE_FAQ,
    ],
    productNote: `${LIBRARY_SENTENCE} From a written job description, Production Engine's estimator drafts line items, assumptions and a total for each option on your own rate card, for a producer to check.`,
  },
  {
    slug: "change-order-template",
    librarySlug: "starter-change-order",
    handbookSlug: "change-orders-and-revision-rounds",
    featureSlug: "production-budgeting-software",
    sheetName: "Change Order",
    metaTitle: "Free Change Order Template for Video Production",
    description:
      "A free change order template for video production: the requested change, its cost and schedule impact, the revised total and an approval deadline. Excel or PDF.",
    title: "Free change order template for video production",
    dek: "A change order records a change to the agreed scope before the extra work starts: what changed, who asked for it, what it does to the cost and the schedule, and the new total. Download it as an Excel file, or fill it in on this page and save it as a PDF.",
    searchIntents: [
      "change order template",
      "video production change order template",
      "change order form",
      "free change order template",
      "production change order",
    ],
    updated: UPDATED,
    steps: [
      "Give the change order a number and name the agreement or statement of work it changes.",
      "Describe the original scope and the requested change in plain words, and record who requested it.",
      "Enter the cost change, the schedule change and the revised total.",
      "Set an approval deadline. Do not start the extra work until the change is approved in writing.",
      "Paste in your own agreement wording. The template has no legal language of its own; have your attorney review the wording you use.",
    ],
    faqs: [
      {
        question: "When do you need a change order?",
        answer:
          "When the client asks for something outside the agreed scope, such as another deliverable, another shoot day or a new location. Revisions inside the rounds the agreement already includes do not need one; a round beyond them does.",
      },
      {
        question: "Should a change order be signed before the work starts?",
        answer:
          "Yes. Approval after the work is done turns a scope change into a billing dispute. Get the change approved in writing first, then do the work.",
      },
      {
        question: "Is this a legal contract?",
        answer:
          "No. It is a working form with a place for your own agreement wording, which it does not supply. This page is general guidance, not legal advice; have an attorney review the terms you use.",
      },
      FREE_FAQ,
    ],
    productNote: `${LIBRARY_SENTENCE} Change orders there are submitted, approved or rejected against the job, so the agreement lives in the record.`,
  },
  {
    slug: "certificate-of-insurance-request-template",
    librarySlug: "starter-certificate-of-insurance-request",
    handbookSlug: "certificate-of-insurance-for-film-shoots",
    featureSlug: "crew-management-software",
    sheetName: "COI Request",
    metaTitle: "Free Certificate of Insurance Request Template for Shoots",
    description:
      "A free certificate of insurance (COI) request template for film and video shoots: certificate holder, coverage, additional insured and dates. Excel or PDF.",
    title: "Free certificate of insurance request template",
    dek: "Use it to ask your broker for a certificate of insurance (COI) for a location, a permit office, a rental house or a stage. It collects the certificate holder, the coverage asked for, the additional insured wording and the date you need it by. Download it as an Excel file, or fill it in on this page and save it as a PDF.",
    searchIntents: [
      "certificate of insurance request template",
      "coi request template",
      "certificate of insurance request form",
      "film production certificate of insurance",
      "coi request for film shoot",
    ],
    updated: UPDATED,
    steps: [
      "Enter the certificate holder's exact legal name and address. A name that does not match is a common reason a COI is sent back.",
      "Copy the coverage, limits and additional insured requirement from the location or vendor's request, and paste any required wording exactly as written.",
      "Add the project or location and the coverage dates, including any prep or strike days.",
      "Send it to your broker with a needed-by date that leaves time for corrections.",
      "When the certificate comes back, check the names, dates, limits and endorsement against the request, and track each one as Requested, Issued and Verified.",
    ],
    faqs: [
      {
        question: "Who issues a certificate of insurance?",
        answer:
          "Your insurance broker issues it from your policy. A production cannot issue its own certificate, so send the request to your broker, not to the carrier.",
      },
      {
        question: "What is a certificate holder?",
        answer:
          "The person or company the certificate is made out to, such as a location owner or a rental house. Being the certificate holder does not by itself make them an additional insured.",
      },
      {
        question: "What does additional insured mean?",
        answer:
          "Another party is added to your policy's coverage, usually by an endorsement, not just named on the certificate. Confirm the wording with your broker. This page is general guidance, not insurance advice.",
      },
      FREE_FAQ,
    ],
    productNote: `${LIBRARY_SENTENCE} Production Engine also tracks COI requests and COI records for each production, so a missing certificate shows up before the shoot day.`,
  },
];

export function getProductionTemplatePage(slug: string): ProductionTemplatePage | undefined {
  return productionTemplatePages.find((page) => page.slug === slug);
}

/**
 * The library template behind a public page, with `source` removed. Throws if
 * the library slug is missing so a renamed library template fails the build
 * instead of shipping an empty page.
 */
export function libraryTemplateFor(page: ProductionTemplatePage): PublicProductionTemplate {
  const template = getProductionDocumentTemplate(page.librarySlug);
  if (!template) {
    throw new Error(`Production template ${page.slug} names a missing library template ${page.librarySlug}`);
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { source: _source, ...publicTemplate } = template;
  return publicTemplate;
}

export function templatePath(slug: string): string {
  return `${TEMPLATES_BASE_PATH}/${slug}`;
}

export function templateCanonical(slug: string): string {
  return `https://production-engine.com${templatePath(slug)}`;
}

export function templateDownloadPath(slug: string): string {
  return `${templatePath(slug)}/download`;
}

/** The latest review date across the templates, for the hub and the sitemap. */
export function templatesLastUpdated(): string {
  return productionTemplatePages
    .map((page) => page.updated)
    .sort()
    .at(-1) as string;
}

/** The template page that goes with a handbook guide, if there is one. */
export function templateForHandbookSlug(handbookSlug: string): ProductionTemplatePage | undefined {
  return productionTemplatePages.find((page) => page.handbookSlug === handbookSlug);
}
