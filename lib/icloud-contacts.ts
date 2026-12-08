/**
 * Direct import from Apple Contacts, through iCloud's CardDAV server.
 *
 * Apple gives a website no way to read the Contacts app and offers no
 * sign-in flow for contacts. The one door is CardDAV at contacts.icloud.com,
 * authenticated with the Apple ID and an app-specific password. This module
 * walks the three discovery hops, pulls every vCard in the address book, and
 * separates people from lists, so a producer can import everyone or one list.
 *
 * The password lives only in the arguments of one call. Nothing here stores
 * or logs it.
 *
 * Every failure carries the `stage` it happened at (bootstrap, home,
 * collections, report). The caller logs that code, never the credentials or
 * card contents, so one real sign-in attempt is enough to see which hop broke
 * instead of a bare "unexpected".
 */

const ICLOUD_CARDDAV_ROOT = "https://contacts.icloud.com/";
const REQUEST_TIMEOUT_MS = 60_000;

export type IcloudContactsErrorCode = "auth" | "unreachable" | "unexpected";

/** Which discovery hop a failure happened at. Logged, never shown raw. */
export type IcloudStage = "bootstrap" | "home" | "collections" | "report";

export class IcloudContactsError extends Error {
  constructor(
    public code: IcloudContactsErrorCode,
    message: string,
    public stage?: IcloudStage,
  ) {
    super(message);
    this.name = "IcloudContactsError";
  }
}

export interface IcloudCredentials {
  appleId: string;
  appPassword: string;
}

export interface IcloudList {
  /** The list's own vCard UID. Stable across renames. */
  id: string;
  name: string;
  memberUids: string[];
}

export interface IcloudAddressBook {
  /** Raw vCards for people only, keyed by UID. Lists are not people. */
  people: Map<string, string>;
  lists: IcloudList[];
}

type FetchLike = typeof fetch;

const ADDRESS_BOOK_MISSING =
  "No address book was found on that iCloud account. Check that Contacts is turned on in iCloud settings.";
const UNEXPECTED_ANSWER =
  "iCloud answered in a way this import does not understand.";

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * First <href> inside the named property. Servers pick their own namespace
 * prefixes, so the match ignores the prefix and keeps the local name.
 */
function hrefInside(xml: string, property: string): string | null {
  const block = new RegExp(
    `<(?:[\\w-]+:)?${property}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${property}>`,
    "i",
  ).exec(xml);
  if (!block) return null;
  const href = /<(?:[\w-]+:)?href[^>]*>([^<]+)</i.exec(block[1]);
  return href ? decodeXmlEntities(href[1].trim()) : null;
}

function responseBlocks(xml: string): string[] {
  return (
    xml.match(/<(?:[\w-]+:)?response[\s>][\s\S]*?<\/(?:[\w-]+:)?response>/gi) ??
    []
  );
}

