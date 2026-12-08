/**
 * The public marketplace at /marketplace: what Production Engine connects to,
 * and the other apps in the family.
 *
 * Every connection here is one a workspace can really connect on
 * /app/system/integrations, and its card text is the in-app card's own
 * wording. The Google, Vimeo, Frame.io and QuickBooks rows read their name and
 * description from lib/integrations/catalog.ts rather than repeating them,
 * because the QuickBooks description drifted once already (see the comment on
 * its catalog entry) and a public page is the worst place for that to happen
 * again. tests/platform/marketplace-listings.test.ts holds the rest: every
 * catalog provider has a listing, every "Connect" anchor exists on the
 * in-app page, and every plan line matches lib/billing/plan-features.ts.
 *
 * A listing the deployment cannot back is left off: a sign-in with no client
 * credentials, or an app with no link yet.
 * There are no "coming soon" cards.
 */
import { PLAN_CATALOG } from "@/lib/billing/catalog";
import { minimumPlanTier, type PlanFeature } from "@/lib/billing/plan-features";
import {
  getCustomerIntegrationProvider,
  getOAuthIntegrationProvider,
  hasOAuthClientCredentials,
  type CustomerIntegrationId,
} from "@/lib/integrations/catalog";
import { plaidConfigured } from "@/lib/plaid";
import { quickBooksConfigured } from "@/lib/quickbooks";
import { CALLSHEET_CANONICAL_URL, CALLSHEET_PRODUCT_NAME } from "@/lib/entity";

export const MARKETPLACE_PATH = "/marketplace";
export const INTEGRATIONS_PATH = "/app/system/integrations";
/** The way to the integrations page in the app's own menu (lib/app-nav.ts). */
export const INTEGRATIONS_MENU_TRAIL = "Account menu, Company Settings, Integrations";

export type ConnectionGroup = "People and schedule" | "Files and footage" | "Money" | "Assistants and developers";

export const CONNECTION_GROUPS: readonly ConnectionGroup[] = [
  "People and schedule",
  "Files and footage",
  "Money",
  "Assistants and developers",
];

export const CONNECTION_GROUP_BLURB: Record<ConnectionGroup, string> = {
  "People and schedule": "Bring your contacts in and send your shoot days out.",
  "Files and footage":
    "Let Assistant Producer read the scripts, cuts and client notes you already keep somewhere else.",
  Money: "Bring budgets and bank activity in, and send clients and invoices to your books.",
  "Assistants and developers":
    "Ask about your jobs in chat, or send your workspace's events and data to your own software.",
};

export interface ConnectionListing {
  slug: string;
  name: string;
  group: ConnectionGroup;
  /** One line for the index and the detail page lead. */
  summary: string;
  /** What moves, which way, and what stays where. */
  details: { title: string; body: string }[];
  /** Absent when every plan has it. */
  planFeature?: PlanFeature;
  /** The element id on /app/system/integrations that "Connect" scrolls to. */
  anchor: string;
  /** A public guide for it, when one exists. */
  guide?: { href: string; label: string };
  /**
   * Set when the connection is made somewhere other than the workspace's
   * integrations page, so a visitor's main button goes to a page they can
   * open signed out. Claude and ChatGPT connect from their own directories.
   */
  connectElsewhere?: { href: string; label: string; where: string };
  /** False when this deployment cannot offer it. */
  available: () => boolean;
}

export interface AppListing {
  name: string;
  summary: string;
  href: string;
}

/** The in-app integrations page says this under its title. */
const KEEPS_RECORDS = {
  title: "If you disconnect",
  body: "Records already brought in stay in Production Engine.",
};

/** The catalog's name and description, the same words the in-app card shows. */
function fromCatalog(id: CustomerIntegrationId): { name: string; summary: string } {
  const provider = getCustomerIntegrationProvider(id);
  if (!provider) throw new Error(`No integration catalog entry for ${id}`);
  return { name: provider.name, summary: provider.description };
}

function oauthReady(id: CustomerIntegrationId): () => boolean {
  return () => {
    const provider = getOAuthIntegrationProvider(id);
    return provider != null && hasOAuthClientCredentials(provider);
  };
}

