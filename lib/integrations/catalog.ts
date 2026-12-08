export type CustomerIntegrationId =
  | "google_people"
  | "google_drive"
  | "google_calendar"
  | "google_sheets"
  | "vimeo"
  | "frameio"
  | "quickbooks";

export type OAuthIntegrationId = Exclude<CustomerIntegrationId, "quickbooks">;

export interface CustomerIntegrationProvider {
  id: CustomerIntegrationId;
  name: string;
  description: string;
  connectLabel: string;
  syncLabel: string | null;
  autoSyncOnConnect: boolean;
  capabilities: readonly string[];
}

export interface OAuthIntegrationProvider
  extends CustomerIntegrationProvider {
  id: OAuthIntegrationId;
  authUrl: string;
  tokenUrl: string;
  apiBaseUrl: string;
  scopes: readonly string[];
  clientIdEnv: string;
  clientSecretEnv: string;
  tokenAuthMethod?: "client_secret_post" | "client_secret_basic";
  pkce?: "S256" | "plain";
  extraAuthParams?: Readonly<Record<string, string>>;
}

/** Shared by the Google rows; they sign in together as one Google. */
const GOOGLE_AUTH_PARAMS = {
  access_type: "offline",
  prompt: "consent",
  include_granted_scopes: "true",
} as const;

