import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CUSTOMER_INTEGRATION_PROVIDERS,
  getOAuthIntegrationProvider,
  hasOAuthClientCredentials,
} from "../../lib/integrations/catalog";
import {
  buildAuthorizeSearchParams,
  buildTokenExchangeRequest,
  parseOAuthScopes,
  validateOAuthState,
} from "../../lib/integrations/oauth";
import { normalizeGooglePerson } from "../../lib/integrations/google-people";
import { buildCalendarEventInput } from "../../lib/integrations/google-calendar";
import {
  DRIVE_TEXT_EXPORTS,
  driveContentNote,
  INTEGRATION_ASSISTANT_TOOL_NAMES,
  formatTranscript,
  parseWebVtt,
} from "../../lib/integrations/assistant-tools";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const EXPECTED_PROVIDERS = [
  "Google Contacts",
  "Google Drive",
  "Google Calendar",
  "Google Sheets",
  "Vimeo",
  "Frame.io",
  "QuickBooks",
] as const;

test("customer integration catalog contains exactly the seven named services", () => {
  assert.deepEqual(
    CUSTOMER_INTEGRATION_PROVIDERS.map((provider) => provider.name),
    EXPECTED_PROVIDERS,
  );
  assert.deepEqual(
    CUSTOMER_INTEGRATION_PROVIDERS.map((provider) => provider.id),
    ["google_people", "google_drive", "google_calendar", "google_sheets", "vimeo", "frameio", "quickbooks"],
  );
});