/** Connect anchor for a row of the in-app list (components/system/IntegrationsManager.tsx). */
export function catalogAnchor(id: CustomerIntegrationId): string {
  return `connect-${id}`;
}

const always = () => true;

export const CONNECTION_LISTINGS: readonly ConnectionListing[] = [
  {
    slug: "google-contacts",
    ...fromCatalog("google_people"),
    group: "People and schedule",
    details: [
      { title: "Comes in", body: "Contacts from your Google account become People: clients, crew and vendors." },
      { title: "Read only", body: "Production Engine reads your contacts. Nothing is changed in Google." },
      KEEPS_RECORDS,
    ],
    anchor: catalogAnchor("google_people"),
    available: oauthReady("google_people"),
  },
  {
    slug: "google-calendar",
    ...fromCatalog("google_calendar"),
    group: "People and schedule",
    details: [
      { title: "Goes out", body: "Shoot days are added to your Google Calendar, and updated when they change." },
    ],
    anchor: catalogAnchor("google_calendar"),
    available: oauthReady("google_calendar"),
  },
  {
    slug: "google-drive",
    ...fromCatalog("google_drive"),
    group: "Files and footage",
    details: [
      { title: "Comes in", body: "Assistant Producer can search and read scripts, treatments, brand books and project files." },
      { title: "Your choice", body: "Production Engine sees only the Drive files you pick for it." },
    ],
    anchor: catalogAnchor("google_drive"),
    available: oauthReady("google_drive"),
  },
  {
    slug: "vimeo",
    ...fromCatalog("vimeo"),
    group: "Files and footage",
    details: [
      { title: "Comes in", body: "Assistant Producer can find your videos, their comments, transcripts and viewing data." },
      { title: "Read only", body: "Production Engine does not upload, edit or delete anything on Vimeo." },
    ],
    anchor: catalogAnchor("vimeo"),
    available: oauthReady("vimeo"),
  },
  {
    slug: "frame-io",
    ...fromCatalog("frameio"),
    group: "Files and footage",
    details: [
      { title: "Comes in", body: "Review links, client comments and version history for your cuts." },
      KEEPS_RECORDS,
    ],
    anchor: catalogAnchor("frameio"),
    available: oauthReady("frameio"),
  },
  {
    slug: "quickbooks",
    ...fromCatalog("quickbooks"),
    name: "QuickBooks Online",
    group: "Money",
    details: [
      { title: "Goes out", body: "Clients and invoices are sent to QuickBooks Online." },
      { title: "Stays here", body: "Payments are recorded in Production Engine. They are not read back from QuickBooks." },
      { title: "Who connects it", body: "A workspace owner or admin." },
    ],
    planFeature: "quickbooks",
    anchor: catalogAnchor("quickbooks"),
    available: quickBooksConfigured,
  },
  {
    slug: "bank-feed",
    name: "Bank feed (Plaid)",
    group: "Money",
    summary: "A read-only bank feed for cash, spending to sort, and invoice and crew payments.",
    details: [
      { title: "Comes in", body: "Transactions from the bank accounts you connect through Plaid, shown under Money, Bank." },
      { title: "Read only", body: "Production Engine cannot move money or change anything at your bank." },
    ],
    planFeature: "bankFeed",
    anchor: "connect-bank-feed",
    available: plaidConfigured,
  },
  {
    slug: "saturation",
    name: "Saturation",
    group: "Money",
    summary: "Import a Saturation budget as a new project.",
    details: [
      { title: "Comes in", body: "A Saturation budget becomes a new Production Engine project." },
      { title: "Read only", body: "Nothing is changed in Saturation." },
    ],
    anchor: "connect-saturation",
    available: always,
  },
  {
    slug: "google-sheets",
    ...fromCatalog("google_sheets"),
    group: "Money",
    details: [
      { title: "Goes out", body: "A live workbook of your projects, budgets and invoices." },
      { title: "Comes in", body: "People and budget lines from a sheet you pick." },
    ],
    anchor: catalogAnchor("google_sheets"),
    available: oauthReady("google_sheets"),
  },
  {
    slug: "claude-and-chatgpt",
    name: "Claude and ChatGPT",
    group: "Assistants and developers",
    summary:
      "Ask about your jobs in plain language: what's shooting this week, what's over budget, who still owes paperwork.",
    details: [
      {
        title: "What it reads",
        body: "Shoot days, crew paperwork, budgets against actuals, purchase orders, invoices, deliverables and your bid pipeline.",
      },
      {
        title: "What it can change",
        body: "In Claude it can start a priced estimate from a description, if you allow that when you connect. Apart from that it cannot create, change, approve, send or pay anything.",
      },
      {
        title: "In ChatGPT",
        body: "Read-only. It answers the same questions about shoot days, budgets, invoices and deliverables, without the bank feed or estimates.",
      },
    ],
    planFeature: "connector",
    anchor: "connect-claude",
    connectElsewhere: {
      href: "/connect",
      label: "Connect in Claude or ChatGPT",
      where:
        "From Production Engine's listing in Claude's connector directory or in ChatGPT's plugin directory. Sign in to Production Engine and click Allow.",
    },
    available: always,
  },
  {
    slug: "webhooks-and-slack",
    name: "Webhooks and Slack",
    group: "Assistants and developers",
    summary: "Post events to Slack or any HTTPS address. Retries for a day.",
    details: [
      { title: "Goes out", body: "Events from your workspace, posted to a Slack channel or an HTTPS address you choose." },
      { title: "If it fails", body: "A delivery that fails is retried for a day." },
    ],
    anchor: "connect-webhooks",
    guide: { href: "/developers/webhooks", label: "Webhook docs" },
    available: always,
  },
  {
    slug: "developer-api",
    name: "Developer tokens",
    group: "Assistants and developers",
    summary: "Read-only tokens for Claude Code, Cursor and other MCP clients, and for your own software.",
    details: [
      {
        title: "What it reads",
        body: "Your workspace's data, through the MCP server and, where it is switched on, the REST API with the scopes you choose.",
      },
      { title: "Read only", body: "A token reads. It acts as the admin who made it and cannot change anything." },
    ],
    planFeature: "connector",
    anchor: "connect-api",
    guide: { href: "/developers", label: "Developer docs" },
    available: always,
  },
];

