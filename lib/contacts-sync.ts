import { upsertPersonFromCandidate } from "@/lib/contacts-dedup";
import {
  listGoogleConnections,
  normalizeGooglePerson,
} from "@/lib/integrations/google-people";
import {
  requireIntegrationAccessToken,
  updateIntegrationActivity,
  type IntegrationSyncSummary,
} from "@/lib/integrations/connection";
import { prisma } from "@/lib/prisma";

const MAX_PAGES = 50;

export interface ContactsSyncResult extends IntegrationSyncSummary {
  provider: "google_people";
  fetched: number;
  created: number;
  filled: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

export async function syncContactsFromProvider(
  tenantId: string,
): Promise<ContactsSyncResult> {
  const summary: ContactsSyncResult = {
    provider: "google_people",
    fetched: 0,
    created: 0,
    filled: 0,
    unchanged: 0,
    skipped: 0,
    failed: 0,
  };
  try {
    const accessToken =
      await requireIntegrationAccessToken("google_people");
    let pageToken: string | undefined;
    for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
      const page = await listGoogleConnections({ accessToken, pageToken });
      summary.fetched += page.connections.length;
      for (const person of page.connections) {
        const normalized = normalizeGooglePerson(person);
        if (!normalized) {
          summary.skipped += 1;
          continue;
        }
        try {
          const result = await upsertPersonFromCandidate(prisma, tenantId, {
            displayName: normalized.displayName,
            primaryEmail: normalized.primaryEmail,
            phoneMobile: normalized.phoneMobile,
            phoneOffice: normalized.phoneOffice,
            city: normalized.city,
            state: normalized.state,
            country: normalized.country,
            instagramHandle: normalized.instagramHandle,
            linkedinUrl: normalized.linkedinUrl,
            website: normalized.website,
            source: "google_people",
          });
          summary[result.outcome] += 1;
        } catch {
          summary.failed += 1;
        }
      }
      pageToken = page.nextPageToken;
      if (!pageToken) break;
    }
    await updateIntegrationActivity({
      providerId: "google_people",
      syncSummary: summary,
    });
    return summary;
  } catch (error) {
    await updateIntegrationActivity({
      providerId: "google_people",
      error: "Google Contacts needs to be reconnected or tried again",
    }).catch(() => undefined);
    throw error;
  }
}
