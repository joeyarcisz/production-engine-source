import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchIcloudAddressBook,
  selectVcards,
  IcloudContactsError,
} from "../../lib/icloud-contacts";
import { parseContactsFile } from "../../lib/contacts-import-file";

/**
 * The Apple Contacts direct import talks CardDAV to iCloud. These tests stand
 * a fake iCloud behind the injected fetch and prove the three discovery hops,
 * the people/list split, the list filter, that the vCards feed the existing
 * parser, that a bad password reads as one, and that the credentialed
 * request is never aimed at a host outside iCloud.
 */

const person = (uid: string, name: string, email: string) =>
  `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${uid}\r\nFN:${name}\r\nN:${name
    .split(" ")
    .reverse()
    .join(";")};;;\r\nEMAIL;type=INTERNET:${email}\r\nEND:VCARD`;

const CREW_LIST =
  "BEGIN:VCARD\r\nVERSION:3.0\r\nUID:list-crew\r\nFN:Crew\r\nN:Crew\r\n" +
  "X-ADDRESSBOOKSERVER-KIND:group\r\n" +
  "X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:p-1\r\n" +
  "X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:p-3\r\nEND:VCARD";

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\r/g, "&#13;");

function fakeIcloud(options: { status?: number; principal?: string } = {}) {
  const calls: {
    url: string;
    method: string;
    auth: string | null;
    body: string;
  }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = String(init?.body ?? "");
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("authorization"),
      body,
    });
    if (options.status) return new Response("", { status: options.status });
    let xml = "";
    if (body.includes("current-user-principal")) {
      xml = `<multistatus xmlns="DAV:"><response><propstat><prop><current-user-principal><href>${
        options.principal ?? "/123/principal/"
      }</href></current-user-principal></prop></propstat></response></multistatus>`;
    } else if (body.includes("addressbook-home-set")) {
      xml = `<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav"><D:response><D:propstat><D:prop><C:addressbook-home-set><D:href>https://p42-contacts.icloud.com:443/123/carddavhome/</D:href></C:addressbook-home-set></D:prop></D:propstat></D:response></D:multistatus>`;
    } else if (body.includes("resourcetype")) {
      xml = `<multistatus xmlns="DAV:"><response><href>/123/carddavhome/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response><response><href>/123/carddavhome/card/</href><propstat><prop><resourcetype><collection/><addressbook xmlns="urn:ietf:params:xml:ns:carddav"/></resourcetype></prop></propstat></response></multistatus>`;
    } else {
      const cards = [
        person("p-1", "Ana Ruiz", "ana@example.com"),
        person("p-2", "Ben Cole", "ben@example.com"),
        person("p-3", "Cy Dunn", "cy@example.com"),
        CREW_LIST,
      ];
      xml = `<multistatus xmlns="DAV:">${cards
        .map(
          (card, i) =>
            `<response><href>/123/carddavhome/card/${i}.vcf</href><propstat><prop><address-data xmlns="urn:ietf:params:xml:ns:carddav">${escapeXml(
              card,
            )}</address-data></prop></propstat></response>`,
        )
        .join("")}</multistatus>`;
    }
    return new Response(xml, { status: 207 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const credentials = { appleId: "me@example.com", appPassword: "abcd-efgh-ijkl-mnop" };

test("walks the CardDAV hops and splits people from lists", async () => {
  const { fetchImpl, calls } = fakeIcloud();
  const book = await fetchIcloudAddressBook(credentials, fetchImpl);
  assert.equal(book.people.size, 3);
  assert.deepEqual(
    book.lists.map((l) => [l.name, l.memberUids]),
    [["Crew", ["p-1", "p-3"]]],
  );
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ["PROPFIND", "https://contacts.icloud.com/"],
      ["PROPFIND", "https://contacts.icloud.com/123/principal/"],
      ["PROPFIND", "https://p42-contacts.icloud.com/123/carddavhome/"],
      ["REPORT", "https://p42-contacts.icloud.com/123/carddavhome/card/"],
    ],
  );
  assert.ok(calls.every((c) => c.auth?.startsWith("Basic ")));
});

test("a list import carries only that list's people into the parser", async () => {
  const { fetchImpl } = fakeIcloud();
  const book = await fetchIcloudAddressBook(credentials, fetchImpl);
  const everyone = parseContactsFile(selectVcards(book, null) ?? "");
  assert.equal(everyone.candidates.length, 3);
  const crew = parseContactsFile(selectVcards(book, "list-crew") ?? "");
  assert.deepEqual(
    crew.candidates.map((c) => c.primaryEmail).sort(),
    ["ana@example.com", "cy@example.com"],
  );
  assert.equal(selectVcards(book, "gone"), null);
});

test("a rejected password is reported as one, tagged with the hop", async () => {
  const { fetchImpl } = fakeIcloud({ status: 401 });
  await assert.rejects(
    fetchIcloudAddressBook(credentials, fetchImpl),
    (error: unknown) =>
      error instanceof IcloudContactsError &&
      error.code === "auth" &&
      error.stage === "bootstrap",
  );
});

test("the credentialed request never follows an href off iCloud", async () => {
  const { fetchImpl, calls } = fakeIcloud({
    principal: "https://evil.example.com/steal/",
  });
  await assert.rejects(
    fetchIcloudAddressBook(credentials, fetchImpl),
    (error: unknown) =>
      error instanceof IcloudContactsError && error.stage === "bootstrap",
  );
  assert.equal(calls.length, 1);
});

test("the card fetch is a filter-less addressbook-query REPORT with address-data", async () => {
  const { fetchImpl, calls } = fakeIcloud();
  await fetchIcloudAddressBook(credentials, fetchImpl);
  const report = calls.find((c) => c.method === "REPORT");
  assert.ok(report, "a REPORT call was made");
  assert.match(report.body, /addressbook-query/);
  assert.match(report.body, /address-data/);
  assert.doesNotMatch(report.body, /<[\w-]*:?filter/);
});
