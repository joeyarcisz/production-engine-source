import {
  getOAuthIntegrationProvider,
  type OAuthIntegrationId,
  type OAuthIntegrationProvider,
} from "@/lib/integrations/catalog";

/**
 * One Google sign-in for Contacts, Drive, Calendar and Sheets.
 *
 * The four stay separate rows in the catalog and in TenantIntegration, so the
 * sync routes, the Assistant tools and the refresh cron read them exactly as
 * before. What changes is the door: one consent screen asks for all four, and
 * the callback writes the same encrypted credentials to every row whose scope
 * Google actually granted. Google refresh tokens do not rotate on use, so each
 * row refreshing its own copy stays consistent.
 */
export const GOOGLE_SIGN_IN_ID = "google";

export const GOOGLE_PROVIDER_IDS = [
  "google_people",
  "google_drive",
  "google_calendar",
  "google_sheets",
] as const satisfies readonly OAuthIntegrationId[];

export type GoogleProviderId = (typeof GOOGLE_PROVIDER_IDS)[number];

export const GOOGLE_IDENTITY_SCOPES = ["openid", "email"] as const;

/**
 * Scopes an older sign-in may hold that still do the same job. A workspace
 * that connected before selected-file access keeps its existing connection.
 * New sign-ins request drive.file; old grants do not bypass import file checks.
 */
const LEGACY_EQUIVALENT_SCOPES: Record<GoogleProviderId, readonly string[]> = {
  google_people: [],
  google_drive: ["https://www.googleapis.com/auth/drive.readonly"],
  google_calendar: ["https://www.googleapis.com/auth/calendar"],
  google_sheets: ["https://www.googleapis.com/auth/spreadsheets"],
};

export function isGoogleProviderId(id: string): id is GoogleProviderId {
  return (GOOGLE_PROVIDER_IDS as readonly string[]).includes(id);
}

function googleRowProviders(): OAuthIntegrationProvider[] {
  return GOOGLE_PROVIDER_IDS.map((id) => {
    const provider = getOAuthIntegrationProvider(id);
    if (!provider) throw new Error(`Missing catalog entry for ${id}`);
    return provider;
  });
}

/**
 * The sign-in the combined door sends the customer to. It borrows the Google
 * Contacts entry for the endpoints and the client, which all four share, and
 * asks for the union of their scopes plus the identity scopes that name the
 * connected account.
 */
export function googleSignInProvider(): OAuthIntegrationProvider {
  const rows = googleRowProviders();
  const base = rows[0];
  const scopes = Array.from(
    new Set([
      ...GOOGLE_IDENTITY_SCOPES,
      ...rows.flatMap((provider) => provider.scopes),
    ]),
  );
  return {
    ...base,
    id: GOOGLE_SIGN_IN_ID as OAuthIntegrationId,
    name: "Google",
    connectLabel: "Connect Google",
    scopes,
  };
}

export type GoogleGrant =
  | { providerId: GoogleProviderId; granted: true }
  | { providerId: GoogleProviderId; granted: false; reason: string };

const NOT_GRANTED_REASON: Record<GoogleProviderId, string> = {
  google_people:
    "Contacts access was not allowed at Google sign-in. Connect Google again and leave Contacts ticked.",
  google_drive:
    "Drive access was not allowed at Google sign-in. Connect Google again and leave Drive ticked.",
  google_calendar:
    "Calendar access was not allowed at Google sign-in. Connect Google again and leave Calendar ticked.",
  google_sheets:
    "Selected-file access was not allowed at Google sign-in. Connect Google again and allow access to files you use with Production Engine.",
};

/** Whether a granted scope list covers one row, counting legacy scopes. */
export function googleScopeGranted(
  providerId: GoogleProviderId,
  grantedScopes: readonly string[],
): boolean {
  const provider = getOAuthIntegrationProvider(providerId);
  if (!provider) return false;
  const accepted = [...provider.scopes, ...LEGACY_EQUIVALENT_SCOPES[providerId]];
  return accepted.some((scope) => grantedScopes.includes(scope));
}

/**
 * Per row, what one Google consent actually allowed. Google lets the customer
 * untick any scope on the consent screen, so the answer is read from the
 * token's scope list, never assumed from what was asked for.
 */
export function googleGrantOutcome(
  grantedScopes: readonly string[],
): GoogleGrant[] {
  return GOOGLE_PROVIDER_IDS.map((providerId) =>
    googleScopeGranted(providerId, grantedScopes)
      ? { providerId, granted: true }
      : { providerId, granted: false, reason: NOT_GRANTED_REASON[providerId] },
  );
}

/** Resolve the provider behind an OAuth start or callback path segment. */
export function resolveOAuthFlowProvider(
  id: string,
): OAuthIntegrationProvider | null {
  if (id === GOOGLE_SIGN_IN_ID) return googleSignInProvider();
  // The separate Google doors are closed: every Google sign-in goes through
  // the combined one so the four rows never drift onto different accounts.
  if (isGoogleProviderId(id)) return googleSignInProvider();
  return getOAuthIntegrationProvider(id);
}

export const GOOGLE_DRIVE_FILE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";

export interface PickedDriveItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
}

export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

/** Validate and cap picked items before they are stored in metadata. */
export function normalizePickedDriveItems(value: unknown): PickedDriveItem[] {
  if (!Array.isArray(value)) return [];
  const items: PickedDriveItem[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || seen.has(id)) continue;
    const mimeType =
      typeof record.mimeType === "string" ? record.mimeType.slice(0, 200) : "";
    const name =
      typeof record.name === "string" && record.name.trim()
        ? record.name.trim().slice(0, 300)
        : "Untitled";
    seen.add(id);
    items.push({ id, name, mimeType, isFolder: mimeType === DRIVE_FOLDER_MIME });
    if (items.length >= 500) break;
  }
  return items;
}