test("integration page speaks in customer outcomes and exposes no developer setup", () => {
  const page = read("app/app/system/integrations/page.tsx");
  const manager = read("components/system/IntegrationsManager.tsx");
  const visibleSource = `${page}\n${manager}`;

  for (const provider of EXPECTED_PROVIDERS) {
    assert.match(visibleSource, new RegExp(provider.replace(" ", "\\s+")));
    // The three Google rows share one "Connect Google" sign-in.
    const label = provider.startsWith("Google ") ? "Google" : provider;
    assert.match(visibleSource, new RegExp(`Connect ${label}`));
  }

  for (const outcome of [
    "Import clients, crew, and vendors into People",
    "find scripts, treatments, brand books, and project files",
    "Add and update Production Engine shoot days",
    "find videos, comments, transcripts, and viewing data",
    "review links, client comments, and version history for your cuts",
    // Not "Sync customers, invoices, payments, and reconciliation status".
    // Nothing reads a payment back from QuickBooks; see lib/integrations/catalog.ts.
    "Send clients and invoices to QuickBooks Online",
    "Payments stay in Production Engine",
  ]) {
    assert.ok(visibleSource.includes(outcome), `missing customer outcome: ${outcome}`);
  }

  const customerFacingSource = visibleSource.replace(
    /\/api\/[^"'`\s}]+/g,
    "",
  );
  assert.doesNotMatch(
    customerFacingSource,
    /MCP|custom HTTPS|HTTPS endpoint|connection name|client id|client secret|bearer token|provider activation|save configuration|QuickBooks export/i,
  );
  assert.match(manager, /aria-live/);
  assert.match(manager, /min-h-11/);
});

test("OAuth providers use least-purpose scopes and server-owned callback definitions", () => {
  const people = getOAuthIntegrationProvider("google_people");
  const drive = getOAuthIntegrationProvider("google_drive");
  const calendar = getOAuthIntegrationProvider("google_calendar");
  const vimeo = getOAuthIntegrationProvider("vimeo");

  assert.ok(people?.scopes.includes("https://www.googleapis.com/auth/contacts.readonly"));
  assert.ok(drive?.scopes.includes("https://www.googleapis.com/auth/drive.file"));
  assert.ok(!drive?.scopes.includes("https://www.googleapis.com/auth/drive.readonly"));
  assert.ok(calendar?.scopes.includes("https://www.googleapis.com/auth/calendar.events"));
  assert.ok(!calendar?.scopes.includes("https://www.googleapis.com/auth/calendar"));
  assert.deepEqual(vimeo?.scopes, ["public", "private"]);
  assert.equal(getOAuthIntegrationProvider("quickbooks"), null);
});

test("OAuth request helpers preserve state, explicit scopes, and provider auth method", () => {
  const provider = getOAuthIntegrationProvider("google_people");
  assert.ok(provider);
  const authorize = buildAuthorizeSearchParams({
    provider,
    clientId: "client-id",
    redirectUri: "https://production-engine.com/callback",
    state: "state-token",
  });
  assert.equal(authorize.get("client_id"), "client-id");
  assert.equal(authorize.get("redirect_uri"), "https://production-engine.com/callback");
  assert.equal(authorize.get("state"), "state-token");
  assert.equal(authorize.get("prompt"), "consent");
  assert.equal(
    parseOAuthScopes("scope-b scope-a scope-b").join(" "),
    "scope-a scope-b",
  );
  assert.equal(validateOAuthState("same", "same"), true);
  assert.equal(validateOAuthState("same", "different"), false);

  const token = buildTokenExchangeRequest({
    provider,
    clientId: "client-id",
    clientSecret: "server-secret",
    code: "provider-code",
    redirectUri: "https://production-engine.com/callback",
  });
  assert.equal(token.url, provider.tokenUrl);
  assert.equal(token.body.get("code"), "provider-code");
  assert.equal(token.body.get("client_secret"), "server-secret");
});

test("Google Contacts normalization produces the existing fill-only candidate shape", () => {
  const normalized = normalizeGooglePerson({
    resourceName: "people/c123",
    names: [{ displayName: "Sofia Reyes" }],
    emailAddresses: [{ value: "SOFIA@example.com", metadata: { primary: true } }],
    phoneNumbers: [
      { value: "+1 (214) 555-1000", type: "mobile" },
      { value: "+1 (214) 555-2000", type: "work" },
    ],
    addresses: [{ city: "Dallas", region: "TX", country: "US" }],
    urls: [
      { value: "https://instagram.com/sofia" },
      { value: "https://sofia.example.com" },
    ],
  });
  assert.deepEqual(normalized, {
    resourceName: "people/c123",
    displayName: "Sofia Reyes",
    primaryEmail: "SOFIA@example.com",
    phoneMobile: "+1 (214) 555-1000",
    phoneOffice: "+1 (214) 555-2000",
    city: "Dallas",
    state: "TX",
    country: "US",
    instagramHandle: "sofia",
    linkedinUrl: null,
    website: "https://sofia.example.com",
  });
});

test("Calendar mapping is deterministic and handles overnight production days", () => {
  const event = buildCalendarEventInput(
    {
      id: "day_1",
      date: new Date("2026-08-10T12:00:00.000Z"),
      startTime: "18:00",
      wrapTime: "02:00",
      locationName: "Stage 4",
      locationAddress: "100 Main St, Dallas, TX",
      notes: "Night exterior",
      label: "Hero shoot",
      projectName: "Refuel Campaign",
    },
    "America/Chicago",
  );
  assert.ok(event);
  assert.equal(event.summary, "Refuel Campaign - Hero shoot");
  assert.equal(event.startTime, "2026-08-10T18:00:00");
  assert.equal(event.endTime, "2026-08-11T02:00:00");
  assert.equal(event.timeZone, "America/Chicago");
  assert.equal(event.location, "100 Main St, Dallas, TX");
  assert.match(event.description ?? "", /Mirrored from Production Engine/);
});

test("Drive and Vimeo Assistant tools are strictly read-only", () => {
  assert.deepEqual(INTEGRATION_ASSISTANT_TOOL_NAMES, [
    "search_google_drive",
    "read_google_drive_file",
    "search_vimeo_videos",
    "read_vimeo_video",
    "list_vimeo_comments",
    "list_vimeo_text_tracks",
    "read_vimeo_transcript",
    "search_frameio",
    "read_frameio_file_versions",
    "list_frameio_comments",
    "list_frameio_share_links",
  ]);
  for (const name of INTEGRATION_ASSISTANT_TOOL_NAMES) {
    assert.doesNotMatch(name, /create|update|delete|upload|post|publish|write|send/);
  }
});

/*
 * The Vimeo card promises transcripts. /texttracks answers with track
 * descriptors and no words at all, so the only thing that can keep that promise
 * is this parser reading the WebVTT file behind a track's link. What it drops is
 * the whole point: a header block, a NOTE, a cue identifier and the inline cue
 * spans are all things a caption renderer consumes and a producer asking "when
 * did the client say the tagline" must never see.
 */
test("a Vimeo caption file reads back as timecoded spoken lines", () => {
  const cues = parseWebVtt(
    [
      "WEBVTT",
      "Kind: captions",
      "Language: en-US",
      "",
      "NOTE",
      "Transcribed by a vendor. This block is not dialogue",
      "and it runs onto a second line.",
      "",
      "STYLE",
      "::cue { color: papayawhip }",
      "",
      "intro-1",
      "00:00:01.000 --> 00:00:04.000 align:start",
      "<v Producer>Welcome to <00:00:02.500>the set.</v>",
      "",
      "00:00:05.250 --> 00:00:09.000",
      "<b>Built for people</b> who move fast,",
      "and never miss a beat.",
      "",
      "02:11.500 --> 02:14.000",
      "Sound &amp; picture are locked.",
      "",
      "00:03:00.000 --> 00:03:02.000",
      "<c.loud></c>",
      "",
    ].join("\n"),
  );

  assert.deepEqual(cues, [
    { time: "00:00:01", speaker: "Producer", text: "Welcome to the set." },
    {
      time: "00:00:05",
      speaker: null,
      text: "Built for people who move fast, and never miss a beat.",
    },
    { time: "00:02:11", speaker: null, text: "Sound & picture are locked." },
  ]);

  // A cue that renders to no words is not a line of transcript.
  assert.equal(
    cues.some((cue) => cue.time === "00:03:00"),
    false,
  );
  assert.deepEqual(parseWebVtt("WEBVTT\n\n"), []);
});

/*
 * The caption file is not on api.vimeo.com. Vimeo hands back a pre-signed URL
 * on a CDN host, so the one fetch in this file that must NOT carry the
 * workspace's bearer token is the one that leaves Vimeo's API origin. Sending
 * it there would hand a tenant's credential to a third party and read no more
 * text than an unauthenticated request already does.
 */
test("the Vimeo caption file is fetched without the workspace access token", () => {
  const tools = read("lib/integrations/assistant-tools.ts");
  const fetchCaptionFile = /async function fetchCaptionFile\([\s\S]*?\n}/.exec(
    tools,
  )?.[0];
  assert.ok(fetchCaptionFile, "fetchCaptionFile should still be a named function");
  assert.doesNotMatch(fetchCaptionFile, /Authorization|accessToken|Bearer/);
  assert.match(fetchCaptionFile, /startsWith\("https:\/\/"\)/);
});

/*
 * The Drive card promises scripts, treatments, brand books and project files.
 * A treatment and a brand book are decks more often than they are documents,
 * and Slides exports to text/plain by the same call Docs already used, so
 * leaving it out meant the assistant could find the deck the card names and
 * read nothing out of it.
 */
test("the Google formats a producer keeps a treatment in export to text", () => {
  assert.equal(
    DRIVE_TEXT_EXPORTS["application/vnd.google-apps.document"],
    "text/plain",
  );
  assert.equal(
    DRIVE_TEXT_EXPORTS["application/vnd.google-apps.presentation"],
    "text/plain",
  );
});

/*
 * Drive's text/csv export of a Google Sheet returns the FIRST TAB ONLY, so a
 * budget read that way answered about tab one and said nothing about the rest.
 * That is worse than refusing, because the number looked whole. The workbook
 * export is what makes every tab readable, and reverting to CSV would bring
 * the silent half-answer back with no test failing, so the call is pinned.
 */
test("a Google Sheet is read as a workbook, never as first-tab CSV", () => {
  const tools = read("lib/integrations/assistant-tools.ts");
  const spreadsheet = /async function readSpreadsheet\([\s\S]*?\n}/.exec(tools)?.[0];
  assert.ok(spreadsheet, "readSpreadsheet should still be a named function");
  assert.doesNotMatch(spreadsheet, /text%2Fcsv|text\/csv/);
  assert.match(spreadsheet, /SHEETS_WORKBOOK_MIME/);
  assert.match(spreadsheet, /workbook\.worksheets/);
  assert.match(
    tools,
    /SHEETS_WORKBOOK_MIME\s*=\s*\n?\s*"application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet"/,
  );
  assert.doesNotMatch(tools, /google-apps\.spreadsheet[\s\S]{0,400}?text%2Fcsv/);
});

test("the Drive content note says what was read, or what was not and why", () => {
  // An unreadable file names its own type rather than going quiet.
  assert.match(
    driveContentNote("application/pdf", null, 0),
    /This is a PDF\. Its text was not read/,
  );
  assert.match(
    driveContentNote(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      null,
      0,
    ),
    /PowerPoint deck/,
  );
  // A type with no label still gets the honest generic sentence.
  assert.match(
    driveContentNote("video/quicktime", null, 0),
    /metadata and a viewing link only/,
  );

  // A workbook says how much of itself was read, which is the whole point.
  assert.match(
    driveContentNote("application/vnd.google-apps.spreadsheet", "Budget\n1 | 2", 4),
    /Every tab was read \(4 in total\)/,
  );

  // Truncation is reported only when it happened.
  assert.match(
    driveContentNote("text/plain", "short", 0),
    /The full text is included\./,
  );
  assert.match(
    driveContentNote("text/plain", "x".repeat(30_001), 0),
    /Only the first 30,000 characters are included/,
  );
  assert.doesNotMatch(
    driveContentNote("text/plain", "x".repeat(30_000), 0),
    /Only the first/,
  );

  // A file that is readable and simply empty is not the same as unreadable.
  assert.match(
    driveContentNote("text/plain", "", 0),
    /read and holds no text/,
  );
});

test("connected services are wired into the customer workflows they promise", () => {
  const people = read("app/app/people/page.tsx");
  // The Google row moved off the page into the one Add contacts sheet; the
  // page still resolves the connection and hands it to that sheet.
  const addContacts = read("components/admin/AddContactsDialog.tsx");
  const contactSync = read("lib/contacts-sync.ts");
  const calendarSync = read("lib/schedule-calendar-sync.ts");
  const scheduleRoute = read("app/api/production/schedule/[id]/route.ts");
  const callSheetRoute = read("app/api/production/callsheets/[id]/route.ts");
  const assistant = read("lib/project-assistant-chat.ts");

  assert.match(people, /hasConnectedIntegration\("google_people"\)/);
  assert.match(people, /\/api\/admin\/integrations\/mcp\/google_people\/oauth\/start/);
  assert.match(addContacts, /href=\{google\.oauthStartUrl\}/);
  assert.match(addContacts, /Connect Google/);
  assert.match(addContacts, /\/api\/admin\/contacts\/sync/);
  assert.match(contactSync, /upsertPersonFromCandidate/);
  assert.match(contactSync, /summary\.failed \+= 1/);
  assert.match(calendarSync, /day\.calendarEventId/);
  assert.match(calendarSync, /createGoogleCalendarEvent/);
  assert.match(calendarSync, /updateGoogleCalendarEvent/);
  assert.match(calendarSync, /deleteGoogleCalendarEvent/);
  assert.match(scheduleRoute, /syncScheduleDayToCalendar/);
  assert.match(callSheetRoute, /syncScheduleDayToCalendar/);
  assert.match(assistant, /buildIntegrationAssistantTools/);
});

test("connection routes keep auth, tenant scope, encryption, and secret non-disclosure", () => {
  const start = read("app/api/admin/integrations/mcp/[id]/oauth/start/route.ts");
  const callback = read("app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts");
  const status = read("app/api/system/integrations/route.ts");
  for (const source of [start, callback, status]) {
    assert.match(source, /requireSystemAdmin/);
    assert.match(source, /withTenantRoute/);
  }
  assert.match(start, /buildAuthorizeSearchParams/);
  assert.match(callback, /validateOAuthState/);
  assert.match(callback, /OAUTH_TENANT_COOKIE_PREFIX/);
  assert.match(callback, /auth\.tenantId/);
  assert.match(callback, /encryptCredentials|upsertOAuthIntegration/);
  assert.match(callback, /\/app\/system\/integrations/);
  assert.doesNotMatch(status, /encryptedCredentials|accessToken|refreshToken/);
});

test("QuickBooks customer action uses the existing server-owned OAuth flow", () => {
  const manager = read("components/system/IntegrationsManager.tsx");
  const connect = read("app/api/admin/quickbooks/connect/route.ts");
  assert.match(manager, /\/api\/admin\/quickbooks\/connect/);
  assert.match(manager, /\/api\/admin\/quickbooks\/read-sync/);
  assert.match(manager, /\/api\/admin\/quickbooks\/disconnect/);
  assert.doesNotMatch(manager, /clientId|clientSecret|Client ID|Client Secret/);
  assert.match(connect, /generateAuthUrl/);
  assert.doesNotMatch(connect, /request\.json\(\)/);
});

test("a provider counts as connectable only with both client credentials present", () => {
  const provider = getOAuthIntegrationProvider("vimeo");
  assert.ok(provider);
  const priorId = process.env[provider.clientIdEnv];
  const priorSecret = process.env[provider.clientSecretEnv];
  try {
    delete process.env[provider.clientIdEnv];
    delete process.env[provider.clientSecretEnv];
    assert.equal(hasOAuthClientCredentials(provider), false);
    process.env[provider.clientIdEnv] = "client-id";
    assert.equal(hasOAuthClientCredentials(provider), false);
    process.env[provider.clientSecretEnv] = "   ";
    assert.equal(hasOAuthClientCredentials(provider), false);
    process.env[provider.clientSecretEnv] = "client-secret";
    assert.equal(hasOAuthClientCredentials(provider), true);
  } finally {
    if (priorId === undefined) delete process.env[provider.clientIdEnv];
    else process.env[provider.clientIdEnv] = priorId;
    if (priorSecret === undefined) delete process.env[provider.clientSecretEnv];
    else process.env[provider.clientSecretEnv] = priorSecret;
  }
});

test("a connection this deployment cannot start is not offered, and is never called temporary", () => {
  const start = read("app/api/admin/integrations/mcp/[id]/oauth/start/route.ts");
  const status = read("app/api/system/integrations/route.ts");
  const manager = read("components/system/IntegrationsManager.tsx");
  const quickBooksConnect = read("app/api/admin/quickbooks/connect/route.ts");

  // The permanent case is decided before the catch that calls failures
  // temporary, so it never reaches "unavailable".
  const guard = start.indexOf("if (!hasOAuthClientCredentials(provider))");
  assert.ok(guard > 0, "the start route must check for a client before trying");
  assert.ok(guard < start.indexOf("try {"), "the check must sit above the try");
  assert.match(start, /"unconfigured"/);

  // The page is told, so it can stop rendering a button that always fails.
  assert.match(status, /available: quickBooksConfigured\(\)/);
  assert.match(status, /hasOAuthClientCredentials\(oauthProvider\)/);
  assert.match(manager, /!integration\.connected && !integration\.available/);
  assert.match(manager, /Production Engine has not set this/);
  assert.match(manager, /"Not available"/);

  // Neither wording sends the owner back to retry something that cannot work.
  assert.match(manager, /result === "unconfigured"/);
  assert.match(manager, /Trying again will not help/);
  assert.doesNotMatch(quickBooksConnect, /OAuth is not configured/);
  // "Try again" survives only as the fallback, below the route's own reason.
  assert.match(manager, /: "QuickBooks connection could not be started/);
});

/*
 * Two things a producer reading a client review needs that a caption renderer
 * does not. Vimeo's auto-generated captions roll a sentence forward across
 * consecutive cues, repeating it whole each time, which reads as stutter and
 * spends the 30,000-character budget on nothing. And when a file names its
 * speakers, who said it is half the answer to "did the client approve this".
 */
test("a rolling caption is read once, and keeps the name of whoever said it", () => {
  const cues = parseWebVtt(
    [
      "WEBVTT",
      "",
      "00:00:02.000 --> 00:00:04.000",
      "<v Ana Reyes>We want the tagline",
      "",
      "00:00:04.000 --> 00:00:06.000",
      "<v Ana Reyes>We want the tagline",
      "",
      "00:00:06.000 --> 00:00:08.000",
      "<v Ana Reyes>We want the tagline to land hard.",
      "",
      "00:00:09.000 --> 00:00:11.000",
      "<v Dev Okonjo>We want the tagline to land hard.",
      "",
      "00:00:12.000 --> 00:00:14.000",
      "Agreed, lock it.",
    ].join("\n"),
  );

  assert.deepEqual(cues, [
    { time: "00:00:02", speaker: "Ana Reyes", text: "We want the tagline" },
    {
      time: "00:00:06",
      speaker: "Ana Reyes",
      text: "We want the tagline to land hard.",
    },
    // Same words, different person, so this one is not a repeat.
    {
      time: "00:00:09",
      speaker: "Dev Okonjo",
      text: "We want the tagline to land hard.",
    },
    { time: "00:00:12", speaker: null, text: "Agreed, lock it." },
  ]);

  assert.equal(
    formatTranscript(cues).text,
    [
      "[00:00:02] Ana Reyes: We want the tagline",
      "[00:00:06] Ana Reyes: We want the tagline to land hard.",
      "[00:00:09] Dev Okonjo: We want the tagline to land hard.",
      "[00:00:12] Agreed, lock it.",
    ].join("\n"),
  );
});

test("the caption file is read under a bound, so a malformed one cannot be parsed whole", () => {
  const source = read("lib/integrations/assistant-tools.ts");
  assert.match(source, /CAPTION_FILE_LIMIT/);
  assert.match(source, /\.slice\(0, CAPTION_FILE_LIMIT\)/);
});