async function dav(
  fetchImpl: FetchLike,
  credentials: IcloudCredentials,
  url: string,
  method: "PROPFIND" | "REPORT",
  depth: "0" | "1",
  body: string,
  stage: IcloudStage,
): Promise<string> {
  const authorization = `Basic ${Buffer.from(
    `${credentials.appleId}:${credentials.appPassword}`,
    "utf8",
  ).toString("base64")}`;
  // Redirects are followed by hand so the credentialed request only ever
  // goes to an iCloud host.
  let response: Response;
  let target = url;
  for (let hop = 0; ; hop += 1) {
    try {
      response = await fetchImpl(target, {
        method,
        headers: {
          Authorization: authorization,
          Depth: depth,
          "Content-Type": "application/xml; charset=utf-8",
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new IcloudContactsError(
        "unreachable",
        "iCloud did not answer. Try again in a minute.",
        stage,
      );
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location && hop < 3) {
      target = resolveIcloudUrl(location, target, stage);
      continue;
    }
    break;
  }
  if (response.status === 401 || response.status === 403) {
    throw new IcloudContactsError(
      "auth",
      "Apple did not accept that Apple ID and app-specific password. Your regular Apple password will not work here.",
      stage,
    );
  }
  if (response.status !== 207 && !response.ok) {
    throw new IcloudContactsError("unexpected", UNEXPECTED_ANSWER, stage);
  }
  return response.text();
}

/**
 * Every hop after the first follows an href iCloud handed back. Only iCloud
 * hosts are followed, so a hostile response cannot aim the credentialed
 * request somewhere else.
 */
function resolveIcloudUrl(
  href: string,
  base: string,
  stage: IcloudStage,
): string {
  const url = new URL(href, base);
  if (url.protocol !== "https:" || !/(^|\.)icloud\.com$/i.test(url.hostname)) {
    throw new IcloudContactsError("unexpected", UNEXPECTED_ANSWER, stage);
  }
  return url.toString();
}

function vcardField(vcard: string, name: string): string | null {
  const unfolded = vcard.replace(/\r?\n[ \t]/g, "");
  const match = new RegExp(`^(?:[\\w-]+\\.)?${name}(?:;[^:\\r\\n]*)?:(.*)$`, "im").exec(
    unfolded,
  );
  return match ? match[1].trim() : null;
}

function vcardFieldAll(vcard: string, name: string): string[] {
  const unfolded = vcard.replace(/\r?\n[ \t]/g, "");
  const pattern = new RegExp(
    `^(?:[\\w-]+\\.)?${name}(?:;[^:\\r\\n]*)?:(.*)$`,
    "gim",
  );
  return Array.from(unfolded.matchAll(pattern), (match) => match[1].trim());
}

/** Splits raw vCards into people and lists. Exported for tests. */
export function sortAddressBook(vcards: string[]): IcloudAddressBook {
  const people = new Map<string, string>();
  const lists: IcloudList[] = [];
  vcards.forEach((vcard, index) => {
    const uid = vcardField(vcard, "UID") ?? `missing-uid-${index}`;
    const kind = vcardField(vcard, "X-ADDRESSBOOKSERVER-KIND");
    if (kind?.toLowerCase() === "group") {
      lists.push({
        id: uid,
        name: vcardField(vcard, "FN") ?? vcardField(vcard, "N") ?? "Untitled list",
        memberUids: vcardFieldAll(vcard, "X-ADDRESSBOOKSERVER-MEMBER").map(
          (member) => member.replace(/^urn:uuid:/i, ""),
        ),
      });
      return;
    }
    people.set(uid, vcard);
  });
  lists.sort((a, b) => a.name.localeCompare(b.name));
  return { people, lists };
}

/** vCard text for everyone, or for one list's members, ready for the parser. */
export function selectVcards(
  book: IcloudAddressBook,
  listId: string | null,
): string | null {
  if (listId === null) return Array.from(book.people.values()).join("\r\n");
  const list = book.lists.find((candidate) => candidate.id === listId);
  if (!list) return null;
  return list.memberUids
    .map((uid) => book.people.get(uid))
    .filter((vcard): vcard is string => vcard !== undefined)
    .join("\r\n");
}

export async function fetchIcloudAddressBook(
  credentials: IcloudCredentials,
  fetchImpl: FetchLike = fetch,
): Promise<IcloudAddressBook> {
  const principalXml = await dav(
    fetchImpl,
    credentials,
    ICLOUD_CARDDAV_ROOT,
    "PROPFIND",
    "0",
    `<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`,
    "bootstrap",
  );
  const principalHref = hrefInside(principalXml, "current-user-principal");
  if (!principalHref) {
    throw new IcloudContactsError("unexpected", UNEXPECTED_ANSWER, "bootstrap");
  }
  const principalUrl = resolveIcloudUrl(
    principalHref,
    ICLOUD_CARDDAV_ROOT,
    "bootstrap",
  );

  const homeXml = await dav(
    fetchImpl,
    credentials,
    principalUrl,
    "PROPFIND",
    "0",
    `<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><d:prop><c:addressbook-home-set/></d:prop></d:propfind>`,
    "home",
  );
  const homeHref = hrefInside(homeXml, "addressbook-home-set");
  if (!homeHref) {
    throw new IcloudContactsError("unexpected", UNEXPECTED_ANSWER, "home");
  }
  const homeUrl = resolveIcloudUrl(homeHref, principalUrl, "home");

  const collectionsXml = await dav(
    fetchImpl,
    credentials,
    homeUrl,
    "PROPFIND",
    "1",
    `<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>`,
    "collections",
  );
  const bookUrls = responseBlocks(collectionsXml)
    .filter((block) => /<(?:[\w-]+:)?addressbook[\s/>]/i.test(block))
    .map((block) => /<(?:[\w-]+:)?href[^>]*>([^<]+)</i.exec(block)?.[1])
    .filter((href): href is string => Boolean(href))
    .map((href) => resolveIcloudUrl(decodeXmlEntities(href.trim()), homeUrl, "collections"));
  if (bookUrls.length === 0) {
    throw new IcloudContactsError("unexpected", ADDRESS_BOOK_MISSING, "collections");
  }

  const vcards: string[] = [];
  for (const bookUrl of bookUrls) {
    // Filter-less addressbook-query via REPORT is the shape iCloud actually
    // answers for "give me every card" (getetag + address-data), confirmed
    // against Apple's own CardDAV. A PROPFIND here returns an empty body.
    const reportXml = await dav(
      fetchImpl,
      credentials,
      bookUrl,
      "REPORT",
      "1",
      `<c:addressbook-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><d:prop><d:getetag/><c:address-data/></d:prop></c:addressbook-query>`,
      "report",
    );
    const pattern =
      /<(?:[\w-]+:)?address-data[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?address-data>/gi;
    for (const match of reportXml.matchAll(pattern)) {
      const raw = match[1].replace(/^<!\[CDATA\[|\]\]>$/g, "");
      const vcard = decodeXmlEntities(raw).trim();
      if (vcard.toUpperCase().startsWith("BEGIN:VCARD")) vcards.push(vcard);
    }
  }
  return sortAddressBook(vcards);
}