export const APP_LISTINGS: readonly AppListing[] = [
  {
    name: CALLSHEET_PRODUCT_NAME,
    summary: "Call sheets the crew confirms, including Sun Path.",
    href: CALLSHEET_CANONICAL_URL,
  },
  // GLM Rentals joins as a link-out card once its link and line arrive (owner
  // decision 2026-10-29). No rentals come into Production Engine: the
  // 2026-09-18 ruling stands.
];

/** What this deployment can offer right now. */
export function availableConnections(): ConnectionListing[] {
  return CONNECTION_LISTINGS.filter((listing) => listing.available());
}

export function availableApps(): readonly AppListing[] {
  return APP_LISTINGS;
}

export function getConnectionListing(slug: string): ConnectionListing | null {
  const listing = CONNECTION_LISTINGS.find((entry) => entry.slug === slug);
  return listing && listing.available() ? listing : null;
}

export function connectionPath(slug: string): string {
  return `${MARKETPLACE_PATH}/${slug}`;
}

export function connectHref(listing: ConnectionListing): string {
  return listing.connectElsewhere?.href ?? `${INTEGRATIONS_PATH}#${listing.anchor}`;
}

/** The plan sentence a listing shows, from the same rule that gates it. */
export function planLine(listing: ConnectionListing): string {
  // Never "including Free": the Free plan is not on the public site yet
  // (PUBLISHED_PLAN_KEYS in lib/billing/catalog.ts), and naming it here would.
  if (!listing.planFeature) return "Every plan.";
  // One plan is sold and it carries every feature, so the line names it alone
  // rather than "X and above".
  const plan = PLAN_CATALOG[minimumPlanTier(listing.planFeature)].name;
  const line = `The ${plan} plan.`;
  return listing.planFeature === "bankFeed"
    ? `${line} The feed starts once the plan's first payment goes through.`
    : line;
}
