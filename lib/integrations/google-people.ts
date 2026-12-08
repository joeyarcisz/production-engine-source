const PEOPLE_API = "https://people.googleapis.com/v1";
const PERSON_FIELDS = [
  "names",
  "emailAddresses",
  "phoneNumbers",
  "addresses",
  "organizations",
  "urls",
].join(",");

interface GooglePersonName {
  displayName?: string;
  givenName?: string;
  familyName?: string;
}

interface GooglePersonEmail {
  value?: string;
  type?: string;
  metadata?: { primary?: boolean };
}

interface GooglePersonPhone {
  value?: string;
  type?: string;
  metadata?: { primary?: boolean };
}

interface GooglePersonAddress {
  city?: string;
  region?: string;
  country?: string;
}

interface GooglePersonOrganization {
  name?: string;
  title?: string;
}

interface GooglePersonUrl {
  value?: string;
  type?: string;
}

export interface GooglePerson {
  resourceName: string;
  names?: GooglePersonName[];
  emailAddresses?: GooglePersonEmail[];
  phoneNumbers?: GooglePersonPhone[];
  addresses?: GooglePersonAddress[];
  organizations?: GooglePersonOrganization[];
  urls?: GooglePersonUrl[];
}

export interface GooglePeoplePage {
  connections: GooglePerson[];
  nextPageToken?: string;
}

export interface NormalizedGoogleContact {
  resourceName: string;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  phoneOffice: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  instagramHandle: string | null;
  linkedinUrl: string | null;
  website: string | null;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function listGoogleConnections({
  accessToken,
  pageSize = 1000,
  pageToken,
}: {
  accessToken: string;
  pageSize?: number;
  pageToken?: string;
}): Promise<GooglePeoplePage> {
  const params = new URLSearchParams({
    personFields: PERSON_FIELDS,
    pageSize: String(Math.min(Math.max(pageSize, 1), 1000)),
    sources: "READ_SOURCE_TYPE_CONTACT",
  });
  if (pageToken) params.set("pageToken", pageToken);
  const response = await fetch(
    `${PEOPLE_API}/people/me/connections?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const body = (await readJson(response)) as {
    connections?: GooglePerson[];
    nextPageToken?: string;
    error?: { message?: string };
  } | null;
  if (!response.ok) {
    throw new Error(body?.error?.message ?? "Google Contacts could not be read");
  }
  return {
    connections: Array.isArray(body?.connections) ? body.connections : [],
    nextPageToken:
      typeof body?.nextPageToken === "string" ? body.nextPageToken : undefined,
  };
}
function pickPrimaryEmail(person: GooglePerson): string | null {
  const values = person.emailAddresses ?? [];
  const primary = values.find((entry) => entry.metadata?.primary && entry.value);
  return primary?.value ?? values[0]?.value ?? null;
}

function pickMobilePhone(person: GooglePerson): string | null {
  const values = person.phoneNumbers ?? [];
  const mobile = values.find(
    (entry) => entry.type === "mobile" && entry.value,
  );
  const primary = values.find(
    (entry) => entry.metadata?.primary && entry.value,
  );
  return mobile?.value ?? primary?.value ?? values[0]?.value ?? null;
}

function pickOfficePhone(
  person: GooglePerson,
  mobile: string | null,
): string | null {
  const values = person.phoneNumbers ?? [];
  const office = values.find(
    (entry) =>
      (entry.type === "work" || entry.type === "office") &&
      entry.value &&
      entry.value !== mobile,
  );
  const other = values.find(
    (entry) => entry.value && entry.value !== mobile,
  );
  return office?.value ?? other?.value ?? null;
}

function pickDisplayName(person: GooglePerson): string | null {
  const name = person.names?.[0];
  if (name?.displayName?.trim()) return name.displayName.trim();
  const joined = [name?.givenName, name?.familyName].filter(Boolean).join(" ");
  return joined.trim() || null;
}

function classifyUrl(value: string): "instagram" | "linkedin" | "website" {
  const lower = value.toLowerCase();
  if (lower.includes("instagram.com")) return "instagram";
  if (lower.includes("linkedin.com")) return "linkedin";
  return "website";
}

function instagramHandle(value: string): string | null {
  const match = value.match(/instagram\.com\/([^/?#]+)/i);
  return match?.[1]?.replace(/^@/, "") || null;
}

const EMAIL_SHAPED = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeGooglePerson(
  person: GooglePerson,
): NormalizedGoogleContact | null {
  const selectedEmail = pickPrimaryEmail(person);
  const selectedName = pickDisplayName(person);
  const displayName = selectedName ?? selectedEmail;
  if (!displayName) return null;
  const primaryEmail =
    selectedEmail ??
    (selectedName && EMAIL_SHAPED.test(selectedName.trim())
      ? selectedName.trim()
      : null);
  const phoneMobile = pickMobilePhone(person);
  const phoneOffice = pickOfficePhone(person, phoneMobile);
  const address = person.addresses?.[0];

  let instagram: string | null = null;
  let linkedinUrl: string | null = null;
  let website: string | null = null;
  for (const entry of person.urls ?? []) {
    const value = entry.value?.trim();
    if (!value) continue;
    const kind = classifyUrl(value);
    if (kind === "instagram" && !instagram) instagram = instagramHandle(value);
    if (kind === "linkedin" && !linkedinUrl) linkedinUrl = value;
    if (kind === "website" && !website) website = value;
  }

  return {
    resourceName: person.resourceName,
    displayName,
    primaryEmail,
    phoneMobile,
    phoneOffice,
    city: address?.city ?? null,
    state: address?.region ?? null,
    country: address?.country ?? null,
    instagramHandle: instagram,
    linkedinUrl,
    website,
  };
}