const PROVIDERS: readonly [
  OAuthIntegrationProvider,
  OAuthIntegrationProvider,
  OAuthIntegrationProvider,
  OAuthIntegrationProvider,
  OAuthIntegrationProvider,
  OAuthIntegrationProvider,
  CustomerIntegrationProvider,
] = [
  {
    id: "google_people",
    name: "Google Contacts",
    description:
      "Import clients, crew, and vendors into People. Existing records are merged, not overwritten.",
    connectLabel: "Connect Google Contacts",
    syncLabel: "Sync contacts",
    autoSyncOnConnect: true,
    capabilities: ["import_contacts"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    apiBaseUrl: "https://people.googleapis.com/v1",
    scopes: ["https://www.googleapis.com/auth/contacts.readonly"],
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
    extraAuthParams: GOOGLE_AUTH_PARAMS,
  },
  {
    id: "google_drive",
    name: "Google Drive",
    description:
      "Let Assistant Producer find scripts, treatments, brand books, and project files.",
    connectLabel: "Connect Google Drive",
    syncLabel: null,
    autoSyncOnConnect: false,
    capabilities: ["search_files", "read_files"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    apiBaseUrl: "https://www.googleapis.com/drive/v3",
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
    extraAuthParams: GOOGLE_AUTH_PARAMS,
  },
  {
    id: "google_calendar",
    name: "Google Calendar",
    description:
      "Add and update Production Engine shoot days in your Google Calendar.",
    connectLabel: "Connect Google Calendar",
    syncLabel: "Sync shoot days",
    autoSyncOnConnect: true,
    capabilities: ["mirror_schedule_days"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    apiBaseUrl: "https://www.googleapis.com/calendar/v3",
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
    extraAuthParams: GOOGLE_AUTH_PARAMS,
  },
  {
    /* The live workspace workbook and sheet imports (lib/google-sheets-*.ts).
       spreadsheets is what lets the sync rewrite tabs and read a picked sheet
       through the Sheets API; drive.file keeps Drive access to the files
       Production Engine created or the admin picked. */
    id: "google_sheets",
    name: "Google Sheets",
    description:
      "Keep a live workbook of projects, budgets and invoices, and import people and budget lines.",
    connectLabel: "Connect Google Sheets",
    syncLabel: null,
    autoSyncOnConnect: false,
    capabilities: ["export_workbook", "import_sheet"],
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    apiBaseUrl: "https://sheets.googleapis.com/v4",
    scopes: ["https://www.googleapis.com/auth/drive.file"],
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
    extraAuthParams: GOOGLE_AUTH_PARAMS,
  },
  {
    id: "vimeo",
    name: "Vimeo",
    description:
      "Let Assistant Producer find videos, comments, transcripts, and viewing data.",
    connectLabel: "Connect Vimeo",
    syncLabel: null,
    autoSyncOnConnect: false,
    capabilities: [
      "search_videos",
      "read_video_details",
      "read_comments",
      "read_text_tracks",
      "read_transcripts",
    ],
    authUrl: "https://api.vimeo.com/oauth/authorize",
    tokenUrl: "https://api.vimeo.com/oauth/access_token",
    apiBaseUrl: "https://api.vimeo.com",
    scopes: ["public", "private"],
    clientIdEnv: "VIMEO_OAUTH_CLIENT_ID",
    clientSecretEnv: "VIMEO_OAUTH_CLIENT_SECRET",
    tokenAuthMethod: "client_secret_basic",
  },
  {
    /* Frame.io V4 signs in through Adobe IMS as an OAuth Web App credential.
       IMS takes a confidential client's secret as HTTP Basic on
       /ims/token/v3, and it accepts PKCE from a web app without requiring
       it, so S256 is sent as defence in depth. offline_access is what makes
       IMS return a refresh token; without it the row dies within the hour. */
    id: "frameio",
    name: "Frame.io",
    description:
      "Bring review links, client comments, and version history for your cuts into Production Engine.",
    connectLabel: "Connect Frame.io",
    syncLabel: null,
    autoSyncOnConnect: false,
    capabilities: ["read_review_links", "read_comments", "read_versions"],
    authUrl: "https://ims-na1.adobelogin.com/ims/authorize/v2",
    tokenUrl: "https://ims-na1.adobelogin.com/ims/token/v3",
    apiBaseUrl: "https://api.frame.io/v4",
    // No "email" scope: Frame.io staff confirm accounts migrated to V4 early
    // get a 401 from every V4 endpoint when the IMS token carries it.
    scopes: ["openid", "profile", "offline_access", "additional_info.roles"],
    clientIdEnv: "FRAMEIO_OAUTH_CLIENT_ID",
    clientSecretEnv: "FRAMEIO_OAUTH_CLIENT_SECRET",
    tokenAuthMethod: "client_secret_basic",
    pkce: "S256",
  },
  {
    id: "quickbooks",
    name: "QuickBooks",
    /* This said "Sync customers, invoices, payments, and reconciliation
       status." Production Engine never reads a payment back from QuickBooks:
       /api/admin/quickbooks/sync/payments runs reconcileExportedClientInvoices,
       which re-reads EXPORTED INVOICES and raises drift alerts, and the crew
       payment and crew vendor exports are unconditional 501s.

       That exact claim was corrected on the settings card in 2026 and never
       reached this line, because the two lived on two pages over one
       QuickBooksConnection row. This is the customer-visible copy, so it was
       the wrong one of the pair to leave standing: a workspace reading it
       would wait for a client payment to appear on its own, and it never
       would. tests/platform/quickbooks-settings-honesty.test.ts holds the
       other half of the same promise. */
    description:
      "Send clients and invoices to QuickBooks Online. Payments stay in Production Engine.",
    connectLabel: "Connect QuickBooks",
    syncLabel: "Sync QuickBooks",
    autoSyncOnConnect: false,
    capabilities: [
      "sync_customers",
      "sync_invoices",
      "sync_payments",
      "reconcile",
    ],
  },
];

export const CUSTOMER_INTEGRATION_PROVIDERS = PROVIDERS;

const PROVIDER_BY_ID = new Map(
  PROVIDERS.map((provider) => [provider.id, provider]),
);

export function getCustomerIntegrationProvider(
  id: string,
): CustomerIntegrationProvider | null {
  return PROVIDER_BY_ID.get(id as CustomerIntegrationId) ?? null;
}

export function getOAuthIntegrationProvider(
  id: string,
): OAuthIntegrationProvider | null {
  const provider = getCustomerIntegrationProvider(id);
  return provider && provider.id !== "quickbooks"
    ? (provider as OAuthIntegrationProvider)
    : null;
}

/**
 * Whether this deployment can start a sign-in for the provider at all. The
 * customer cannot supply these; an operator sets them on the server, so a
 * false answer here is permanent until that happens and is not worth a retry.
 * Returns only the answer, never the credentials.
 */
export function hasOAuthClientCredentials(
  provider: OAuthIntegrationProvider,
): boolean {
  return Boolean(
    process.env[provider.clientIdEnv]?.trim() &&
      process.env[provider.clientSecretEnv]?.trim(),
  );
}

export function loadOAuthClientCredentials(
  provider: OAuthIntegrationProvider,
): { clientId: string; clientSecret: string } {
  const clientId = process.env[provider.clientIdEnv]?.trim();
  const clientSecret = process.env[provider.clientSecretEnv]?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(`${provider.name} connection is not configured`);
  }
  return { clientId, clientSecret };
}

export function oauthRedirectUri(
  provider: OAuthIntegrationProvider,
  origin: string,
): string {
  return `${new URL(origin).origin}/api/admin/integrations/mcp/${provider.id}/oauth/callback`;
}

export function isCustomerIntegrationId(
  value: string,
): value is CustomerIntegrationId {
  return PROVIDER_BY_ID.has(value as CustomerIntegrationId);
}
